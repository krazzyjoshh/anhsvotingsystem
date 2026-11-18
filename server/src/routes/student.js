const express = require("express");
const crypto = require("node:crypto");
const bcrypt = require("bcryptjs");
const db = require("../db");
const settings = require("../settings");
const credentials = require("../voting-credentials");
const mail = require("../mail");
const { email, validEmail, strongPassword, studentError } = require("../registration-validation");
const { limit } = require("../rate-limit");
const router = express.Router();
const generic = { message: "If your details match an eligible school record, an email will arrive shortly. Check your spam folder." };
const accountKey = (req) => email(req.body?.email).slice(0, 254);
const normalize = (s) => String(s || "").trim().replace(/\s+/g, " ").toLowerCase();
const hash = (raw) => crypto.createHash("sha256").update(raw).digest("hex");
const fail = (status, message) => Object.assign(new Error(message), { status });
const dummyHash = bcrypt.hashSync(crypto.randomBytes(20).toString("hex"), 12);

router.use((_req, res, next) => { res.set("Cache-Control", "no-store"); next(); });
router.get("/config", (_req, res) => res.json({ accessMode: credentials.enabled() ? "email" : "legacy",
  codeLength: credentials.enabled() ? 32 : 8,
  emailAccessActive: credentials.active(),
  registrationOpen: credentials.active() && !["open", "closed"].includes(settings.get("status")) && settings.get("opening") !== "1" && settings.get("publishing") !== "1" }));

async function confirmation(account) {
  const raw = crypto.randomBytes(32).toString("hex");
  db.transaction(() => {
    db.prepare("UPDATE email_confirmations SET consumed_at = ? WHERE account_id = ? AND consumed_at IS NULL").run(Date.now(), account.id);
    db.prepare("INSERT INTO email_confirmations(account_id, token_hash, expires_at) VALUES (?, ?, ?)").run(account.id, hash(raw), Date.now() + 86400000);
  })();
  try {
    await mail.send(account.email, "Confirm your ANHS student email", `Confirm your email to receive your voting code:\n\n${mail.baseUrl()}/verify-email#token=${raw}\n\nThis link expires in 24 hours and can be used once. Open it and select Confirm email. If you did not register, ignore this message.`);
  } catch { throw fail(503, "Unable to send confirmation email. Please use Resend confirmation shortly."); }
}
router.post("/register", limit("register-ip", 300, 3600000), limit("register-account", 3, 3600000, accountKey), async (req, res) => {
  const body = req.body || {};
  const input = Object.fromEntries(["lrn", "first_name", "last_name", "given_name", "grade", "section"].map((key) => [key, typeof body[key] === "string" ? body[key].trim() : ""]));
  const address = email(body.email);
  const error = studentError(input, true);
  if (error || !validEmail(address)) throw fail(400, error || "Enter a valid email address.");
  if (!strongPassword(body.password)) throw fail(400, "Use 12 or more characters with uppercase, lowercase, a number and a symbol (at most 72 UTF-8 bytes).");
  await credentials.beforeOpening();
  const passwordHash = await bcrypt.hash(body.password, 12);
  const student = db.prepare("SELECT * FROM students WHERE lrn = ? AND active = 1 AND approved_email = ? COLLATE NOCASE").get(input.lrn, address);
  if (!student || ["first_name", "last_name", "grade", "section"].some((key) => normalize(student[key]) !== normalize(input[key]))) return res.status(202).json(generic);
  const account = db.transaction(() => {
    credentials.assertAvailable(credentials.currentId());
    if (db.prepare("SELECT 1 FROM student_accounts WHERE student_id = ? OR email = ?").get(student.id, address)) return null;
    const info = db.prepare("INSERT INTO student_accounts(student_id, email, password_hash, created_at) VALUES (?, ?, ?, ?)").run(student.id, address, passwordHash, Date.now());
    return { id: Number(info.lastInsertRowid), student_id: student.id, email: address };
  })();
  if (account) await confirmation(account);
  res.status(202).json(generic);
});

function authenticate(body) {
  const account = db.prepare("SELECT * FROM student_accounts WHERE email = ?").get(email(body?.email));
  const password = typeof body?.password === "string" && Buffer.byteLength(body.password) <= 72 ? body.password : "";
  return { account, valid: bcrypt.compareSync(password, account?.password_hash || dummyHash) && !!account && credentials.eligible(account) };
}
router.post("/resend-confirmation", limit("confirmation-ip", 120, 3600000), limit("confirmation-account", 3, 3600000, accountKey), async (req, res) => {
  await credentials.beforeOpening();
  const { account, valid } = authenticate(req.body);
  if (valid && !account.verified_at) await confirmation(account);
  res.status(202).json(generic);
});
router.post("/verify-email", limit("verify-ip", 120, 60000), async (req, res) => {
  const raw = typeof req.body?.token === "string" ? req.body.token : "";
  if (!/^[a-f0-9]{64}$/.test(raw)) throw fail(400, "This confirmation link is invalid, expired or already used.");
  const id = await credentials.beforeOpening();
  const code = crypto.randomBytes(16).toString("hex").toUpperCase();
  const issued = db.transaction(() => {
    credentials.assertAvailable(id);
    const token = db.prepare("SELECT * FROM email_confirmations WHERE token_hash = ? AND consumed_at IS NULL AND expires_at > ?").get(hash(raw), Date.now());
    const account = token && db.prepare("SELECT * FROM student_accounts WHERE id = ?").get(token.account_id);
    if (!account || account.verified_at || !credentials.eligible(account)) throw fail(400, "This confirmation link is invalid, expired or already used.");
    db.prepare("UPDATE email_confirmations SET consumed_at = ? WHERE id = ?").run(Date.now(), token.id);
    db.prepare("UPDATE student_accounts SET verified_at = ? WHERE id = ?").run(Date.now(), account.id);
    account.verified_at = Date.now();
    return { account, credential: credentials.issue(account, id, code) };
  })();
  await credentials.deliver(issued.account, issued.credential, code);
  res.json({ message: "Email confirmed. Your voting code has been sent to your verified email." });
});
router.post("/resend-voting-code", limit("code-mail-ip", 120, 3600000), limit("code-mail-account", 3, 3600000, accountKey), async (req, res) => {
  const { account, valid } = authenticate(req.body);
  if (credentials.enabled() && valid && account.verified_at) await credentials.sendCode(account);
  res.status(202).json(generic);
});
module.exports = router;
