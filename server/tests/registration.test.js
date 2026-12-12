const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const jwt = require('jsonwebtoken');
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'anhs-registration-'));
Object.assign(process.env, { DB_PATH: path.join(temp, 'test.sqlite'), JWT_SECRET: 'test-jwt-only',
  TOKEN_PEPPER: 'test-pepper-'.repeat(4), OTP_SECRET: 'test-otp-'.repeat(5), NULLIFIER_SECRET: 'test-nullifier-'.repeat(4),
  ADMIN_EMAIL: 'test@example.invalid', ADMIN_PASSWORD: 'test-only-password', SCHOOL_EMAIL_DOMAIN: 'school.example',
  SMTP_HOST: 'mock.invalid', SMTP_FROM: 'mock@school.example', GOOGLE_CLIENT_ID: '123456789-mock.apps.googleusercontent.com', SOLANA_COMMITMENT: 'confirmed' });
let sent = [], sendFailure = false, mailAvailable = true, mode = 'success', calls = 0, height = 200, statuses = new Map(), receiptExists = false, hold, resume, chainStatus = 1, configured = 0, relayReady = true;
const mailPath = require.resolve('../src/mailer');
require.cache[mailPath] = { id: mailPath, filename: mailPath, loaded: true, exports: { configured: () => mailAvailable,
  sendOtp: async (email, otp) => { if (sendFailure) throw Object.assign(new Error('Email unavailable.'), { status: 503 }); sent.push({ email, otp }); } } };
const positions = [{ index: 0, name: 'President', candidates: [{ name: 'Ana', votes: 0 }, { name: 'Zed', votes: 0 }] }];
const fakeChain = { results: async () => ({ title: 'Test', status: chainStatus, positions, tokensRegistered: 0, authority: 'mock-authority', electionAddress: 'mock-address' }),
  authority: { toBase58: () => 'mock-authority' }, receiptContext: () => ({}), createElection: async () => 'mock-address',
  setStatus: async (_id, status) => { chainStatus = status; },
  registerTokens: async () => { throw new Error('Receipt publishing must never register tokens.'); },
  verifyTokens: async () => { throw new Error('Receipt opening must never require token accounts.'); },
  signatureStatuses: async (sigs) => sigs.map((sig) => statuses.get(sig) || null), blockHeight: async () => height,
  explorerTx: (s) => `https://explorer.solana.com/tx/${s}?cluster=devnet` };
const chainPath = require.resolve('../src/chain');
require.cache[chainPath] = { id: chainPath, filename: chainPath, loaded: true, exports: fakeChain };
const relayPath = require.resolve('../src/receipt-chain');
const fakeRelay = { digest: (c) => crypto.createHash('sha256').update(JSON.stringify(c)).digest('hex'),
  commitment: () => process.env.SOLANA_COMMITMENT,
  configure: async () => { configured++; },
  readiness: async () => ({ ready: relayReady, blockers: relayReady ? [] : [{ code: 'RELAY_MISSING', message: 'The receipt relay is missing.' }] }),
  assertReady: async () => { if (!relayReady) throw Object.assign(new Error('The receipt relay is missing.'), { status: 409 }); return { ready: true, blockers: [] }; },
  sufficient: (s) => s && !s.err && (s.confirmationStatus === 'finalized' || process.env.SOLANA_COMMITMENT === 'confirmed' && s.confirmationStatus === 'confirmed'),
  hasReceipt: async () => receiptExists,
  vote: async (_id, _nullifier, _choices, onPrepared) => {
    calls++;
    if (mode === 'no-sol') throw Object.assign(new Error('insufficient SOL'), { status: 402 });
    const signature = `vote-${calls}`;
    onPrepared({ signature, lastValidBlockHeight: 100 });
    if (mode === 'preflight-no-sol') throw Object.assign(new Error('Rejected before broadcast'), { status: 402, definitiveFailure: true });
    if (mode === 'hold') { hold(); await new Promise((resolve) => { resume = resolve; }); }
    if (mode === 'expired') throw Object.assign(new Error('Expired'), { status: 503 });
    statuses.set(signature, { err: null, confirmationStatus: 'confirmed' });
    if (mode === 'lost') throw Object.assign(new Error('Lost confirmation'), { status: 503 });
    return { signature };
  } };
