// Real local UI/API/SQLite. External mail and chain reads use the isolated QA adapters.
const assert = require('node:assert/strict');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
process.env.NODE_ENV = 'production';
const qa = require('../../server/tests/helpers/qa-app.cjs');
let server, browser;
(async () => {
  qa.fixture(); qa.settings.set('registration_open', '0');
  qa.db.transaction(() => {
    const insert = qa.db.prepare("INSERT INTO students(lrn,first_name,last_name,grade,section) VALUES (?,?,'Audit','Grade 7','A')");
    for (let i = 1; i <= 60; i++) insert.run(String(i).padStart(12, '0'), `Student${String(i).padStart(3, '0')}`);
  })();
  server = qa.app.listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  const origin = `http://127.0.0.1:${server.address().port}`;
  browser = await chromium.launch(process.env.BROWSER_EXECUTABLE ? { executablePath: process.env.BROWSER_EXECUTABLE } : { channel: 'msedge' });
  const page = await browser.newPage({ viewport: { width: 1365, height: 900 } });
  page.setDefaultTimeout(15000);
  const errors = [], failures = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('response', response => { if (response.status() >= 500) failures.push(new URL(response.url()).pathname); });
  await page.goto(`${origin}/admin/login`);
  await page.getByLabel('Email address').fill(qa.credentials.email);
  await page.getByLabel('Password', { exact: true }).fill(qa.credentials.password);
  await page.getByRole('button', { name: 'Log in', exact: true }).click();
  await page.getByRole('heading', { name: 'Dashboard', exact: true }).waitFor();
  await page.goto(`${origin}/admin/students`);
  await page.getByRole('cell', { name: '000000000001', exact: true }).waitFor();
  await page.getByRole('button', { name: 'Next page', exact: true }).click();
  await page.getByRole('cell', { name: '000000000051', exact: true }).waitFor();
  assert.equal(await page.locator('tbody tr').count(), 10);
  await page.getByLabel('Student search').fill('Student001');
  await page.getByRole('cell', { name: '000000000001', exact: true }).waitFor();
  assert.equal(await page.getByRole('button', { name: 'Previous page', exact: true }).isDisabled(), true);
  console.log('PASS Student pagination reaches the second page and search resets to page one.');

  await page.goto(`${origin}/admin/registration`);
  await page.getByLabel('School email CSV', { exact: true }).setInputFiles({ name: 'school-emails.csv', mimeType: 'text/csv',
    buffer: Buffer.from('LRN,SchoolEmail\n000000000001,student001@school.example') });
  await page.getByRole('button', { name: 'Preview school emails', exact: true }).click();
  await page.getByText('1 blank email(s) will be completed; 0 already match. No data has been saved.', { exact: true }).waitFor();
  assert.equal(qa.db.prepare("SELECT school_email FROM students WHERE lrn='000000000001'").get().school_email, '');
  await page.getByRole('button', { name: 'Import missing school emails', exact: true }).click();
  await page.getByText('1 missing school email(s) completed. 0 unchanged.', { exact: true }).waitFor();
  assert.equal(qa.db.prepare("SELECT school_email FROM students WHERE lrn='000000000001'").get().school_email, 'student001@school.example');
  await page.getByRole('button', { name: 'Next page', exact: true }).click();
  await page.locator('tbody tr').filter({ hasText: '000000000051' }).waitFor();
  console.log('PASS School email preview/import persists only the blank email; registration pagination works.');

  const receipt = 'ABCDEF123456789012';
  qa.db.prepare("INSERT INTO receipts(receipt_code,token_hash,kind) VALUES (?,'test-browser-hash','receipt-v2')").run(receipt);
  await page.goto(`${origin}/verify`);
  await page.getByLabel('Receipt code', { exact: true }).fill(receipt);
  assert.equal(await page.getByLabel('Receipt code', { exact: true }).inputValue(), receipt);
  await page.getByRole('button', { name: 'Verify', exact: true }).click();
  await page.getByRole('heading', { name: 'Valid receipt code', exact: true }).waitFor();
  console.log('PASS The public page accepts and verifies an existing 18-character receipt.');

  // The blockchain panel alone is supplied a missing-relay fixture; no mutation is sent.
  await page.route('**/api/admin/blockchain', route => route.fulfill({ json: { protocol: 'receipt-v2', published: true, chainStatus: 0,
    positions: 1, tokens: 0, totalTokens: 0, tokensRegistered: 0, wallet: 'test-wallet', programId: 'test-program', electionAddress: 'test-election',
    balance: 1, estimate: { publish: 0.01, allVoters: 0.1, perVoter: 0.001 }, job: { running: false },
    receiptReadiness: { ready: false, blockers: [{ code: 'RELAY_MISSING', message: 'The receipt relay has not been initialized.' }] } } }));
  await page.goto(`${origin}/admin/blockchain`);
  await page.getByRole('button', { name: 'Open voting', exact: true }).waitFor();
  assert.equal(await page.getByRole('button', { name: 'Open voting', exact: true }).isDisabled(), true);
  assert.equal(await page.getByLabel('Election title', { exact: true }).isDisabled(), true);
  await page.getByRole('alert').filter({ hasText: 'Receipt voting setup is incomplete.' }).waitFor();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${origin}/admin/registration`);
  await page.getByRole('heading', { name: 'Complete missing school emails', exact: true }).waitFor();
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
  assert.deepEqual(errors, []); assert.deepEqual(failures, []);
  console.log('PASS Missing relay blocks opening voting, published fields stay locked and the mobile email import fits.');
})().catch(error => { console.error(error); process.exitCode = 1; }).finally(async () => {
  if (browser) await browser.close();
  if (server) await new Promise(resolve => server.close(resolve));
  qa.close();
});
