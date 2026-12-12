// Run after `npm --prefix web run build`. Uses real UI/API/SQLite and test-only SMTP/chain adapters.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const jwt = require('../../server/node_modules/jsonwebtoken');
process.env.NODE_ENV = 'production';
const qa = require('../../server/tests/helpers/qa-app.cjs');
const report = [], pageErrors = [], unexpectedResponses = [];
const artifacts = path.resolve(__dirname, '../../.browser-tools/qa-browser');
fs.mkdirSync(artifacts, { recursive: true });
const student = { lrn: '000000000101', first_name: 'Ana', last_name: 'Cruz', given_name: '',
  grade: 'Grade 7', section: 'Rizal', school_email: 'ana@school.example', sex: 'Female' };
const csv = 'LRN,LastName,FirstName,MiddleName,SchoolEmail,GradeSection\n' +
  '000000000101,Cruz,Ana,,ana@school.example,8-Bonifacio\n000000000102,Reyes,Bruno,,bruno@school.example,9-Rizal';
let server, browser, origin, activePage;
async function check(name, fn) {
  try { await fn(); report.push({ feature: name, result: 'Pass' }); process.stdout.write(`PASS ${name}\n`); }
  catch (error) {
    report.push({ feature: name, result: 'Fail', error: error.message });
    if (activePage) {
      await activePage.screenshot({ path: path.join(artifacts, 'failure.png'), fullPage: true }).catch(() => {});
      fs.writeFileSync(path.join(artifacts, 'failure.html'), await activePage.content().catch(() => ''));
    }
    throw error;
  }
}
async function api(context, url, { method = 'GET', body, token } = {}) {
  return context.request.fetch(`${origin}/api${url}`, { method,
    headers: { 'X-ANHS-Request': '1', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    ...(body === undefined ? {} : { data: body }) });
}
(async () => {
  qa.fixture();
  server = qa.app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  origin = `http://127.0.0.1:${server.address().port}`;
  browser = await chromium.launch(process.env.BROWSER_EXECUTABLE ? { executablePath: process.env.BROWSER_EXECUTABLE } : { channel: 'msedge' });
  const adminContext = await browser.newContext({ viewport: { width: 1365, height: 900 } });
  const page = await adminContext.newPage();
  const watch = (p) => {
    activePage = p;
    p.setDefaultTimeout(10000); p.setDefaultNavigationTimeout(15000);
    p.on('pageerror', (error) => pageErrors.push(error.message));
    p.on('response', (response) => { if (response.status() >= 500) unexpectedResponses.push({ path: new URL(response.url()).pathname, status: response.status() }); });
  };
  watch(page);
  await check('Admin pages redirect anonymous visitors to login', async () => {
    await page.goto(`${origin}/admin/students`); await page.waitForURL('**/admin/login');
    await page.getByRole('heading', { name: 'Welcome back, Admin' }).waitFor();
  });
  await check('Wrong admin password is rejected; valid login loads the live dashboard', async () => {
    await page.getByLabel('Email address').fill(qa.credentials.email);
    await page.getByLabel('Password', { exact: true }).fill('wrong-password');
    await page.getByRole('button', { name: 'Log in', exact: true }).click();
    await page.getByRole('alert').filter({ hasText: 'Incorrect email or password.' }).waitFor();
    assert.equal(await page.evaluate(() => localStorage.getItem('adminToken')), null);
    await page.getByLabel('Password', { exact: true }).fill(qa.credentials.password);
    await page.getByRole('button', { name: 'Log in', exact: true }).click();
    await page.getByRole('heading', { name: 'Dashboard', exact: true }).waitFor();
  });
  await check('Add student dialog validates empty fields and malformed LRN before saving', async () => {
    await page.getByRole('link', { name: 'Students', exact: true }).click();
    await page.getByRole('button', { name: 'Add student', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Add student', exact: true });
    await dialog.getByRole('button', { name: 'Add', exact: true }).click();
    assert.equal(qa.db.prepare('SELECT count(*) AS n FROM students').get().n, 0);
    for (const [label, value] of [['LRN', 'invalid'], ['First name', student.first_name], ['Last name', student.last_name],
      ['School email', student.school_email], ['Section', student.section]]) await dialog.getByLabel(label, { exact: true }).fill(value);
    await dialog.getByRole('button', { name: 'Add', exact: true }).click();
    assert.equal(await dialog.getByLabel('LRN', { exact: true }).evaluate((el) => el.validity.patternMismatch), true);
    assert.equal(qa.db.prepare('SELECT count(*) AS n FROM students').get().n, 0);
    await dialog.getByLabel('LRN', { exact: true }).fill(student.lrn);
    await dialog.getByLabel('Student sex').selectOption('Female');
    await dialog.getByRole('button', { name: 'Add', exact: true }).click();
    await page.getByText('Student added.', { exact: true }).waitFor();
    await page.getByRole('cell', { name: student.lrn, exact: true }).waitFor();
    assert.equal(qa.db.prepare('SELECT school_email FROM students').get().school_email, student.school_email);
  });
  await check('Duplicate student and duplicate email show validation errors in the dialog', async () => {
    await page.getByRole('button', { name: 'Add student', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Add student', exact: true });
    for (const [label, value] of [['LRN', student.lrn], ['First name', 'Duplicate'], ['Last name', 'Test'],
      ['School email', student.school_email], ['Section', 'Rizal']]) await dialog.getByLabel(label, { exact: true }).fill(value);
    await dialog.getByRole('button', { name: 'Add', exact: true }).click();
    await dialog.getByText('A student with this LRN already exists.', { exact: true }).waitFor();
    await dialog.getByLabel('LRN', { exact: true }).fill('000000000199');
    await dialog.getByRole('button', { name: 'Add', exact: true }).click();
    await dialog.getByText('A student with this school email already exists.', { exact: true }).waitFor();
    await dialog.getByRole('button', { name: 'Close', exact: true }).click();
    assert.equal(qa.db.prepare('SELECT count(*) AS n FROM students').get().n, 1);
  });
  await check('Full-name search, empty results, status filters and deactivation work', async () => {
    await page.getByLabel('Student search').fill('Ana Cruz');
    await page.getByRole('cell', { name: student.lrn, exact: true }).waitFor();
    await page.getByRole('button', { name: 'Set inactive', exact: true }).click();
    await page.getByRole('button', { name: 'Set active', exact: true }).waitFor();
    await page.getByLabel('Filter student status').selectOption('1');
    await page.getByText('No students to display', { exact: true }).waitFor();
    await page.getByLabel('Filter student status').selectOption('0');
    await page.getByRole('button', { name: 'Set active', exact: true }).click();
    await page.getByLabel('Filter student status').selectOption('');
    await page.getByLabel('Student search').fill('no-such-student');
    await page.getByText('No students to display', { exact: true }).waitFor();
    await page.getByLabel('Student search').fill('');
  });
  await check('CSV preview saves nothing; import updates an existing student and adds a new student', async () => {
    await page.getByRole('button', { name: 'CSV upload', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'CSV upload', exact: true });
    await dialog.getByLabel('Student CSV file', { exact: true }).setInputFiles({ name: 'qa-roll.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) });
    await dialog.getByRole('button', { name: 'Import 2 student(s)', exact: true }).waitFor();
    assert.equal(qa.db.prepare('SELECT count(*) AS n FROM students').get().n, 1);
    await dialog.getByRole('button', { name: 'Import 2 student(s)', exact: true }).click();
    await dialog.getByText('2 student(s) uploaded. 1 new, 1 updated.', { exact: true }).waitFor();
    assert.equal(qa.db.prepare('SELECT sex FROM students WHERE lrn = ?').get(student.lrn).sex, 'Female');
    await dialog.getByRole('button', { name: 'Close', exact: true }).click();
    await page.getByLabel('Filter grade').selectOption('Grade 8');
    await page.getByRole('cell', { name: student.lrn, exact: true }).waitFor();
    assert.equal(await page.locator('tbody tr').count(), 1);
    await page.getByLabel('Filter grade').selectOption('');
  });
  await check('Stored HTML displays as text without executing script', async () => {
    const token = await page.evaluate(() => localStorage.getItem('adminToken'));
    const name = '<img src=x onerror="window.__qaXss=1">';
    assert.equal((await api(adminContext, '/admin/students', { method: 'POST', token,
      body: { ...student, lrn: '000000000103', school_email: 'xss@school.example', first_name: name } })).status(), 201);
    await page.getByLabel('Student search').fill('000000000103');
    await page.getByText(`Cruz, ${name}`, { exact: true }).waitFor();
    assert.equal(await page.evaluate(() => window.__qaXss), undefined);
    assert.equal(await page.locator('tbody img').count(), 0);
    await page.getByLabel('Student search').fill('');
  });
  const studentContext = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const registration = await studentContext.newPage(); watch(registration);
  await check('Student registration validates required fields, email and consent without sending mail', async () => {
    await registration.goto(`${origin}/register`);
    await registration.getByRole('button', { name: 'Send verification code', exact: true }).waitFor();
    await registration.getByRole('button', { name: 'Send verification code', exact: true }).click();
    assert.equal(qa.mailbox.length, 0);
    for (const [label, value] of [['First name', 'Ana'], ['Last name', 'Cruz'], ['LRN', student.lrn], ['School email', 'invalid-email']])
      await registration.getByLabel(label, { exact: true }).fill(value);
    await registration.getByRole('button', { name: 'Send verification code', exact: true }).click();
    assert.equal(qa.mailbox.length, 0);
    await registration.getByLabel('School email', { exact: true }).fill(student.school_email);
    await registration.getByRole('button', { name: 'Send verification code', exact: true }).click();
    assert.equal(qa.mailbox.length, 0);
  });
  await check('OTP registration survives reload, rejects wrong codes and issues a private token once', async () => {
    await registration.getByRole('checkbox').check();
    await registration.getByRole('button', { name: 'Send verification code', exact: true }).click();
    await registration.waitForURL('**/register/verify'); assert.equal(qa.mailbox.length, 1);
    assert.equal(await registration.getByRole('button', { name: /Resend in/ }).isDisabled(), true);
    await registration.reload(); await registration.getByLabel('Verification code', { exact: true }).waitFor();
    const pending = await registration.evaluate(() => sessionStorage.getItem('anhs-registration-challenge'));
    assert.ok(!pending.includes(student.lrn) && !pending.includes(student.school_email));
    await registration.getByLabel('Verification code', { exact: true }).fill(qa.mailbox[0].otp === '000000' ? '111111' : '000000');
    await registration.getByRole('button', { name: 'Verify and issue token', exact: true }).click();
    await registration.getByRole('alert').filter({ hasText: /invalid or expired/ }).waitFor();
    await registration.getByLabel('Verification code', { exact: true }).fill(qa.mailbox[0].otp);
    await registration.getByRole('button', { name: 'Verify and issue token', exact: true }).click();
    await registration.waitForURL('**/register/token');
    const token = await registration.getByLabel('Your voting token', { exact: true }).textContent();
    assert.match(token, /^[A-F0-9]{32}$/);
    assert.ok(!JSON.stringify(await registration.evaluate(() => ({ local: { ...localStorage }, session: { ...sessionStorage }, state: history.state }))).includes(token));
    assert.ok(!JSON.stringify(qa.db.prepare('SELECT * FROM voting_tokens').all()).includes(token));
    const stored = qa.db.prepare('SELECT * FROM students WHERE lrn = ?').get(student.lrn);
    assert.equal(stored.registration_status, 'VERIFIED');
    assert.ok(stored.consent_at && stored.verified_at);
    // Keep the credential in test memory only for the subsequent real login.
    registration.qaToken = token;
    await registration.reload(); await registration.waitForURL(`${origin}/register`);
    assert.equal(await registration.getByLabel('Your voting token', { exact: true }).count(), 0);
  });
  await check('Registered student is visible in admin registration list and CSV export', async () => {
    await page.goto(`${origin}/admin/registration`);
    await page.getByRole('heading', { name: 'Registration', exact: true }).waitFor();
    await page.getByLabel('Filter registration status').selectOption('VERIFIED');
    await page.getByRole('cell', { name: student.school_email, exact: true }).waitFor();
    const downloadEvent = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Export registration report', exact: true }).click();
    const exportText = fs.readFileSync(await (await downloadEvent).path(), 'utf8');
    assert.ok(exportText.includes(student.lrn) && exportText.includes('VERIFIED'));
    assert.ok(!exportText.includes(registration.qaToken));
  });
  await check('Duplicate registration is rejected and SMTP failure does not issue a credential', async () => {
    const body = { ...student, email: student.school_email, middle_name: '', consent: true };
    assert.equal((await api(studentContext, '/registration/start', { method: 'POST', body })).status(), 400);
    qa.failDelivery(true);
    const failed = await api(studentContext, '/registration/start', { method: 'POST', body: {
      ...body, lrn: '000000000102', first_name: 'Bruno', last_name: 'Reyes', email: 'bruno@school.example' } });
    assert.equal(failed.status(), 503); qa.failDelivery(false);
    assert.equal(qa.db.prepare('SELECT count(*) AS n FROM voting_tokens').get().n, 1);
  });
  await check('New private token logs into the student dashboard and cannot access admin UI/API', async () => {
    qa.settings.set('status', 'open'); qa.settings.set('election_address', 'qa-election');
    require('../../server/src/election').invalidate();
    await registration.goto(`${origin}/vote`);
    await registration.getByText('8 or 32 characters', { exact: true }).waitFor();
    await registration.getByLabel('Enter your token', { exact: true }).fill(registration.qaToken);
    assert.equal(await registration.locator('.vote-token-counter').textContent(), '32/32');
    await registration.getByRole('button', { name: 'Continue', exact: true }).click();
    await registration.waitForURL('**/vote/dashboard');
    await registration.getByRole('heading', { name: 'Welcome, Ana Cruz', exact: true }).waitFor();
    const voter = await registration.evaluate(() => sessionStorage.getItem('voterToken'));
    assert.equal((await api(studentContext, '/admin/students', { token: voter })).status(), 401);
    await registration.evaluate((value) => localStorage.setItem('adminToken', value), voter);
    await registration.goto(`${origin}/admin/students`); await registration.waitForURL('**/admin/login');
    assert.equal(await registration.evaluate(() => localStorage.getItem('adminToken')), null);
    await registration.goto(`${origin}/vote/logout`); await registration.waitForURL(`${origin}/vote`);
    assert.equal((await api(studentContext, '/vote/me', { token: voter })).status(), 401);
  });
  await check('Published CSV updates are locked and direct student deletion remains disabled', async () => {
    const token = await page.evaluate(() => localStorage.getItem('adminToken'));
    assert.equal((await api(adminContext, '/admin/students/upload', { method: 'POST', body: { csv }, token })).status(), 409);
    assert.equal((await api(adminContext, '/admin/students/1', { method: 'DELETE', token })).status(), 404);
    assert.equal(qa.db.prepare('SELECT count(*) AS n FROM students').get().n, 3);
  });
  await check('Admin logout clears local access; expired sessions redirect and clear storage', async () => {
    const oldToken = await page.evaluate(() => localStorage.getItem('adminToken'));
    await page.getByRole('button', { name: 'Admin account options', exact: true }).click();
    await page.getByRole('button', { name: 'Logout', exact: true }).click();
    await page.waitForURL('**/admin/login');
    assert.equal(await page.evaluate(() => localStorage.getItem('adminToken')), null);
    assert.equal((await api(adminContext, '/admin/me', { token: oldToken })).status(), 401);
    await page.goto(`${origin}/admin/students`); await page.waitForURL('**/admin/login');
    const expired = jwt.sign({ sub: 1, role: 'admin' }, process.env.JWT_SECRET, { expiresIn: -1 });
    await page.evaluate((value) => localStorage.setItem('adminToken', value), expired);
    await page.goto(`${origin}/admin`); await page.waitForURL('**/admin/login');
    assert.equal(await page.evaluate(() => localStorage.getItem('adminToken')), null);
  });
  await check('Public links, assets, 404s, mobile layout, browser errors and SQLite integrity', async () => {
    for (const url of ['/', '/register', '/privacy', '/verify', '/vote']) {
      await registration.goto(`${origin}${url}`);
      await registration.locator('h1').first().waitFor();
      assert.ok(await registration.evaluate(() => document.documentElement.scrollWidth <= innerWidth), url);
    }
    for (const url of ['/student-template.csv', '/voter-roll-template.csv', '/branding/deped-seal.png', '/branding/agusan-national-high-school.png'])
      assert.equal((await studentContext.request.get(`${origin}${url}`)).status(), 200, url);
    assert.equal((await api(studentContext, '/missing')).status(), 404);
    assert.equal((await studentContext.request.get(`${origin}/server/.env`)).status(), 404);
    assert.deepEqual(pageErrors, []); assert.deepEqual(unexpectedResponses, []);
    assert.equal(qa.db.prepare('PRAGMA integrity_check').get().integrity_check, 'ok');
    assert.deepEqual(qa.db.prepare('PRAGMA foreign_key_check').all(), []);
    await registration.screenshot({ path: path.join(artifacts, 'mobile-vote.png'), fullPage: true });
  });
})().catch((error) => { console.error(error); process.exitCode = 1; }).finally(async () => {
  fs.writeFileSync(path.join(artifacts, 'results.json'), JSON.stringify({ report, pageErrors, unexpectedResponses }, null, 2));
  if (browser) await browser.close();
  if (server) await new Promise((resolve) => server.close(resolve));
  qa.close();
  process.stdout.write(`Browser scenarios: ${report.filter((row) => row.result === 'Pass').length}/${report.length} passed. No live data used.\n`);
});