require.cache[relayPath] = { id: relayPath, filename: relayPath, loaded: true, exports: fakeRelay };
const app = require('../src/index');
const db = require('../src/db');
const settings = require('../src/settings');
const security = require('../src/registration-security');
const election = require('../src/election');
const server = app.listen(0, '127.0.0.1');
const ready = new Promise((resolve) => server.once('listening', resolve));
const admin = jwt.sign({ sub: 1, role: 'admin' }, process.env.JWT_SECRET);
async function request(url, { method = 'GET', body, token, header = true, origin } = {}) {
  await ready;
  const res = await fetch(`http://127.0.0.1:${server.address().port}/api${url}`, { method,
    headers: { 'Content-Type': 'application/json', ...(header ? { 'X-ANHS-Request': '1' } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(origin ? { Origin: origin } : {}) },
    body: body ? JSON.stringify(body) : undefined });
  const text = await res.text(); return { status: res.status, data: res.headers.get('content-type')?.includes('json') ? JSON.parse(text) : text, cache: res.headers.get('cache-control') };
}
function fixture() {
  for (const table of ['vote_email_verifications', 'registration_challenges', 'registration_oauth_states', 'registration_limits', 'admin_audit', 'private_vote_submissions', 'receipt_transactions', 'submission_batches', 'receipts', 'voter_sessions', 'voting_tokens', 'candidates', 'students', 'positions', 'settings']) db.prepare(`DELETE FROM ${table}`).run();
  db.prepare("INSERT INTO students(id, lrn, first_name, given_name, last_name, school_email, grade, section) VALUES (1, '123456789012', 'Juan', 'Santos', 'Cruz', 'juan@school.example', 'Grade 7', 'A')").run();
  db.prepare("INSERT INTO positions(id, name) VALUES (1, 'President')").run();
  db.prepare("INSERT INTO candidates(id, full_name, position_id) VALUES (11, 'Ana', 1), (12, 'Zed', 1)").run();
  settings.set('voting_protocol', 'receipt-v2'); settings.set('registration_open', '1'); settings.set('election_id', 101); settings.set('status', 'open'); settings.set('election_address', 'mock-address');
  settings.set('title', 'Test'); chainStatus = 1; configured = 0; relayReady = true;
  sent = []; sendFailure = false; mailAvailable = true; mode = 'success'; calls = 0; height = 200; statuses.clear(); receiptExists = false; election.invalidate(); process.env.SOLANA_COMMITMENT = 'confirmed';
}
const form = { lrn: '123456789012', first_name: 'Juan', middle_name: 'Santos', last_name: 'Cruz', email: 'juan@school.example', consent: true };
const start = (body = form) => request('/registration/start', { method: 'POST', body });
async function registered() { return security.issue(db.prepare('SELECT * FROM students WHERE id=1').get(),'admin');
}
async function login(token) {
  const id=crypto.randomBytes(32).toString('hex');
  db.prepare("INSERT INTO vote_email_verifications(id,student_id,election_id,email,confirmation_token_hash,status,expires_at,created_at) VALUES (?,1,101,'juan@school.example',?,'confirmed',?,?)").run(id,id,Date.now()+600000,Date.now());
  const verificationId=id;
  const r = await request('/vote/login', { method: 'POST', body: { token, verificationId } }); assert.equal(r.status, 200); return r.data.token; }
// Historical relay state-machine compatibility tests call the module directly.
// The HTTP submit route now accepts only independently verified wallet intents.
// Actual wallet transfers, confirmation and restart recovery are in test:flow.
const submit = async (token, selections = {1:11}) => {
  const payload=jwt.decode(token), row=db.prepare('SELECT * FROM voting_tokens WHERE id=?').get(payload.sub);
  try { return {status:200,data:await require('../src/receipt-voting').submit({voterElectionId:payload.electionId,voterNullifier:payload.nullifier,body:{selections}},row,[{id:1,candidates:[{id:11},{id:12}]}],chainStatus)}; }
  catch(error) {return {status:error.status||500,data:{error:error.message}};}
};
after(async () => { await new Promise((resolve) => server.close(resolve)); db.close(); fs.rmSync(temp, { recursive: true, force: true }); });


test('concurrent vote requests, DB claim, idempotent response and privacy separation', async () => {
  fixture(); const token = await registered(), session = await login(token);
  mode = 'hold'; const prepared = new Promise((resolve) => { hold = resolve; });
  const first = submit(session); await prepared;
  assert.equal((await submit(session)).status, 423);
  const row = db.prepare('SELECT * FROM voting_tokens').get();
  await assert.rejects(require('../src/receipt-voting').submit({ voterElectionId: 101, voterNullifier: security.nullifier(token, 101), body: { selections: { 1: 11 } } }, row,
    [{ id: 1, candidates: [{ id: 11 }, { id: 12 }] }], 1), { status: 423 });
  resume(); const result = await first; assert.equal(result.status, 200);
  assert.deepEqual((await submit(session)).data, result.data); assert.equal(calls, 1);
  const student = db.prepare('SELECT * FROM students').get(); assert.equal(student.has_voted, 1); assert.equal(student.voted_at, null);
  const vote = db.prepare('SELECT * FROM private_vote_submissions').get(); assert.equal(vote.nullifier, security.nullifier(token, 101)); assert.ok(!Object.hasOwn(vote, 'student_id')); assert.ok(!JSON.stringify(vote).includes(token));
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM submission_batches').get().n, 0);
});
test('lost confirmation keeps recovery blocked and reconciles without resending', async () => {
  fixture(); const token = await registered(), session = await login(token); mode = 'lost';
  assert.equal((await submit(session)).status, 503);
  assert.equal(db.prepare('SELECT state FROM voting_tokens').get().state, 'VOTING');
  assert.equal((await start({ ...form, purpose: 'recover' })).status, 404);
  mode = 'success'; assert.equal((await submit(session)).status, 200); assert.equal(calls, 1);
});
test('unexpired uncertainty and changed ballots cannot trigger a replacement transaction', async () => {
  fixture(); const token = await registered(), session = await login(token); mode = 'expired'; height = 50;
  await submit(session); assert.equal((await submit(session, { 1: 12 })).status, 409);
  assert.equal(db.prepare('SELECT state FROM voting_tokens').get().state, 'VOTING');
  assert.equal((await submit(session)).status, 503); assert.equal(calls, 1);
  height = 200; receiptExists = true; assert.equal((await submit(session)).status, 503); assert.equal(calls, 1);
  receiptExists = false; mode = 'success'; assert.equal((await submit(session)).status, 200); assert.equal(calls, 2);
});
test('out of SOL and retry limit preserve the token; finalized mode waits for finalization', async () => {
  fixture(); const token = await registered(), session = await login(token); mode = 'no-sol';
  assert.equal((await submit(session)).status, 402); assert.equal(db.prepare('SELECT state FROM voting_tokens').get().state, 'ACTIVE');
  db.prepare('UPDATE voting_tokens SET retry_count = 5').run(); assert.equal((await submit(session)).status, 429);
  db.prepare('UPDATE voting_tokens SET retry_count = 0').run(); mode = 'lost'; process.env.SOLANA_COMMITMENT = 'finalized';
  await submit(session); assert.equal((await submit(session)).status, 503);
  statuses.set('vote-2', { err: null, confirmationStatus: 'finalized' });
  assert.equal((await submit(session)).status, 200);
});
test('an explicit insufficient-funds preflight failure releases a prepared claim for immediate retry', async () => {
  fixture(); const token = await registered(), session = await login(token); mode = 'preflight-no-sol';
  assert.equal((await submit(session)).status, 402);
  assert.equal(db.prepare('SELECT state FROM voting_tokens').get().state, 'ACTIVE');
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM private_vote_submissions').get().n, 0);
  mode = 'success'; assert.equal((await submit(session)).status, 200);
});
test('admin approval, bulk fallback, revoke, reject, reports and closed registration', async () => {
  fixture();
  assert.equal((await request('/admin/registration')).status, 401);
  const generated = await request('/admin/tokens/generate', { method: 'POST', token: admin, body: { mode: 'name', student_id: 1 } }); assert.equal(generated.status, 201);
  assert.match((await request('/admin/registration/export?kind=tokens', { token: admin })).data, /[A-F0-9]{32}/);
  const action = (name) => request(`/admin/registration/students/1/${name}`, { method: 'POST', token: admin, body: {} });
  assert.equal((await action('revoke')).status, 200); assert.equal((await action('reject')).status, 200);
  assert.equal((await start()).status, 404); assert.equal((await action('approve')).status, 200);
  assert.equal((await action('regenerate')).status, 200);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM voting_tokens WHERE state = 'ACTIVE'").get().n, 1);
  assert.ok((await request('/admin/registration/export?kind=report', { token: admin })).data.includes('VERIFIED'));
  assert.ok((await request('/admin/registration', { token: admin })).data.audit.length >= 6);
  await request('/admin/registration/settings', { method: 'POST', token: admin, body: { open: false } }); assert.equal((await start()).status, 404);
});
test('receipt election publishes and opens with zero tokens and no on-chain token registration', async () => {
  fixture(); settings.set('election_address', ''); settings.set('status', 'pending'); chainStatus = 0;
  assert.equal((await request('/admin/blockchain/publish', { method: 'POST', token: admin, body: {} })).status, 202);
  let job;
  for (let i = 0; i < 30; i++) { job = await request('/admin/blockchain/job', { token: admin }); if (!job.data.job.running) break; }
  assert.equal(job.data.job.error, ''); assert.equal(configured, 1); assert.equal(settings.get('status'), 'published');
  assert.equal((await request('/admin/status', { method: 'POST', token: admin, body: { status: 'open' } })).status, 200);
  assert.equal(chainStatus, 1); assert.equal(calls, 0);
});
test('opening registration reports missing verification and security setup without opening a broken flow', async () => {
  fixture(); mailAvailable = false;
  const saved = { domain: process.env.SCHOOL_EMAIL_DOMAIN, id: process.env.GOOGLE_CLIENT_ID, otp: process.env.OTP_SECRET };
  try {
    process.env.SCHOOL_EMAIL_DOMAIN = ''; process.env.GOOGLE_CLIENT_ID = ''; process.env.OTP_SECRET = '';
    const info = await request('/admin/registration', { token: admin });
    assert.equal(info.data.readiness.ready, false); assert.equal(info.data.readiness.securityConfigured, false);
    assert.deepEqual(info.data.readiness.blockers.map((item) => item.code), ['SECURITY_KEYS', 'SCHOOL_DOMAIN', 'SMTP_DELIVERY']);
    settings.set('registration_open', '0');
    const open = await request('/admin/registration/settings', { method: 'POST', token: admin, body: { open: true } });
    assert.equal(open.status, 503); assert.match(open.data.error, /SMTP sender/); assert.equal(settings.get('registration_open'), '0');
    assert.ok(!JSON.stringify(info.data).includes(saved.otp));
  } finally { process.env.SCHOOL_EMAIL_DOMAIN = saved.domain; process.env.GOOGLE_CLIENT_ID = saved.id; process.env.OTP_SECRET = saved.otp; }
});
test('email OTP registration opens without a Google client ID once SMTP is available', async () => {
  fixture(); mailAvailable = false; settings.set('registration_open', '0');
  const saved = { domain: process.env.SCHOOL_EMAIL_DOMAIN, id: process.env.GOOGLE_CLIENT_ID };
  try {
    process.env.SCHOOL_EMAIL_DOMAIN = ''; process.env.GOOGLE_CLIENT_ID = '';
    const setup = { domain: 'school.example' };
    const save = (body) => request('/admin/registration/verification', { method: 'POST', token: admin, body });
    assert.equal((await save({ ...setup, domain: '@school.example' })).status, 400);
    assert.equal((await save({ ...setup, googleClientId: 'not-created' })).status, 400);
    const result = await save(setup); assert.equal(result.status, 200); assert.equal(result.data.readiness.ready, false);
    assert.equal(result.data.readiness.blockers[0].code, 'SMTP_DELIVERY');
    assert.equal(settings.get('registration_domain'), 'school.example');
    assert.equal(settings.get('registration_google_client_id'), null);
    assert.equal((await request('/admin/registration/settings', { method: 'POST', token: admin, body: { open: true } })).status, 503);
    // A previously configured Google client cannot replace OTP email delivery.
    settings.set('registration_google_client_id', '123456789-mock.apps.googleusercontent.com');
    assert.equal((await request('/admin/registration/settings', { method: 'POST', token: admin, body: { open: true } })).status, 503);
    settings.set('registration_google_client_id', ''); mailAvailable = true;
    assert.equal((await request('/admin/registration/settings', { method: 'POST', token: admin, body: { open: true } })).status, 200);
    assert.equal((await request('/registration/config')).status,404);
    assert.equal(require('../src/registration-security').allowedEmail('juan@school.example'), true);
    assert.equal(require('../src/registration-security').allowedEmail('juan@other.school.example'), false);
    assert.equal((await start()).status,404); assert.equal(sent.length,0);
    assert.ok((await request('/admin/registration', { token: admin })).data.audit.some((item) => item.action === 'VERIFICATION_SETTINGS_SAVED'));
  } finally { process.env.SCHOOL_EMAIL_DOMAIN = saved.domain; process.env.GOOGLE_CLIENT_ID = saved.id; }
});
test('verification changes require closed registration, respect environment configuration and invalidate old challenges', async () => {
  fixture();
  const setup = { domain: 'school.example', googleClientId: '123456789-mock.apps.googleusercontent.com' };
  const save = (body) => request('/admin/registration/verification', { method: 'POST', token: admin, body });
  assert.equal((await save({ ...setup, domain: 'other.example' })).status, 409);
  settings.set('registration_open', '0');
  assert.equal((await save({ ...setup, domain: 'other.example' })).status, 409);
  const saved = { domain: process.env.SCHOOL_EMAIL_DOMAIN, id: process.env.GOOGLE_CLIENT_ID };
  try {
    process.env.SCHOOL_EMAIL_DOMAIN = ''; process.env.GOOGLE_CLIENT_ID = '';
    settings.set('registration_domain', setup.domain); settings.set('registration_google_client_id', setup.googleClientId);
    settings.set('registration_open', '1');
    db.prepare("INSERT INTO registration_challenges(id,student_id,election_id,purpose,email,otp_hash,expires_at,sent_at) VALUES ('historical-challenge',1,101,'register','juan@school.example','historical-hash',0,0)").run();
    db.prepare("INSERT INTO registration_oauth_states VALUES ('historical-nonce',0)").run();
    settings.set('registration_open', '0');
    assert.equal((await save({ ...setup, domain: 'other.example' })).status, 200);
    assert.equal(db.prepare('SELECT consumed FROM registration_challenges').get().consumed, 1);
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM registration_oauth_states').get().n, 0);
  } finally { process.env.SCHOOL_EMAIL_DOMAIN = saved.domain; process.env.GOOGLE_CLIENT_ID = saved.id; }
});


test('opening receipt voting is blocked until the saved relay is verified', async () => {
  fixture(); chainStatus = 0; settings.set('status', 'published'); relayReady = false;
  const blocked = await request('/admin/status', { method: 'POST', token: admin, body: { status: 'open' } });
  assert.equal(blocked.status, 409); assert.equal(chainStatus, 0); assert.equal(settings.get('status'), 'published');
  relayReady = true;
  assert.equal((await request('/admin/status', { method: 'POST', token: admin, body: { status: 'open' } })).status, 200);
  assert.equal(chainStatus, 1);
});

test('registration stays closed until an exact school email domain is configured', async () => {
  fixture(); settings.set('registration_open', '0');
  const original = process.env.SCHOOL_EMAIL_DOMAIN;
  try {
    process.env.SCHOOL_EMAIL_DOMAIN = '';
    settings.set('registration_domain', '');
    const response = await request('/admin/registration/settings', { method: 'POST', token: admin, body: { open: true } });
    assert.equal(response.status, 503);
    assert.match(response.data.error, /school email domain/);
    assert.equal(settings.get('registration_open'), '0');
  } finally { process.env.SCHOOL_EMAIL_DOMAIN = original; }
});
