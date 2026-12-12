const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const jwt = require('jsonwebtoken');
const qa = require('./helpers/qa-app.cjs');
const { resetAdmin } = require('../scripts/reset-admin');
const security = require('../src/registration-security');
const relay = require('../src/receipt-chain');
const server = qa.app.listen(0, '127.0.0.1');
const ready = new Promise(resolve => server.once('listening', resolve));
const admin = jwt.sign({ sub: 1, role: 'admin' }, process.env.JWT_SECRET);
async function request(url, { method = 'GET', body, token = admin, json = true } = {}) {
  await ready;
  const response = await fetch(`http://127.0.0.1:${server.address().port}/api${url}`, { method,
    headers: { ...(json ? { 'Content-Type': 'application/json' } : {}), 'X-ANHS-Request': '1',
      ...(token ? { Authorization: `Bearer ${token}` } : {}) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  return { status: response.status, data: await response.json(), retryAfter: response.headers.get('retry-after') };
}
const login = password => request('/admin/login', { method: 'POST', token: null,
  body: { email: qa.credentials.email, password: password ?? qa.credentials.password } });
function student(index = 1, email = '') {
  const info = qa.db.prepare(`INSERT INTO students(lrn, first_name, last_name, grade, section, school_email)
    VALUES (?, ?, 'Example', 'Grade 7', 'A', ?)`).run(String(index).padStart(12, '0'), `Student${index}`, email);
  return qa.db.prepare('SELECT * FROM students WHERE id = ?').get(info.lastInsertRowid);
}
after(async () => { await new Promise(resolve => server.close(resolve)); qa.close(); });

test('client success claims cannot create receipts and existing receipt formats remain readable', async t => {
  qa.fixture({ published: true });
  const original = relay.vote;
  t.after(() => { relay.vote = original; });
  relay.vote = async (_id, _nullifier, _choices, prepared) => {
    prepared({ signature: 'test-confirmed-signature', lastValidBlockHeight: 100 });
    return { signature: 'test-confirmed-signature' };
  };
  const candidate=student(1,'student@gmail.com');
  const code = security.issue(candidate);
  const verificationId=require('node:crypto').randomBytes(32).toString('hex');
  qa.db.prepare("INSERT INTO vote_email_verifications(id,student_id,election_id,email,confirmation_token_hash,status,expires_at,created_at) VALUES (?,?,101,?,?,'confirmed',?,?)").run(verificationId,candidate.id,candidate.school_email,verificationId,Date.now()+600000,Date.now());
  const session = await request('/vote/login', { method: 'POST', token: null, body: { token: code, verificationId } });
  assert.equal(session.status, 200);
  const submitted = await request('/vote/submit', { method: 'POST', token: session.data.token, body: { selections: { 1: 1 }, success:true, signature:'unverified-client-claim' } });
  assert.equal(submitted.status, 400);
  assert.equal(qa.db.prepare('SELECT COUNT(*) AS n FROM receipts').get().n, 0);
  qa.db.prepare("INSERT INTO receipts(receipt_code,token_hash,kind) VALUES ('ABCDEF123456789012','format-only-fixture','receipt-v2')").run();
  const lookup = await request('/public/receipt/ABCDEF123456789012', { token: null });
  assert.equal(lookup.data.valid, true);
  assert.equal(lookup.data.kind, 'receipt-v2');
  qa.db.prepare("INSERT INTO receipts(receipt_code, token_hash, kind) VALUES ('LEGACY000001', 'legacy-test-hash', 'abstain')").run();
  assert.equal((await request('/public/receipt/LEGACY000001', { token: null })).data.valid, true);
  assert.equal((await request('/public/receipt/INVALID-LENGTH', { token: null })).data.valid, false);
});

test('missing bodies return validation errors and published ballot mutations remain locked', async () => {
  qa.fixture();
  for (const endpoint of ['/admin/positions', '/admin/tokens/generate'])
    assert.equal((await request(endpoint, { method: 'POST', json: false })).status, 400);
  qa.fixture({ published: true });
  for (const [endpoint, body] of [['/admin/positions', { name: 'Extra position' }], ['/admin/candidates', { position_id: 1, full_name: 'Extra candidate' }],
    ['/admin/students/upload', { csv: 'LRN,SchoolEmail\n000000000001,a@school.example' }]])
    assert.equal((await request(endpoint, { method: 'POST', body })).status, 409);
  assert.equal((await request('/admin/candidates/1', { method: 'DELETE' })).status, 404);
  assert.equal(qa.db.prepare('SELECT count(*) AS n FROM candidates').get().n, 1);
});

test('candidate and publication preflight enforce contract capacity and UTF-8 limits before writes', async () => {
  qa.fixture();
  assert.equal((await request('/admin/positions', { method: 'POST', body: { name: 'ñ'.repeat(17) } })).status, 400);
  assert.equal((await request('/admin/candidates', { method: 'POST', body: { position_id: 1, full_name: 'ñ'.repeat(21) } })).status, 400);
  for (let i = 1; i <= 9; i++) assert.equal((await request('/admin/candidates', { method: 'POST', body: { position_id: 1, full_name: `Candidate ${i}` } })).status, 201);
  const excess = await request('/admin/candidates', { method: 'POST', body: { position_id: 1, full_name: 'Eleventh Candidate' } });
  assert.equal(excess.status, 400); assert.match(excess.data.error, /at most 10/);
  qa.db.prepare("INSERT INTO candidates(position_id, full_name) VALUES (1, 'Historical excess candidate')").run();
  assert.equal((await request('/admin/blockchain/publish', { method: 'POST' })).status, 400);
  assert.equal(qa.settings.get('publishing'), null);
  assert.equal(qa.db.prepare('SELECT count(*) AS n FROM candidates').get().n, 11);
});

test('directories page through every record and print exports exceed 1,000 without exposing private tokens', async () => {
  qa.fixture();
  qa.db.transaction(() => { for (let i = 1; i <= 1002; i++) student(i); })();
  const first = await request('/admin/students?page=1&limit=500');
  const second = await request('/admin/students?page=2&limit=500');
  const last = await request('/admin/students?page=3&limit=500');
  assert.equal(first.data.total, 1002); assert.equal(first.data.totalPages, 3);
  const ids = [...first.data.students, ...second.data.students, ...last.data.students].map(s => s.id);
  assert.equal(new Set(ids).size, 1002);
  const registration = await request('/admin/registration?page=3&pageSize=500');
  assert.equal(registration.data.total, 1002); assert.equal(registration.data.students.length, 2);
  qa.db.prepare("INSERT INTO voting_tokens(code,student_id,grade) SELECT printf('%08X',id),id,grade FROM students").run();
  const directory = await request('/admin/tokens?page=3&pageSize=500');
  assert.equal(directory.data.tokens.length, 2); assert.equal(directory.data.total, 1002);
  const privateStudent = student(1003);
  const privateCode = security.issue(privateStudent);
  qa.db.prepare("UPDATE voting_tokens SET used=1, state='USED' WHERE id=(SELECT min(id) FROM voting_tokens)").run();
  const exported = await request('/admin/tokens?status=unused&export=1');
  assert.equal(exported.data.tokens.length, 1001);
  assert.equal(exported.data.tokens.some(t => t.used || t.source === 'self' || t.code === privateCode), false);
  assert.equal((await request('/admin/tokens?grade=Grade%209&export=1')).data.tokens.length, 0);
  for (const query of ['page=0', 'page=1.5', 'pageSize=501', 'page=-1', 'pageSize=0'])
    assert.equal((await request(`/admin/students?${query}`)).status, 400);
});

test('password reset durably rejects copied old sessions and fresh login uses the new version', async t => {
  qa.fixture();
  const original = qa.db.prepare('SELECT password_hash FROM admins WHERE id=1').get().password_hash;
  t.after(() => qa.db.prepare('UPDATE admins SET password_hash=? WHERE id=1').run(original));
  const before = await login(); assert.equal(before.status, 200);
  resetAdmin(process.env.DB_PATH, qa.credentials.email, 'new-audit-password');
  assert.equal((await request('/admin/me', { token: before.data.token })).status, 401);
  assert.equal((await request('/admin/me', { token: admin })).status, 401);
  assert.equal((await login()).status, 401);
  const fresh = await login('new-audit-password'); assert.equal(fresh.status, 200);
  assert.equal((await request('/admin/me', { token: fresh.data.token })).status, 200);
  assert.notEqual(jwt.decode(fresh.data.token).sessionVersion, jwt.decode(before.data.token).sessionVersion);
});

test('admin login throttling persists, returns Retry-After and does not lock every account on a shared IP', async () => {
  qa.fixture();
  for (let i = 0; i < 10; i++) assert.equal((await login('wrong')).status, 401);
  const limited = await login('wrong'); assert.equal(limited.status, 429); assert.ok(Number(limited.retryAfter) > 0);
  const other = await request('/admin/login', { method: 'POST', token: null, body: { email: 'other@example.invalid', password: 'wrong' } });
  assert.equal(other.status, 401);
  const limits = qa.db.prepare("SELECT key,value FROM settings WHERE key GLOB 'admin_login_limit:*'").all();
  assert.ok(limits.length >= 2); assert.ok(!JSON.stringify(limits).includes(qa.credentials.email));
  for (const row of limits) qa.db.prepare('UPDATE settings SET value=? WHERE key=?').run(JSON.stringify({ count: 100, until: Date.now() - 1 }), row.key);
  assert.equal((await login()).status, 200);
});

test('school email completion works after publication, previews without writes and preserves identities and tokens', async () => {
  qa.fixture({ published: true }); qa.settings.set('registration_open', '0');
  const row = student(); security.issue(row, 'admin');
  const tokenBefore = qa.db.prepare('SELECT * FROM voting_tokens WHERE student_id=?').get(row.id);
  const csv = `LRN,SchoolEmail\n${row.lrn},Student1@school.example`;
  const preview = await request('/admin/registration/school-emails/preview', { method: 'POST', body: { csv } });
  assert.equal(preview.status, 200); assert.equal(preview.data.added, 1);
  assert.equal(qa.db.prepare('SELECT school_email FROM students WHERE id=?').get(row.id).school_email, '');
  const imported = await request('/admin/registration/school-emails/import', { method: 'POST', body: { csv } });
  assert.equal(imported.status, 200); assert.equal(imported.data.added, 1);
  const after = qa.db.prepare('SELECT * FROM students WHERE id=?').get(row.id);
  assert.equal(after.school_email, 'student1@school.example');
  for (const key of ['lrn','first_name','last_name','grade','section','active','has_voted']) assert.equal(after[key], row[key]);
  assert.deepEqual(qa.db.prepare('SELECT * FROM voting_tokens WHERE student_id=?').get(row.id), tokenBefore);
  assert.equal((await request('/admin/registration/school-emails/import', { method: 'POST', body: { csv } })).data.unchanged, 1);
  assert.equal((await request('/admin/registration/school-emails/import', { method: 'POST', body: { csv: `LRN,SchoolEmail\n${row.lrn},replacement@school.example` } })).status, 409);
  assert.ok(qa.db.prepare("SELECT 1 FROM admin_audit WHERE action='SCHOOL_EMAIL_COMPLETED' AND subject_id=?").get(row.id));
});

test('school email import rejects open registration, conflicting rows, extra columns and unauthorized requests atomically', async () => {
  qa.fixture({ published: true }); const a = student(1), b = student(2);
  const endpoint = '/admin/registration/school-emails/import';
  const csv = `LRN,SchoolEmail\n${a.lrn},a@school.example\n${b.lrn},b@school.example`;
  assert.equal((await request(endpoint, { method: 'POST', body: { csv } })).status, 409);
  qa.settings.set('registration_open', '0');
  for (const invalid of [csv.replace('b@school.example','a@school.example'), csv.replace(b.lrn, '999999999999'),
    csv.replace('b@school.example','b@outside.example'), 'LRN,SchoolEmail,FirstName\n000000000001,a@school.example,Altered'])
    assert.equal((await request(endpoint, { method: 'POST', body: { csv: invalid } })).status, 400);
  assert.equal(qa.db.prepare("SELECT count(*) AS n FROM students WHERE school_email!=''").get().n, 0);
  assert.equal((await request(endpoint, { method: 'POST', token: null, body: { csv } })).status, 401);
  qa.db.prepare("UPDATE students SET school_email='a@school.example' WHERE id=?").run(b.id);
  assert.equal((await request(endpoint, { method: 'POST', body: { csv } })).status, 409);
  assert.equal(qa.db.prepare('SELECT school_email FROM students WHERE id=?').get(a.id).school_email, '');
});
