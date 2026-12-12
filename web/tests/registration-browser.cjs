const assert = require('node:assert/strict');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const origin = process.env.BROWSER_BASE_URL || 'http://127.0.0.1:5187';
const code = 'A1B2C3D4'.repeat(4);
const pendingKey = 'anhs-registration-challenge';
const json = (route, data, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(data) });
function shellResponse(pathname) {
  if (pathname === '/api/admin/me') return { id: 1, email: 'test@school.example' };
  if (pathname === '/api/admin/stats') return { protocol: 'receipt-v2', students: 1, tokens: 0 };
  if (pathname === '/api/admin/results') return { positions: [], published: false };
  if (pathname === '/api/admin/election/settings') return { title: 'Test' };
  if (pathname === '/api/admin/registration/relayer') return { address: 'test-relayer', sol: 0.01, lowBalance: true, cluster: 'devnet' };
}

(async () => {
  const browser = await chromium.launch(process.env.BROWSER_EXECUTABLE ? { executablePath: process.env.BROWSER_EXECUTABLE } : { channel: 'msedge' });
  try {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const errors = [], googleRequests = [];
    let verifyRequests = 0, resendRequests = 0;
    await context.route('**/api/**', async (route) => {
      const pathname = new URL(route.request().url()).pathname;
      if (route.request().method() === 'POST') assert.equal(route.request().headers()['x-anhs-request'], '1');
      const payload = route.request().postDataJSON();
      if (pathname === '/api/registration/config') return json(route, { open: true, domain: 'school.example', emailAvailable: true, googleClientId: 'unused-old-client.apps.googleusercontent.com' });
      if (pathname === '/api/registration/start') {
        assert.equal(payload.consent, true);
        return json(route, { challengeId: 'test-challenge', expiresIn: 600, resendAfter: 60 });
      }
      if (pathname === '/api/registration/verify') {
        verifyRequests++;
        if (payload.otp !== '123456') return json(route, { error: 'The verification code is invalid or expired.' }, 400);
        return json(route, { token: code, shownOnce: true });
      }
      if (pathname === '/api/registration/resend') {
        resendRequests++; assert.equal(payload.challengeId, 'test-challenge');
        return json(route, { challengeId: 'test-challenge', expiresIn: 600, resendAfter: 60 });
      }
      throw new Error(`Unexpected student API request: ${pathname}`);
    });
    const page = await context.newPage(); page.on('pageerror', (error) => errors.push(error.message));
    page.on('request', (request) => { if (request.url().includes('accounts.google.com')) googleRequests.push(request.url()); });
    await page.goto(`${origin}/register`);
    await page.getByLabel('First name', { exact: true }).waitFor();
    assert.equal(await page.getByRole('button', { name: /Google/i }).count(), 0);
    for (const [label, value] of [['First name', 'Juan'], ['Middle name (leave blank if none)', 'Santos'], ['Last name', 'Cruz'], ['LRN', '123456789012'], ['School email', 'juan@school.example']]) await page.getByLabel(label, { exact: true }).fill(value);
    await page.getByRole('checkbox').check(); await page.getByRole('button', { name: 'Send verification code', exact: true }).click();
    await page.waitForURL(/\/register\/verify$/);
    await page.getByRole('heading', { name: 'Verify your email', exact: true }).waitFor();
    assert.equal(await page.getByLabel('First name', { exact: true }).count(), 0);
    assert.equal(await page.locator('output').count(), 0);
    assert.equal(await page.getByRole('button', { name: 'Resend in 60s' }).isDisabled(), true);
    await page.getByLabel('Verification code', { exact: true }).fill('000000');
    await page.getByRole('button', { name: 'Verify and issue token', exact: true }).click();
    await page.getByRole('alert').filter({ hasText: 'invalid or expired' }).waitFor();
    assert.ok(page.url().endsWith('/register/verify')); assert.equal(await page.locator('output').count(), 0);
    await page.reload(); await page.getByLabel('Verification code', { exact: true }).waitFor();
    assert.ok(page.url().endsWith('/register/verify'));
    assert.equal(await page.getByLabel('Verification code', { exact: true }).inputValue(), '');
    const metadata = await page.evaluate((key) => JSON.parse(sessionStorage.getItem(key)), pendingKey);
    assert.equal(metadata.id, 'test-challenge'); assert.equal(metadata.emailLabel, 'j***@school.example');
    assert.ok(!Object.hasOwn(metadata, 'otp')); assert.ok(!Object.hasOwn(metadata, 'token'));
    // Simulate returning to an expired code: only the server can validate/resend it.
    await page.evaluate((key) => { const value = JSON.parse(sessionStorage.getItem(key)); value.expiresAt = Date.now() - 1; value.resendAt = Date.now() - 1; sessionStorage.setItem(key, JSON.stringify(value)); }, pendingKey);
    await page.reload(); await page.getByRole('alert').filter({ hasText: 'This code has expired' }).waitFor();
    assert.equal(await page.getByRole('button', { name: 'Verify and issue token', exact: true }).isDisabled(), true);
    await page.getByRole('button', { name: 'Resend code', exact: true }).click();
    await page.getByRole('status').filter({ hasText: 'A new verification code has been sent' }).waitFor();
    await page.getByLabel('Verification code', { exact: true }).fill('123456');
    await page.getByRole('button', { name: 'Verify and issue token', exact: true }).click();
    await page.waitForURL(/\/register\/token$/);
    await page.getByRole('heading', { name: 'Your private voting token' }).waitFor();
    assert.equal(await page.locator('output').textContent(), code); assert.equal(verifyRequests, 2); assert.equal(resendRequests, 1);
    assert.equal(await page.evaluate(() => JSON.stringify({ ...localStorage, ...sessionStorage, state: history.state }).includes('A1B2C3D4')), false);
    assert.equal(await page.evaluate((key) => sessionStorage.getItem(key), pendingKey), null);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await page.goBack(); await page.getByRole('heading', { name: 'Student registration', exact: true }).waitFor();
    await page.goForward(); await page.waitForURL(/\/register$/); assert.equal(await page.locator('output').count(), 0);
    await page.reload(); assert.equal(await page.locator('output').count(), 0);
    assert.deepEqual(googleRequests, []); assert.deepEqual(errors, []); await context.close();
    process.stdout.write('OTP browser flow passed: three pages, wrong/expired code, resend, refresh, private token and back navigation.\n');

    const unavailable = await browser.newContext();
    await unavailable.route('**/api/**', (route) => json(route, { open: true, emailAvailable: false, googleClientId: 'unused-old-client.apps.googleusercontent.com' }));
    const unavailablePage = await unavailable.newPage(); await unavailablePage.goto(`${origin}/register/token`);
    await unavailablePage.waitForURL(/\/register$/); await unavailablePage.getByRole('button', { name: 'Send verification code', exact: true }).waitFor();
    assert.equal(await unavailablePage.getByRole('button', { name: 'Send verification code', exact: true }).isDisabled(), true);
    assert.equal(await unavailablePage.getByRole('button', { name: /Google/i }).count(), 0);
    await unavailablePage.goto(`${origin}/register/verify`); await unavailablePage.waitForURL(/\/register$/);
    assert.equal(await unavailablePage.locator('output').count(), 0); await unavailable.close();
    process.stdout.write('Page guards and missing-email delivery checks passed without Google sign-in.\n');

    const adminContext = await browser.newContext();
    await adminContext.addInitScript(() => localStorage.setItem('adminToken', 'mock-admin'));
    let open = false, approved = false;
    await adminContext.route('**/api/**', async (route) => {
      const pathname = new URL(route.request().url()).pathname;
      const shell = shellResponse(pathname); if (shell) return json(route, shell);
      if (pathname === '/api/admin/registration/settings') { open = route.request().postDataJSON().open; return json(route, { open }); }
      if (pathname === '/api/admin/registration/students/1/approve') { approved = true; return json(route, { ok: true, token: code }); }
      if (pathname === '/api/admin/registration') return json(route, { protocol: 'receipt-v2', open, counts: { NOT_REGISTERED: approved ? 0 : 1, VERIFIED: approved ? 1 : 0 }, audit: [],
        readiness: { ready: true, emailAvailable: true, blockers: [] },
        students: [{ id: 1, lrn: '123456789012', first_name: 'Juan', last_name: 'Cruz', school_email: 'juan@school.example', registration_status: approved ? 'VERIFIED' : 'NOT_REGISTERED', token_state: approved ? 'ACTIVE' : null }] });
      throw new Error(`Unexpected admin API: ${pathname}`);
    });
    const adminPage = await adminContext.newPage(); await adminPage.goto(`${origin}/admin/registration`);
    await adminPage.getByRole('button', { name: 'Open registration', exact: true }).click();
    await adminPage.getByRole('button', { name: 'Close registration', exact: true }).waitFor(); assert.equal(open, true);
    await adminPage.getByRole('button', { name: 'approve', exact: true }).click();
    await adminPage.getByText(`Admin fallback token: ${code}. Deliver it privately; it is also available in the admin token export.`, { exact: true }).waitFor();
    await adminPage.getByLabel('Filter registration status', { exact: true }).selectOption('VERIFIED');
    await adminPage.getByText('Low balance', { exact: false }).waitFor(); assert.equal(approved, true);
    await adminContext.close(); process.stdout.write('Admin registration toggle, approval, filter and balance warning passed.\n');

    const setupContext = await browser.newContext();
    await setupContext.addInitScript(() => localStorage.setItem('adminToken', 'mock-admin'));
    let setupOpen = false, emailReady = false, savedDomain = 'edu.ph', openRequests = 0;
    const readiness = () => ({ ready: emailReady, securityConfigured: true, emailAvailable: emailReady,
      blockers: emailReady ? [] : [{ code: 'SMTP_DELIVERY', message: 'Configure an SMTP sender so students can receive their email verification codes.' }] });
    await setupContext.route('**/api/**', async (route) => {
      const pathname = new URL(route.request().url()).pathname;
      const shell = shellResponse(pathname); if (shell) return json(route, shell);
      if (pathname === '/api/admin/registration/verification') { const body = route.request().postDataJSON(); assert.ok(!Object.hasOwn(body, 'googleClientId')); savedDomain = body.domain; return json(route, { readiness: readiness() }); }
      if (pathname === '/api/admin/registration/settings') { openRequests++; setupOpen = route.request().postDataJSON().open; return json(route, { open: setupOpen }); }
      if (pathname === '/api/admin/registration') return json(route, { protocol: 'receipt-v2', open: setupOpen, domain: savedDomain, readiness: readiness(), verification: { domain: savedDomain }, counts: {}, students: [], audit: [] });
      throw new Error(`Unexpected setup API: ${pathname}`);
    });
    const setupPage = await setupContext.newPage(); await setupPage.goto(`${origin}/admin/registration`);
    await setupPage.getByRole('button', { name: 'Open registration', exact: true }).click();
    await setupPage.getByText('Email verification is unavailable. Contact the server administrator.', { exact: true }).waitFor();
    await setupPage.getByRole('status').filter({ hasText: 'Email verification: Unavailable' }).waitFor();
    assert.equal(await setupPage.getByText('Set up email OTP delivery', { exact: true }).count(), 0);
    assert.equal(await setupPage.getByText(/SMTP_HOST|SMTP_PASSWORD|Voting protocol:/).count(), 0);
    assert.equal(openRequests, 0); assert.equal(await setupPage.locator('input[name="google-client-id"]').count(), 0);
    await setupPage.locator('input[name="school-domain"]').fill('school.edu.ph');
    await setupPage.getByRole('button', { name: 'Save school domain', exact: true }).click();
    await setupPage.getByText(/School domain saved\./).waitFor(); assert.equal(savedDomain, 'school.edu.ph'); assert.equal(openRequests, 0);
    emailReady = true; await setupPage.reload();
    await setupPage.getByRole('status').filter({ hasText: 'Email verification: Available' }).waitFor();
    await setupPage.getByRole('button', { name: 'Open registration', exact: true }).click();
    await setupPage.getByRole('button', { name: 'Close registration', exact: true }).waitFor(); assert.equal(openRequests, 1);
    await setupContext.close(); process.stdout.write('Email-only admin setup passed: no OAuth client, no opening without SMTP.\n');

    const anyContext = await browser.newContext({ viewport: { width: 390, height: 844 } });
    await anyContext.route('**/api/**', (route) => {
      const pathname = new URL(route.request().url()).pathname;
      if (pathname === '/api/registration/config') return json(route, { open: true, domain: '', anyEmailDomain: true, emailAvailable: true });
      if (pathname === '/api/registration/start') {
        assert.equal(route.request().postDataJSON().email, 'juan@gmail.com');
        return json(route, { challengeId: 'gmail-challenge', expiresIn: 600, resendAfter: 60 });
      }
      if (pathname === '/api/registration/verify') {
        assert.equal(route.request().postDataJSON().otp, '123456');
        return json(route, { token: code });
      }
      throw new Error(`Unexpected any-provider request: ${pathname}`);
    });
    const gmailPage = await anyContext.newPage();
    await gmailPage.goto(`${origin}/register`);
    await gmailPage.getByLabel('Email address', { exact: true }).waitFor();
    assert.equal(await gmailPage.getByLabel('Email address', { exact: true }).getAttribute('placeholder'), 'you@gmail.com');
    await gmailPage.getByText('Gmail and other providers are welcome. Use the email listed in your voter roll.', { exact: true }).waitFor();
    for (const [label, value] of [['First name', 'Juan'], ['Last name', 'Cruz'], ['LRN', '123456789012'], ['Email address', 'juan@gmail.com']]) await gmailPage.getByLabel(label, { exact: true }).fill(value);
    await gmailPage.getByRole('checkbox').check();
    await gmailPage.getByRole('button', { name: 'Send verification code', exact: true }).click();
    await gmailPage.getByLabel('Verification code', { exact: true }).fill('123456');
    await gmailPage.getByRole('button', { name: 'Verify and issue token', exact: true }).click();
    await gmailPage.getByLabel('Your voting token', { exact: true }).waitFor();
    assert.ok(await gmailPage.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await anyContext.close();
    process.stdout.write('Gmail registration passed: personal-email form, OTP request, verification and token display on mobile.\n');

    const policyContext = await browser.newContext();
    await policyContext.addInitScript(() => localStorage.setItem('adminToken', 'mock-admin'));
    let policy = 'school.example';
    await policyContext.route('**/api/**', route => {
      const pathname = new URL(route.request().url()).pathname;
      const shell = shellResponse(pathname); if (shell) return json(route, shell);
      if (pathname === '/api/admin/registration/verification') { policy = route.request().postDataJSON().domain; return json(route, { readiness: { ready: true } }); }
      if (pathname === '/api/admin/registration') return json(route, { protocol: 'receipt-v2', open: false, domain: policy, verification: { domain: policy }, readiness: { ready: true, emailAvailable: true }, counts: {}, students: [], audit: [] });
      throw new Error(`Unexpected policy request: ${pathname}`);
    });
    const policyPage = await policyContext.newPage();
    await policyPage.goto(`${origin}/admin/registration`);
    await policyPage.getByLabel('Allowed email providers', { exact: true }).selectOption('any');
    assert.equal(await policyPage.locator('input[name="school-domain"]').count(), 0);
    await policyPage.getByRole('button', { name: 'Save email settings', exact: true }).click();
    await policyPage.getByText(/Gmail and other valid email addresses are allowed\./).waitFor();
    assert.equal(policy, '*');
    await policyPage.reload();
    await policyPage.getByLabel('Allowed email providers', { exact: true }).waitFor();
    assert.equal(await policyPage.getByLabel('Allowed email providers', { exact: true }).inputValue(), 'any');
    await policyContext.close();
    process.stdout.write('Admin email-provider selection saves and restores the any-provider policy.\n');
  } finally { await browser.close(); }
})().catch((error) => { console.error(error); process.exitCode = 1; });
