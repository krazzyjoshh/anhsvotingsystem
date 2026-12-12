const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const jwt = require('jsonwebtoken');
const qa = require('./helpers/qa-app.cjs');
const { db, fixture, credentials } = qa;
let server = qa.app.listen(0, '127.0.0.1');
let ready = new Promise((resolve) => server.once('listening', resolve));
const admin = jwt.sign({ sub: 1, role: 'admin' }, process.env.JWT_SECRET);
const student = { lrn: '000000000101', first_name: 'Ana', last_name: 'Cruz', given_name: '',
  grade: 'Grade 7', section: 'Rizal', sex: 'Female', school_email: 'ana@school.example' };
const header = 'LRN,FirstName,LastName,MiddleName,Grade,Section,SchoolEmail,Sex\n';
function csv(rows) { return header + rows.map((s) => [s.lrn, s.first_name, s.last_name, s.given_name, s.grade, s.section, s.school_email, s.sex].map((v) => `"${String(v ?? '').replaceAll('"', '""')}"`).join(',')).join('\n'); }
async function request(url, { method = 'GET', body, token = admin, json = true } = {}) {
  await ready;
  const response = await fetch(`http://127.0.0.1:${server.address().port}/api${url}`, { method,
    headers: { ...(json ? { 'Content-Type': 'application/json' } : {}), 'X-ANHS-Request': '1', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  const text = await response.text();
  return { status: response.status, data: response.headers.get('content-type')?.includes('json') ? JSON.parse(text) : text };
}
const add = (body = student) => request('/admin/students', { method: 'POST', body });
const upload = (rows) => request('/admin/students/upload', { method: 'POST', body: { csv: csv(rows) } });
after(async () => { await new Promise((resolve) => server.close(resolve)); qa.close(); });

test('QA: admin login rejects injections, wrong credentials, expired sessions and every voter admin operation', async () => {
  fixture();
  for (const email of ["' OR 1=1 --", credentials.email]) {
    assert.equal((await request('/admin/login', { method: 'POST', body: { email, password: 'incorrect' }, token: null })).status, 401);
  }
  const login = await request('/admin/login', { method: 'POST', body: credentials, token: null });
  assert.equal(login.status, 200);
  const expired = jwt.sign({ sub: 1, role: 'admin' }, process.env.JWT_SECRET, { expiresIn: -1 });
  const voter = jwt.sign({ sub: 1, role: 'voter' }, process.env.JWT_SECRET);
  for (const token of [null, 'bad-signature', expired, voter]) {
    for (const [url, method, body] of [['/admin/me', 'GET'], ['/admin/students', 'GET'],
      ['/admin/students', 'POST', student], ['/admin/students/upload', 'POST', { csv: csv([student]) }],
      ['/admin/students/1/active', 'PATCH', { active: false }], ['/admin/registration', 'GET']]) {
      assert.equal((await request(url, { method, body, token })).status, 401, `${method} ${url}`);
    }
  }
});

test('QA: a signed session for a deleted admin cannot access protected data', async () => {
  fixture();
  db.prepare('INSERT INTO admins(id, email, password_hash) SELECT 9999, ?, password_hash FROM admins WHERE id = 1').run('removed@example.invalid');
  const ghost = jwt.sign({ sub: 9999, role: 'admin' }, process.env.JWT_SECRET);
  db.prepare('DELETE FROM admins WHERE id = 9999').run();
  assert.equal((await request('/admin/students', { token: ghost })).status, 401);
});

test('QA: admin logout revokes the credential durably and a fresh login remains usable', async () => {
  fixture();
  const login = () => request('/admin/login', { method: 'POST', body: credentials, token: null });
  const session = await login(); assert.equal(session.status, 200);
  assert.equal((await request('/admin/logout', { method: 'POST', body: {}, token: session.data.token })).status, 200);
  const { DatabaseSync } = require('node:sqlite');
  const persisted = new DatabaseSync(process.env.DB_PATH, { readOnly: true });
  try {
    const markers = persisted.prepare("SELECT * FROM settings WHERE key GLOB 'admin_logout:*'").all();
    assert.equal(markers.length, 1);
    assert.equal(Number(markers[0].value), jwt.decode(session.data.token).exp);
    assert.ok(!JSON.stringify(markers).includes(session.data.token));
  } finally { persisted.close(); }
  assert.equal((await request('/admin/students', { token: session.data.token })).status, 401);
  await new Promise((resolve) => server.close(resolve));
  server = qa.app.listen(0, '127.0.0.1'); ready = new Promise((resolve) => server.once('listening', resolve));
  assert.equal((await request('/admin/me', { token: session.data.token })).status, 401);
  const fresh = await login(); assert.equal(fresh.status, 200); assert.notEqual(fresh.data.token, session.data.token);
  assert.equal((await request('/admin/me', { token: fresh.data.token })).status, 200);
});

test('QA: manual student fields reject wrong formats, oversized input and non-text values without saving', async () => {
  fixture();
  const invalid = [{ lrn: 'invalid id!' }, { lrn: 'a'.repeat(65) }, { grade: 'Grade 99' }, { sex: 'unknown' },
    { first_name: 'a'.repeat(101) }, { section: 'a'.repeat(101) }, { first_name: { nested: 'value' } },
    { school_email: 'a@school..example' }, { school_email: 'a..b@school.example' }];
  for (const patch of invalid) assert.equal((await add({ ...student, ...patch })).status, 400, JSON.stringify(patch));
  assert.equal(db.prepare('SELECT count(*) AS n FROM students').get().n, 0);
});

test('QA: empty or invalid request bodies return a validation error rather than a server error', async () => {
  fixture();
  for (const body of [undefined, [], { first_name: 'Only name' }]) assert.equal((await request('/admin/students', { method: 'POST', body })).status, 400);
  for (const url of ['/admin/students/preview', '/admin/students/upload']) {
    assert.equal((await request(url, { method: 'POST' })).status, 400, url);
  }
  for (const url of ['/admin/students', '/admin/students/preview', '/admin/students/upload']) {
    assert.equal((await request(url, { method: 'POST', json: false })).status, 400, url);
  }
});

test('QA: duplicate normalized school email is rejected manually and skipped with row diagnostics in CSV', async () => {
  fixture(); assert.equal((await add()).status, 201);
  const other = { ...student, lrn: '000000000102', first_name: 'Bea', school_email: '  ANA@school.example  ' };
  assert.equal((await add(other)).status, 409);
  const result = await upload([{ ...other, school_email: 'bea@school.example' }, { ...student, lrn: '000000000103' }]);
  assert.equal(result.status, 200);
  assert.equal(result.data.skipped, 1);
  assert.equal(db.prepare('SELECT count(*) AS n FROM students').get().n, 2);
});

test('QA: CSV preview and import reject duplicate emails and enforce field validation in both protocols', async () => {
  for (const modern of [true, false]) {
    fixture({ modern });
    const duplicate = [{ ...student }, { ...student, lrn: '000000000102', school_email: 'ANA@school.example' }];
    const preview = await request('/admin/students/preview', { method: 'POST', body: { csv: csv(duplicate) } });
    assert.ok(preview.data.skipped > 0, 'duplicate email must be identified in preview');
    for (const patch of [{ school_email: 'invalid' }, { first_name: 'a'.repeat(101) }, { grade: 'Grade 99' }, { sex: 'unknown' }]) {
      const result = await upload([{ ...student, ...patch }]);
      assert.equal(result.status, 400, JSON.stringify(patch));
    }
    assert.equal(db.prepare('SELECT count(*) AS n FROM students').get().n, 0);
  }
});

test('QA: CSV Email, Gmail and Mail headers preview and save student email addresses', async () => {
  for (const modern of [true, false]) {
    for (const label of ['Email', 'Gmail', 'Mail', 'Email Address', 'SchoolEmail']) {
      fixture({ modern });
      const content = csv([{ ...student, school_email: 'ANA@GMAIL.COM' },
        { ...student, lrn: '000000000102', school_email: 'bea@school.example' }]).replace('SchoolEmail', label);
      const preview = await request('/admin/students/preview', { method: 'POST', body: { csv: content } });
      assert.equal(preview.status, 200);
      assert.equal(preview.data.count, 2, label);
      assert.equal(preview.data.mapping.school_email, 6);
      assert.equal(preview.data.rows[0].student.school_email, 'ana@gmail.com');
      assert.ok(!preview.data.warnings.some(warning => warning.includes('not @gmail.com')));
      const imported = await request('/admin/students/upload', { method: 'POST', body: { csv: content,
        options: { mapping: preview.data.mapping } } });
      assert.equal(imported.status, 200);
      assert.equal(imported.data.count, 2);
      assert.deepEqual(db.prepare('SELECT school_email FROM students ORDER BY lrn').all().map(row => row.school_email),
        ['ana@gmail.com', 'bea@school.example']);
    }
  }
});

test('QA: downloadable student template includes email and CSV upload requires it in both protocols', async () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const template = fs.readFileSync(path.join(__dirname, '../../web/public/student-template.csv'), 'utf8').trim();
  assert.equal(template.split(',').at(-1), 'email');
  const row = '000000000101,Cruz,Ana,,Grade 7,Rizal,Female,';
  for (const modern of [true, false]) {
    for (const content of [template + '\n' + row, template + '\n' + row + 'invalid',
      template.replace(',email', '') + '\n' + row.slice(0, -1)]) {
      fixture({ modern });
      const preview = await request('/admin/students/preview', { method: 'POST', body: { csv: content } });
      assert.equal(preview.data.count, 0);
      assert.match(preview.data.rows[0].error, /valid student email is required/i);
      assert.equal((await request('/admin/students/upload', { method: 'POST', body: { csv: content } })).status, 400);
      assert.equal(db.prepare('SELECT COUNT(*) AS n FROM students').get().n, 0);
    }
    const saved = await request('/admin/students/upload', { method: 'POST', body: { csv: template + '\n' + row + 'ana@gmail.com' } });
    assert.equal(saved.status, 200);
    assert.equal(db.prepare('SELECT school_email FROM students').get().school_email, 'ana@gmail.com');
  }
});

test('QA: CSV edits preserve existing sex, participation, token and candidate relationships', async () => {
  fixture(); const created = await add(); assert.equal(created.status, 201);
  db.prepare("INSERT INTO voting_tokens(code, student_id) VALUES ('ABCDEFGH', ?)").run(created.data.id);
  db.prepare('UPDATE candidates SET student_id = ? WHERE id = 1').run(created.data.id);
  db.prepare("UPDATE students SET has_voted = 1, voted_at = '2026-01-01' WHERE id = ?").run(created.data.id);
  const token = db.prepare('SELECT * FROM voting_tokens').get();
  const updated = await upload([{ ...student, grade: 'Grade 8', section: 'Bonifacio' }]);
  assert.equal(updated.status, 200);
  const stored = db.prepare('SELECT * FROM students').get();
  assert.equal(stored.sex, 'Female'); assert.equal(stored.grade, 'Grade 8');
  assert.equal(stored.has_voted, 1); assert.equal(stored.voted_at, '2026-01-01');
  assert.deepEqual(db.prepare('SELECT * FROM voting_tokens').get(), token);
  assert.equal(db.prepare('SELECT student_id FROM candidates').get().student_id, created.data.id);
  assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []);
});

test('QA: voter-roll Sex is previewed and saved; omitted or blank Sex preserves the saved value', async () => {
  fixture();
  await add({ ...student, sex:'Male' });
  const content=csv([{...student,sex:'F'}]);
  const preview=await request('/admin/students/preview',{method:'POST',body:{csv:content}});
  assert.equal(preview.status,200);assert.equal(preview.data.rows[0].student.sex,'Female');
  const saved=await request('/admin/students/upload',{method:'POST',body:{csv:content,options:{mapping:preview.data.mapping,defaults:preview.data.defaults}}});
  assert.equal(saved.status,200);assert.equal(db.prepare('SELECT sex FROM students').get().sex,'Female');
  for(const next of [csv([{...student,sex:''}]),'student_id,full_name,grade_level,section,email\n000000000101,Ana Cruz,7,Rizal,ana@school.example']){
    const checked=await request('/admin/students/preview',{method:'POST',body:{csv:next}});
    assert.equal(checked.data.rows[0].student.sex,'');
    assert.equal((await request('/admin/students/upload',{method:'POST',body:{csv:next,options:{mapping:checked.data.mapping,defaults:checked.data.defaults}}})).status,200);
    assert.equal(db.prepare('SELECT sex FROM students').get().sex,'Female');
  }
});

test('QA: search matches full names and treats SQL injection as data; filters and fixed ordering work', async () => {
  fixture(); await add({ ...student, given_name: 'Santos' });
  await add({ ...student, lrn: '000000000102', school_email: 'bea@school.example', first_name: 'Bea', grade: 'Grade 8', section: 'B' });
  await add({ ...student, lrn: '000000000103', school_email: 'cara@school.example', first_name: 'Cara', grade: 'Grade 10', section: 'C' });
  for (const search of ['Ana Cruz', 'Cruz, Ana', 'Ana Santos Cruz']) {
    const result = await request(`/admin/students?search=${encodeURIComponent(search)}`);
    assert.equal(result.data.students.length, 1, search);
  }
  assert.equal((await request(`/admin/students?search=${encodeURIComponent("' OR 1=1 --")}`)).data.students.length, 0);
  assert.equal((await request('/admin/students?grade=Grade%208&section=B&status=not&active=1')).data.students[0].first_name, 'Bea');
  const all = await request('/admin/students'); assert.deepEqual(all.data.students.map((s) => s.first_name), ['Ana', 'Bea', 'Cara']);
  assert.deepEqual(all.data.sections.map((s) => s.grade), ['Grade 7', 'Grade 8', 'Grade 10']);
});

