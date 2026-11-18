// Local-only rehearsal: isolated SQLite, fake mail and fake blockchain. No external requests.
const assert = require("node:assert/strict"), fs = require("node:fs"), os = require("node:os"), path = require("node:path"), crypto = require("node:crypto");
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright");
const root = path.resolve(__dirname, "../.."), temp = fs.mkdtempSync(path.join(os.tmpdir(), "anhs-student-browser-"));
Object.assign(process.env, { NODE_ENV: "test", DB_PATH: path.join(temp, "test.sqlite"), JWT_SECRET: crypto.randomBytes(32).toString("hex"), TOKEN_PEPPER: crypto.randomBytes(32).toString("hex"), ADMIN_EMAIL: "browser-admin@example.invalid", ADMIN_PASSWORD: crypto.randomBytes(20).toString("hex") });
const inbox = [], registered = new Set(); let status = 0, broadcasts = 0;
const replaceModule = (name, exports) => { const file = require.resolve(path.join(root, "server/src", name)); require.cache[file] = { id: file, filename: file, loaded: true, exports }; };
replaceModule("mail", { validateConfiguration() {}, baseUrl: () => process.env.APP_BASE_URL, async send(to, subject, text) { inbox.push({ to, subject, text }); } });
replaceModule("chain", {
  results: async () => ({ title: "Local Browser Election", status, tokensRegistered: registered.size, electionAddress: "local-address", positions: [{ name: "President", candidates: [{ name: "Local Candidate", votes: broadcasts }] }] }),
  ensureRegisteredTokens: async (_id, tokens) => { tokens.forEach((t) => registered.add(t.hash)); return { complete: true }; },
  verifyTokens: async (_id, tokens) => ({ complete: tokens.every((t) => registered.has(t.hash)), registered: registered.size, total: tokens.length }),
  setStatus: async (_id, value) => { status = value; },
  vote: async (_id, code, _batch, prepared) => { assert.ok(registered.has(code.hash)); const signature = `local-browser-${++broadcasts}`; await prepared({ signature, lastValidBlockHeight: 100 }); return { signature }; },
  explorerTx: (s) => `https://example.invalid/${s}`,
});
const setupDb = require(path.join(root, "server/src/database")).openDatabase(process.env.DB_PATH, { create: true });
require(path.join(root, "server/src/migrations")).migrate(setupDb); setupDb.close();
const app = require(path.join(root, "server/src/index")), db = require(path.join(root, "server/src/db")), settings = require(path.join(root, "server/src/settings"));
db.exec("INSERT INTO students(lrn,first_name,last_name,grade,section,approved_email) VALUES('000000000001','Local','Student','Grade 7','A','student@example.invalid'); INSERT INTO positions(id,name) VALUES(1,'President'); INSERT INTO candidates(id,full_name,position_id) VALUES(1,'Local Candidate',1);");
settings.set("election_id", 501); settings.set("email_access_active", "1"); settings.set("title", "Local Browser Election");
const express = require(path.join(root, "server/node_modules/express"));
app.use(express.static(path.join(root, "web/dist"))); app.get(/.*/, (_req, res) => res.sendFile(path.join(root, "web/dist/index.html")));
const server = app.listen(0, "127.0.0.1");
(async () => {
  await new Promise((resolve) => server.once("listening", resolve)); const origin = `http://127.0.0.1:${server.address().port}`;
  process.env.APP_BASE_URL = origin;
  const browser = await chromium.launch({ ...(process.env.BROWSER_EXECUTABLE ? { executablePath: process.env.BROWSER_EXECUTABLE } : {}) });
  try {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
    await context.route("**/*", (route) => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
    const page = await context.newPage(), errors = []; page.on("pageerror", (error) => errors.push(error.message)); page.on("dialog", (dialog) => dialog.accept());
    await page.goto(origin + "/admin/students"); await page.waitForURL("**/admin/login");
    await page.goto(origin + "/register"); await page.getByRole("button", { name: "Register", exact: true }).waitFor();
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    if (process.env.BROWSER_SCREENSHOT) await page.screenshot({ path: process.env.BROWSER_SCREENSHOT, fullPage: true });
    for (const [label, value] of [["LRN", "000000000001"], ["First name", "Local"], ["Last name", "Student"], ["Section", "A"], ["School-approved email", "student@example.invalid"], ["Password", "BrowserStudent#2026"]]) await page.getByLabel(label, { exact: true }).fill(value);
    await page.getByRole("button", { name: "Register", exact: true }).click(); await page.getByRole("alert").filter({ hasText: "email will arrive" }).waitFor();
    assert.equal(db.prepare("SELECT verified_at FROM student_accounts").get().verified_at, null);
    const token = inbox[0].text.match(/#token=([a-f0-9]{64})/)[1];
    await page.goto(origin + "/verify-email#token=" + token); await page.getByRole("button", { name: "Confirm email", exact: true }).waitFor();
    assert.equal(new URL(page.url()).hash, ""); assert.equal(inbox.length, 1);
    await page.getByRole("button", { name: "Confirm email", exact: true }).click(); await page.getByRole("alert").filter({ hasText: "Email confirmed" }).waitFor();
    const code = inbox[1].text.match(/\b[A-F0-9]{32}\b/)[0];
    await page.goto(origin + "/admin/login"); await page.getByLabel("Email address").fill(process.env.ADMIN_EMAIL); await page.getByLabel("Password", { exact: true }).fill(process.env.ADMIN_PASSWORD);
    await page.getByRole("button", { name: "Log in", exact: true }).click(); await page.waitForURL(origin + "/admin");
    const admin = await page.evaluate(() => localStorage.getItem("adminToken"));
    settings.set("status", "published"); settings.set("election_address", "local-address");
    const response = await fetch(origin + "/api/admin/status", { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${admin}` }, body: JSON.stringify({ status: "open" }) }); assert.equal(response.status, 200);
    await page.goto(origin + "/vote"); await page.getByPlaceholder("32-character token").fill(code); await page.getByRole("button", { name: "Continue", exact: true }).click();
    await page.getByRole("button", { name: "Start voting", exact: true }).click(); await page.getByRole("radio").first().check();
    await page.getByRole("button", { name: "Review", exact: true }).click(); await page.getByRole("button", { name: "Submit vote", exact: true }).click();
    await page.getByRole("heading", { name: "Thank you for voting!", exact: false }).waitFor();
    assert.equal(broadcasts, 1); assert.equal(db.prepare("SELECT COUNT(*) AS n FROM receipts").get().n, 1);
    assert.ok(db.prepare("SELECT used_at FROM voting_credentials").get().used_at); assert.deepEqual(errors, []);
    console.log("PASS: local mobile registration, explicit confirmation, admin login, emailed-code voting and receipt; no external requests.");
  } finally { await browser.close(); }
})().catch((error) => { console.error(error.message); process.exitCode = 1; }).finally(() => server.close(() => {
  db.close(); for (const file of fs.readdirSync(temp)) fs.unlinkSync(path.join(temp, file)); fs.rmdirSync(temp);
}));
