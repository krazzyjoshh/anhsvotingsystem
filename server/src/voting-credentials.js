const crypto = require("node:crypto");
const db = require("./db");
const settings = require("./settings");
const election = require("./election");
const mail = require("./mail");
const { email } = require("./registration-validation");
const fail = (status, message) => Object.assign(new Error(message), { status });
const enabled = () => settings.get("voting_access", "legacy") === "email";
const active = () => enabled() && settings.get("email_access_active", "0") === "1";
const digest = (purpose, value) => crypto.createHmac("sha256", process.env.TOKEN_PEPPER).update(`${purpose}:${value}`).digest("hex");
const currentId = () => {
  let id = Number(settings.get("election_id"));
  if (!Number.isSafeInteger(id) || id <= 0) {
    if (election.published()) throw fail(503, "Election not found.");
    id = Date.now(); settings.set("election_id", id);
  }
  return id;
};
function assertAvailable(id) {
  if (!active() || currentId() !== id || settings.get("opening") === "1" || settings.get("publishing") === "1" ||
      ["open", "closed"].includes(settings.get("status"))) {
    throw fail(409, "Registration and verification must finish before voting opens. Please contact COMELEC.");
  }
}
async function beforeOpening() {
  const id = currentId(); assertAvailable(id);
  if (election.published() && (await election.snapshot({ fresh: true })).status !== 0) {
    throw fail(409, "Registration and verification must finish before voting opens.");
  }
  assertAvailable(id); return id;
}
function eligible(account) {
  const student = db.prepare("SELECT * FROM students WHERE id = ?").get(account.student_id);
  return !!(student?.active && student.approved_email && email(student.approved_email) === email(account.email));
}
function issue(account, id, raw) {
  if (!account.verified_at || !eligible(account)) throw fail(403, "A verified, eligible student account is required.");
  const existing = db.prepare("SELECT * FROM voting_credentials WHERE student_id = ? AND election_id = ?").get(account.student_id, id);
  if (existing?.used_at) throw fail(409, "Your voting code has already been used.");
  if (db.prepare("SELECT 1 FROM vote_submissions WHERE student_id = ? AND election_id = ?").get(account.student_id, id)) {
    throw fail(409, "A submission already exists. Resume it in your original browser or contact COMELEC.");
  }
  if (!existing) assertAvailable(id);
  const now = Date.now();
  // Credential expiry covers the scheduled election, or 30 days if no end is set.
  const end = Date.parse(settings.get("period_end", ""));
  const expires = Number.isFinite(end) && end > now ? end : now + 30 * 86400000;
  const hash = digest("vote", raw);
  if (existing) {
    db.prepare("UPDATE voting_credentials SET code_hash = ?, expires_at = ?, delivery_status = 'pending' WHERE id = ?").run(hash, expires, existing.id);
    db.prepare("DELETE FROM credential_sessions WHERE token_id = ?").run(existing.id);
    return { ...existing, code_hash: hash };
  }
  const chainHash = crypto.randomBytes(32).toString("hex");
  const info = db.prepare(`INSERT INTO voting_credentials(student_id, election_id, code_hash, chain_hash, created_at, expires_at)
    VALUES (?, ?, ?, ?, ?, ?)`).run(account.student_id, id, hash, chainHash, now, expires);
  return { id: Number(info.lastInsertRowid), code_hash: hash };
}
async function deliver(account, credential, raw) {
  try {
    await mail.send(account.email, "Your ANHS voting code", `Your voting code for ${settings.get("title", "the ANHS election")} is:\n\n${raw}\n\nVote at ${mail.baseUrl()}/vote\nThis code is single-use and is valid only for this election. Use the most recently requested code. Do not share it.`);
    db.prepare("UPDATE voting_credentials SET delivery_status = 'sent' WHERE id = ? AND code_hash = ?").run(credential.id, credential.code_hash);
  } catch {
    db.prepare("UPDATE voting_credentials SET delivery_status = 'failed' WHERE id = ? AND code_hash = ?").run(credential.id, credential.code_hash);
    throw fail(503, "Your account is verified, but email delivery failed. Request a voting code again shortly.");
  }
}
async function sendCode(account) {
  const id = currentId();
  if (!db.prepare("SELECT 1 FROM voting_credentials WHERE student_id = ? AND election_id = ?").get(account.student_id, id)) await beforeOpening();
  const raw = crypto.randomBytes(16).toString("hex").toUpperCase();
  const credential = db.transaction(() => {
    if (!active() || currentId() !== id) throw fail(409, "Email access is inactive or the election changed. Please try again.");
    return issue(account, id, raw);
  })();
  await deliver(account, credential, raw);
}
function all() {
  return db.prepare("SELECT * FROM voting_credentials WHERE election_id = ? ORDER BY id").all(currentId());
}
const chainTokens = () => all().map((r) => ({ hash: r.chain_hash }));
module.exports = { enabled, active, digest, currentId, beforeOpening, assertAvailable, eligible, issue, deliver, sendCode, all, chainTokens };
