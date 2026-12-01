const { test, after } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs"), os = require("node:os"), path = require("node:path");
const crypto = require("node:crypto"), jwt = require("jsonwebtoken"), bcrypt = require("bcryptjs");
const directory = fs.mkdtempSync(path.join(os.tmpdir(), "anhs-student-access-"));
Object.assign(process.env, { NODE_ENV: "test", DB_PATH: path.join(directory, "test.sqlite"), JWT_SECRET: "isolated-student-tests-jwt",
  TOKEN_PEPPER: "isolated-student-tests-pepper", ADMIN_EMAIL: "admin@example.invalid", ADMIN_PASSWORD: "local-test-admin-password",
  APP_BASE_URL: "https://election.example.invalid" });
const inbox = [];
let deliveryFailure = false, chainStatus, broadcasts, registered, transactions, holdVote;
const mailPath = require.resolve("../src/mail");
require.cache[mailPath] = { id: mailPath, filename: mailPath, loaded: true, exports: {
  validateConfiguration() {}, baseUrl: () => process.env.APP_BASE_URL,
  async send(to, subject, text) { if (deliveryFailure) throw new Error("Private SMTP details must not reach clients"); inbox.push({ to, subject, text }); },
} };
const positions = [{ name: "President", candidates: [{ name: "Local Candidate", votes: 0 }] }];
const chainPath = require.resolve("../src/chain");
const fakeChain = {
  authority: { toBase58: () => "local-authority" }, programId: { toBase58: () => "local-program" },
  estimate: () => ({ publish: 0.1, perVoter: 0.01, allVoters: 0.01 }), balance: async () => 1000000000,
  results: async () => ({ title: "Local Election", authority: "local-authority", status: chainStatus, tokensRegistered: registered.size, positions, electionAddress: "local-election-address" }),
  ensureRegisteredTokens: async (_id, tokens) => { tokens.forEach((t) => registered.add(t.hash)); return { complete: true, registered: tokens.length, total: tokens.length }; },
  verifyTokens: async (_id, tokens) => ({ complete: tokens.every((t) => registered.has(t.hash)), registered: tokens.filter((t) => registered.has(t.hash)).length, total: tokens.length }),
  setStatus: async (_id, value) => { chainStatus = value; },
  vote: async (id, code, batch, prepared) => {
    assert.equal(chainStatus, 1); assert.ok(registered.has(code.hash));
    const signature = `local-signature-${++broadcasts}`;
    await prepared({ signature, lastValidBlockHeight: 100 });
    if (holdVote) await holdVote;
    transactions.set(signature, { id, hash: code.hash, batch }); return { signature };
  },
  signatureStatuses: async (signatures) => signatures.map((s) => transactions.has(s) ? { err: null, confirmationStatus: "confirmed" } : null),
  matchesVoteTransaction: async (signature, id, code, batch) => JSON.stringify(transactions.get(signature)) === JSON.stringify({ id, hash: code.hash, batch }),
  explorerTx: (signature) => `https://example.invalid/${signature}`, blockHeight: async () => 200, hasVoteRecords: async () => false,
};
require.cache[chainPath] = { id: chainPath, filename: chainPath, loaded: true, exports: fakeChain };
const setupDb = require("../src/database").openDatabase(process.env.DB_PATH, { create: true });
require("../src/migrations").migrate(setupDb); setupDb.close();
const app = require("../src/index"), db = require("../src/db"), settings = require("../src/settings"), election = require("../src/election");
const server = app.listen(0, "127.0.0.1");
const ready = new Promise((resolve) => server.once("listening", resolve));
const admin = jwt.sign({ sub: 1, role: "admin" }, process.env.JWT_SECRET);
const password = "LocalStudent#2026";
async function request(route, body, token, target = server) {
  await ready;
  const response = await fetch(`http://127.0.0.1:${target.address().port}/api${route}`, { method: body === undefined ? "GET" : "POST",
    headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  return { status: response.status, data: await response.json(), headers: response.headers };
}
function fixture() {
  for (const table of ["pairing_imports", "access_events", "vote_participation", "vote_submissions", "credential_batches", "credential_sessions", "voting_credentials", "email_confirmations", "student_accounts", "rate_limits", "receipt_transactions", "submission_batches", "receipts", "voter_sessions", "voting_tokens", "candidates", "students", "positions", "settings", "election_archive"]) db.prepare(`DELETE FROM ${table}`).run();
  db.prepare("INSERT INTO students(id,lrn,first_name,last_name,grade,section,approved_email) VALUES(1,'000000000001','Local','Student','Grade 7','A','student@example.invalid')").run();
  db.prepare("INSERT INTO positions(id,name) VALUES(1,'President')").run();
  db.prepare("INSERT INTO candidates(id,full_name,position_id) VALUES(1,'Local Candidate',1)").run();
  settings.set("election_id", 501); settings.set("voting_access", "email"); settings.set("email_access_active", "1"); settings.set("status", "pending"); settings.set("title", "Local Election");
  inbox.length = 0; deliveryFailure = false; chainStatus = 0; broadcasts = 0; registered = new Set(); transactions = new Map(); holdVote = null; election.invalidate();
}
const registration = (changes = {}) => ({ lrn: "000000000001", first_name: "Local", last_name: "Student", grade: "Grade 7", section: "A", email: "student@example.invalid", password, ...changes });
const confirmationToken = () => inbox.findLast((m) => m.subject.includes("Confirm")).text.match(/#token=([a-f0-9]{64})/)[1];
const votingCode = () => inbox.findLast((m) => m.subject.includes("voting code")).text.match(/\b[A-F0-9]{32}\b/)[0];
async function verified() {
  assert.equal((await request("/student/register", registration())).status, 202);
  assert.equal((await request("/student/verify-email", { token: confirmationToken() })).status, 200);
  return votingCode();
}
async function open() {
  settings.set("status", "published"); settings.set("election_address", "local-election-address"); election.invalidate();
  assert.equal((await request("/admin/status", { status: "open" }, admin)).status, 200);
}

test("email publishing resumes with the same credential hashes and preserves student records", async () => {
  fixture(); const originalCode = await verified();
  const before = db.prepare("SELECT * FROM voting_credentials").all();
  const accountBefore = db.prepare("SELECT * FROM student_accounts").get();
  const hashes = before.map((row) => row.chain_hash), attempts = [];
  fakeChain.createElection = async (id) => { assert.equal(id, 501); return "local-election-address"; };
  fakeChain.registerTokens = async (_id, tokens) => {
    attempts.push(tokens.map((token) => token.hash));
    tokens.forEach((token) => registered.add(token.hash));
    if (attempts.length === 1) throw Object.assign(new Error("Simulated lost publication response"), { status: 502 });
    return registered.size;
  };
  const wait = async () => {
    for (let i = 0; i < 100; i++) {
      const response = await request("/admin/blockchain", undefined, admin);
      assert.equal(response.status, 200);
      if (!response.data.job.running) return response.data;
    }
    assert.fail("Local publishing did not finish");
  };
  try {
    assert.equal((await request("/admin/blockchain/publish", {}, admin)).status, 202);
    const failed = await wait(); assert.equal(failed.publishingIncomplete, true);
    // Replacing an issued code changes its login secret, not its chain identity.
    assert.equal((await request("/student/resend-voting-code", { email: registration().email, password })).status, 202);
    assert.notEqual(votingCode(), originalCode);
    assert.equal((await request("/vote/login", { token: originalCode })).status, 401);
    const replacement = db.prepare("SELECT * FROM voting_credentials").all();
    assert.equal(replacement.length, 1);
    for (const field of ["id", "student_id", "election_id", "chain_hash", "created_at", "used_at"]) assert.equal(replacement[0][field], before[0][field]);
    assert.notEqual(replacement[0].code_hash, before[0].code_hash);
    const plan = settings.get("publishing_plan");
    assert.deepEqual(JSON.parse(plan).credentialHashes, hashes);
    assert.equal((await request("/admin/blockchain/publish", {}, admin)).status, 202);
    const complete = await wait(); assert.equal(complete.publishingIncomplete, false);
    assert.equal(complete.job.error, ""); assert.equal(settings.get("status"), "published");
    assert.equal(settings.get("publishing_plan"), plan); assert.deepEqual(attempts, [hashes, hashes]);
    assert.deepEqual(db.prepare("SELECT * FROM voting_credentials").all(), replacement);
    assert.deepEqual(db.prepare("SELECT * FROM student_accounts").get(), accountBefore);
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM receipts").get().n, 0);
    assert.equal(settings.get("email_access_active"), "1");
  } finally { delete fakeChain.createElection; delete fakeChain.registerTokens; }
});
after(async () => {
  await new Promise((resolve) => server.close(resolve)); db.close();
  for (const name of fs.readdirSync(directory)) fs.unlinkSync(path.join(directory, name)); fs.rmdirSync(directory);
});

test("registration creates an unverified account, hashes secrets and uses the configured origin", async () => {
  fixture();
  const response = await request("/student/register", registration({ email: "STUDENT@EXAMPLE.INVALID" }));
  assert.equal(response.status, 202);
  const account = db.prepare("SELECT * FROM student_accounts").get();
  assert.equal(account.verified_at, null); assert.equal(account.email, "student@example.invalid");
  assert.ok(bcrypt.compareSync(password, account.password_hash)); assert.notEqual(password, account.password_hash);
  const raw = confirmationToken(), saved = db.prepare("SELECT * FROM email_confirmations").get();
  assert.equal(saved.token_hash, crypto.createHash("sha256").update(raw).digest("hex")); assert.ok(saved.expires_at > Date.now() + 86300000);
  assert.ok(inbox[0].text.includes("https://election.example.invalid/verify-email#token="));
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM voting_credentials").get().n, 0);
  assert.equal(response.headers.get("cache-control"), "no-store");
});
test("registration validates LRN, grade, email, password and approved roster eligibility", async () => {
  fixture();
  for (const changes of [{ lrn: "invalid" }, { grade: "Grade 99" }, { email: "invalid" }, { password: "weak" }, { password: "A1#" + "é".repeat(40) }]) {
    db.prepare("DELETE FROM rate_limits").run(); assert.equal((await request("/student/register", registration(changes))).status, 400);
  }
  db.prepare("DELETE FROM rate_limits").run();
  assert.equal((await request("/student/register", registration({ email: "unapproved@example.invalid" }))).status, 202);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM student_accounts").get().n, 0); assert.equal(inbox.length, 0);
});
test("duplicate registration cannot change a password, email or student identity", async () => {
  fixture(); await request("/student/register", registration());
  const before = db.prepare("SELECT * FROM student_accounts").get();
  assert.equal((await request("/student/register", registration({ password: "AnotherPassword#2026" }))).status, 202);
  assert.deepEqual(db.prepare("SELECT * FROM student_accounts").get(), before); assert.equal(inbox.length, 1);
  assert.throws(() => db.prepare("INSERT INTO student_accounts(student_id,email,password_hash,created_at) VALUES(1,'another@example.invalid','unused',1)").run(), /UNIQUE/);
});
test("verification is single-use and emails a hashed, election-scoped credential", async () => {
  fixture(); await request("/student/register", registration()); const raw = confirmationToken();
  assert.equal((await request("/student/verify-email", { token: raw })).status, 200);
  const code = votingCode(), credential = db.prepare("SELECT * FROM voting_credentials").get();
  assert.equal(credential.election_id, 501); assert.equal(credential.delivery_status, "sent"); assert.notEqual(credential.code_hash, code);
  const stored = JSON.stringify(db.prepare("SELECT * FROM voting_credentials").all()); assert.ok(!stored.includes(code));
  assert.ok(db.prepare("SELECT verified_at FROM student_accounts").get().verified_at);
  assert.equal((await request("/student/verify-email", { token: raw })).status, 400); assert.equal(inbox.length, 2);
  assert.throws(() => db.prepare("INSERT INTO voting_credentials(student_id,election_id,code_hash,chain_hash,created_at,expires_at) VALUES(1,501,'different','different',1,2)").run(), /UNIQUE/);
});
test("expired confirmation tokens fail; resend revokes the earlier link", async () => {
  fixture(); await request("/student/register", registration()); const old = confirmationToken();
  db.prepare("UPDATE email_confirmations SET expires_at = ?").run(Date.now() - 1);
  assert.equal((await request("/student/verify-email", { token: old })).status, 400);
  assert.equal((await request("/student/resend-confirmation", { email: registration().email, password })).status, 202);
  const next = confirmationToken(); assert.notEqual(next, old);
  assert.equal((await request("/student/verify-email", { token: old })).status, 400);
  assert.equal((await request("/student/verify-email", { token: next })).status, 200);
});
test("unverified accounts, inactive students, legacy codes and wrong roles cannot bypass email access", async () => {
  fixture(); await request("/student/register", registration());
  db.prepare("INSERT INTO voting_tokens(code,student_id) VALUES('ABCDEF01',1)").run();
  assert.equal((await request("/vote/login", { token: "ABCDEF01" })).status, 401);
  assert.equal((await request("/vote/login", { email: registration().email, password })).status, 401);
  const token = jwt.sign({ sub: 1, role: "voter", electionId: 501 }, process.env.JWT_SECRET);
  assert.equal((await request("/admin/stats", undefined, token)).status, 401);
  db.prepare("UPDATE students SET active = 0").run();
  assert.equal((await request("/student/verify-email", { token: confirmationToken() })).status, 400);
});
test("verification closes before opening, and opening registers all issued blockchain hashes", async () => {
  fixture(); const code = await verified(); await open();
  assert.equal(chainStatus, 1); assert.equal(registered.size, 1); assert.equal(settings.get("opening"), "0");
  assert.equal((await request("/student/register", registration())).status, 409);
  assert.equal((await request("/student/verify-email", { token: "a".repeat(64) })).status, 409);
  assert.equal((await request("/vote/login", { token: code })).status, 200);
});
test("valid code votes once, used code cannot log in, and lost-response retries do not broadcast", async () => {
  fixture(); const code = await verified(); await open();
  const login = await request("/vote/login", { token: code }); assert.equal(login.status, 200);
  const vote = await request("/vote/submit", { selections: { 1: 1 } }, login.data.token); assert.equal(vote.status, 200);
  assert.equal((await request("/vote/login", { token: code })).status, 409);
  const retry = await request("/vote/submit", { selections: { 1: 1 } }, login.data.token);
  assert.equal(retry.status, 200); assert.deepEqual(retry.data, vote.data); assert.equal(broadcasts, 1);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM receipts").get().n, 1);
  assert.equal(db.prepare("SELECT state FROM vote_submissions").get().state, "complete");
  assert.throws(() => db.prepare("INSERT INTO vote_participation(student_id,election_id,position_id) VALUES(1,501,1)").run(), /UNIQUE/);
});
test("concurrent submissions in separate router instances cannot double vote", async () => {
  fixture(); const code = await verified(); await open();
  const login = await request("/vote/login", { token: code });
  delete require.cache[require.resolve("../src/routes/voter")]; delete require.cache[require.resolve("../src/index")];
  const second = require("../src/index").listen(0, "127.0.0.1"); await new Promise((resolve) => second.once("listening", resolve));
  let release; holdVote = new Promise((resolve) => { release = resolve; });
  try {
    const first = request("/vote/submit", { selections: { 1: 1 } }, login.data.token);
    while (!broadcasts) await new Promise((resolve) => setTimeout(resolve, 5));
    assert.equal((await request("/vote/submit", { selections: { 1: 1 } }, login.data.token, second)).status, 423);
    release(); assert.equal((await first).status, 200); assert.equal(broadcasts, 1);
  } finally { release(); await new Promise((resolve) => second.close(resolve)); }
});
test("code resend rotates only the login secret, revokes sessions and preserves blockchain identity", async () => {
  fixture(); const first = await verified(); await open();
  const login = await request("/vote/login", { token: first });
  const before = db.prepare("SELECT * FROM voting_credentials").get();
  assert.equal((await request("/student/resend-voting-code", { email: registration().email, password })).status, 202);
  const second = votingCode(); assert.notEqual(second, first);
  assert.equal(db.prepare("SELECT chain_hash FROM voting_credentials").get().chain_hash, before.chain_hash);
  assert.equal((await request("/vote/login", { token: first })).status, 401);
  assert.equal((await request("/vote/me", undefined, login.data.token)).status, 401);
  assert.equal((await request("/vote/login", { token: second })).status, 200);
});
test("expired codes fail, while verified email delivery can be retried without reusing confirmation", async () => {
  fixture(); await request("/student/register", registration()); const raw = confirmationToken(); deliveryFailure = true;
  const failed = await request("/student/verify-email", { token: raw }); assert.equal(failed.status, 503); assert.ok(!JSON.stringify(failed.data).includes("Private SMTP"));
  assert.ok(db.prepare("SELECT verified_at FROM student_accounts").get().verified_at);
  assert.equal((await request("/student/verify-email", { token: raw })).status, 400);
  deliveryFailure = false; await request("/student/resend-voting-code", { email: registration().email, password }); const code = votingCode();
  await open(); db.prepare("UPDATE voting_credentials SET expires_at = ?").run(Date.now() - 1);
  assert.equal((await request("/vote/login", { token: code })).status, 401);
});
test("rate limits persist in SQLite for register, resend and code entry", async () => {
  fixture();
  for (const route of ["/student/register", "/student/resend-confirmation", "/student/resend-voting-code"]) {
    for (let i = 0; i < 3; i++) await request(route, registration({ password: "weak" }));
    const denied = await request(route, registration({ password: "weak" })); assert.equal(denied.status, 429); assert.ok(Number(denied.headers.get("retry-after")) > 0);
  }
  for (let i = 0; i < 10; i++) assert.equal((await request("/vote/login", { token: "invalid" })).status, 401);
  assert.equal((await request("/vote/login", { token: "invalid" })).status, 429);
  assert.ok(db.prepare("SELECT COUNT(*) AS n FROM rate_limits").get().n > 0);
});
test("admin directory never exposes email codes or permits manual generation in email mode", async () => {
  fixture(); const code = await verified();
  const directory = await request("/admin/tokens", undefined, admin); assert.equal(directory.status, 200);
  assert.equal(directory.data.accessMode, "email"); assert.equal(directory.data.tokens[0].code, null);
  assert.ok(!JSON.stringify(directory.data).includes(code)); assert.ok(!JSON.stringify(directory.data).includes("code_hash"));
  assert.equal((await request("/admin/tokens/generate", { mode: "name", student_id: 1 }, admin)).status, 409);
});

test("a new election preserves history and requires a fresh email code for a verified student", async () => {
  fixture(); const oldCode = await verified(); await open();
  const login = await request("/vote/login", { token: oldCode });
  const receipt = await request("/vote/submit", { selections: { 1: 1 } }, login.data.token);
  chainStatus = 2; election.invalidate();
  assert.equal((await request("/admin/blockchain/new-election", {}, admin)).status, 200);
  assert.equal(settings.get("email_access_active"), "0");
  assert.ok(db.prepare("SELECT used_at FROM voting_credentials WHERE election_id = 501").get().used_at);
  assert.equal((await request("/public/receipt/" + receipt.data.receiptCode)).data.valid, true);
  assert.equal((await request("/vote/me", undefined, login.data.token)).status, 401);
  assert.equal((await request("/admin/election/email-access", { enabled: true, reason: "Approved test election enrollment." }, admin)).status, 200);
  assert.equal((await request("/student/resend-voting-code", { email: registration().email, password })).status, 202);
  const nextCode = votingCode(); assert.notEqual(nextCode, oldCode);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM voting_credentials WHERE student_id=1").get().n, 2);
  assert.equal((await request("/vote/login", { token: oldCode })).status, 401);
});
test("the opening gate prevents an in-flight confirmation from issuing another credential", async () => {
  fixture(); await verified();
  db.prepare("INSERT INTO students(id,lrn,first_name,last_name,grade,section,approved_email) VALUES(2,'000000000002','Local','Student','Grade 7','A','second@example.invalid')").run();
  await request("/student/register", registration({ lrn: "000000000002", email: "second@example.invalid" }));
  const raw = confirmationToken(); settings.set("status", "published"); settings.set("election_address", "local-election-address"); election.invalidate();
  const original = fakeChain.results; let release, first = true;
  const waiting = new Promise((resolve) => { release = resolve; });
  fakeChain.results = async () => { const snapshot = await original(); if (first) { first = false; await waiting; } return snapshot; };
  try {
    const confirmation = request("/student/verify-email", { token: raw });
    while (first) await new Promise((resolve) => setTimeout(resolve, 5));
    await open(); release(); assert.equal((await confirmation).status, 409);
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM voting_credentials").get().n, 1);
    assert.equal(db.prepare("SELECT verified_at FROM student_accounts WHERE student_id=2").get().verified_at, null);
  } finally { release(); fakeChain.results = original; }
});
test("replacing a code during an awaiting login or submission revokes the older request", async () => {
  fixture(); let code = await verified(); await open();
  const original = fakeChain.results;
  async function heldRequest(route, body, session) {
    let release, started = false;
    const waiting = new Promise((resolve) => { release = resolve; });
    fakeChain.results = async () => { started = true; const snapshot = await original(); await waiting; return snapshot; };
    election.invalidate();
    try {
      const pending = request(route, body, session);
      while (!started) await new Promise((resolve) => setTimeout(resolve, 5));
      assert.equal((await request("/student/resend-voting-code", { email: registration().email, password })).status, 202);
      code = votingCode(); release(); assert.equal((await pending).status, 401);
    } finally { release(); fakeChain.results = original; election.invalidate(); }
  }
  await heldRequest("/vote/login", { token: code });
  const login = await request("/vote/login", { token: code }); assert.equal(login.status, 200);
  await heldRequest("/vote/submit", { selections: { 1: 1 } }, login.data.token);
  assert.equal(broadcasts, 0); assert.equal(db.prepare("SELECT COUNT(*) AS n FROM vote_submissions").get().n, 0);
});
test("approved roster email imports are normalized and unique and cannot replace an account email", async () => {
  fixture(); await verified();
  const upload = (csv) => request("/admin/students/upload", { csv }, admin);
  const header = "lrn,last_name,first_name,grade,section,approved_email\n";
  const changed = await upload(header + "000000000001,Student,Local,7,A,other@example.invalid"); assert.equal(changed.status, 409);
  const duplicate = await upload(header + "000000000002,Student,Second,7,A,STUDENT@EXAMPLE.INVALID"); assert.equal(duplicate.status, 409);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM students").get().n, 1);
  const added = await upload(header + "000000000002,Student,Second,7,A,SECOND@EXAMPLE.INVALID"); assert.equal(added.status, 200);
  assert.equal(db.prepare("SELECT approved_email FROM students WHERE lrn='000000000002'").get().approved_email, "second@example.invalid");
});

test("email access activation is reversible before opening, audited and restricted to administrators", async () => {
  fixture(); settings.set("email_access_active", "0");
  const input = { enabled: true, reason: "Approved isolated test enrollment." };
  assert.equal((await request("/student/register", registration())).status, 409);
  assert.equal((await request("/admin/election/email-access", input)).status, 401);
  const student = jwt.sign({ sub: 1, role: "voter" }, process.env.JWT_SECRET);
  assert.equal((await request("/admin/election/email-access", input, student)).status, 401);
  assert.equal((await request("/admin/election/email-access", { enabled: true }, admin)).status, 400);
  assert.equal((await request("/admin/election/email-access", input, admin)).status, 200);
  await verified(); const before = db.prepare("SELECT COUNT(*) AS n FROM voting_credentials").get().n;
  assert.equal((await request("/admin/election/email-access", { enabled: false, reason: "Pause before opening." }, admin)).status, 200);
  assert.equal(settings.get("voting_access"), "email"); assert.equal(settings.get("email_access_active"), "0");
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM voting_credentials").get().n, before);
  assert.equal((await request("/student/resend-voting-code", { email: registration().email, password })).status, 409);
  const events = await request("/admin/election/email-access", undefined, admin);
  assert.equal(events.data.events.length, 2); assert.equal(events.data.events[0].admin_id, 1);
  assert.equal((await request("/admin/election/email-access", input, admin)).status, 200);
  await open();
  assert.equal((await request("/admin/election/email-access", { enabled: false, reason: "Forbidden during voting." }, admin)).status, 409);
  assert.equal(settings.get("email_access_active"), "1");
});
