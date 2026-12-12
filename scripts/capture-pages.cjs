// Capture the actual React app with synthetic browser fixtures. No live API,
// election database, email delivery, wallet, or blockchain transaction is used.
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const assert = require('node:assert/strict');

const root = path.resolve(__dirname, '..');
const dist = path.join(root, 'web/dist');
const output = path.resolve(root, process.env.SCREENSHOT_DIR || 'screenshots/2026-12-05');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || require.resolve('playwright', { paths: [root, path.join(root, '.browser-tools')] }));
const title = 'SSLG General Election 2026';
const token = 'A1B2C3D4'.repeat(4);
const receiptCode = 'A1B2C3D4E5F6071829';
const address = '11111111111111111111111111111111';
const explorer = `https://explorer.solana.com/address/${address}?cluster=devnet`;
const students = [
  ['Ana', 'Garcia', 'Grade 10', 'Rizal', 'Female', 'VERIFIED'],
  ['Juan', 'Santos', 'Grade 10', 'Bonifacio', 'Male', 'VOTED'],
  ['Maria', 'Reyes', 'Grade 9', 'Mabini', 'Female', 'PENDING_VERIFICATION'],
  ['Carlo', 'Dela Cruz', 'Grade 9', 'Mabini', 'Male', 'NOT_REGISTERED'],
  ['Sofia', 'Mendoza', 'Grade 8', 'Jacinto', 'Female', 'VERIFIED'],
  ['Miguel', 'Torres', 'Grade 8', 'Jacinto', 'Male', 'NOT_REGISTERED'],
].map(([first_name, last_name, grade, section, sex, registration_status], i) => ({
  id: i + 1, lrn: `12345678900${i + 1}`, first_name, last_name, middle_name: '', given_name: '',
  grade, section, sex, active: 1, has_voted: Number(registration_status === 'VOTED'),
  school_email: `${first_name.toLowerCase()}@school.example`, registration_status,
  token_state: registration_status === 'VOTED' ? 'USED' : registration_status === 'VERIFIED' ? 'ACTIVE' : null,
}));
const positions = [
  { id: 1, name: 'President', candidates: [
    { id: 11, full_name: 'Ana Garcia', partylist: 'SULONG', grade: 'Grade 10', section: 'Rizal' },
    { id: 12, full_name: 'Juan Santos', partylist: 'SIKLAB', grade: 'Grade 10', section: 'Bonifacio' },
  ] },
  { id: 2, name: 'Vice President', candidates: [
    { id: 21, full_name: 'Maria Reyes', partylist: 'SULONG', grade: 'Grade 9', section: 'Mabini' },
    { id: 22, full_name: 'Carlo Dela Cruz', partylist: 'SIKLAB', grade: 'Grade 9', section: 'Mabini' },
  ] },
  { id: 3, name: 'Secretary', candidates: [
    { id: 31, full_name: 'Sofia Mendoza', partylist: 'SULONG', grade: 'Grade 8', section: 'Jacinto' },
    { id: 32, full_name: 'Miguel Torres', partylist: 'SIKLAB', grade: 'Grade 8', section: 'Jacinto' },
  ] },
];
const tallies = positions.map((p, index) => ({ index, name: p.name,
  candidates: p.candidates.map((c, i) => ({ name: c.full_name, votes: [142, 106][i] - index * 9 })) }));
const sections = [...new Map(students.map(s => [`${s.grade}/${s.section}`, { grade: s.grade, section: s.section }])).values()];
const metadata = { title, schoolYear: 'SY 2026–2027', periodStart: '2026-12-05T08:00', periodEnd: '2026-12-05T17:00',
  announcement: 'Make your voice count. Review the candidates, register with your school email, and cast your vote during the official election period.' };
const stats = { protocol: 'receipt-v2', students: 420, activeStudents: 400, voted: 248, turnout: 62, positions: 3, candidates: 6, tokens: 360, usedTokens: 248, status: 'open', published: true };
const payment = { cluster: 'devnet', amount_lamports: 1000, fee_lamports: 5000, balance_before: 1000000000, balance_after: 999994000, slot: 300000001 };
const receipt = { receiptCode, kind: 'wallet-sol', signatures: ['DemoTransactionSignatureForScreenshotsOnly'], explorers: [explorer], payment };
const records = [{ receipt_code: receiptCode, created_at: '2026-12-05 02:18:00', kind: 'wallet-sol', transactions: [{ signature: receipt.signatures[0], explorer }] }];
const results = { title, published: true, status: 1, tokensRegistered: 360, electionAddress: address, positions: tallies, archivedElections: [], explorerLinks: { election: explorer, program: explorer } };
const readiness = { ready: true, securityConfigured: true, emailAvailable: true, blockers: [] };
const report = [], errors = [], missing = [];
const paged = (items, key) => ({ [key]: items, total: items.length, page: 1, pageSize: 50, totalPages: 1 });
const json = (route, body, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });

async function fixtures(context, state) {
  await context.route('**/api/**', async route => {
    const req = route.request(), url = new URL(req.url()), endpoint = url.pathname.slice(4);
    const body = () => req.postDataJSON();
    const published = state.published ?? true;
    if (endpoint === '/admin/me') return json(route, { id: 1, email: 'comelec@school.example' });
    if (endpoint === '/admin/login') return json(route, { token: 'screenshot-admin-session' });
    if (endpoint === '/admin/logout' || endpoint === '/vote/logout') return json(route, { ok: true });
    if (endpoint === '/admin/stats') return json(route, { ...stats, published, status: published ? 'open' : 'pending' });
    if (endpoint === '/admin/results') return json(route, { ...results, published });
    if (endpoint === '/admin/election/settings') return json(route, { ...metadata, published });
    if (endpoint === '/admin/election') return json(route, { published, positions });
    if (endpoint === '/admin/students') return json(route, { ...paged(students, 'students'), sections });
    if (endpoint === '/admin/candidate-students') return json(route, { students, requiredGrade: null });
    if (endpoint === '/admin/tokens') {
      let tokens = students.map((s, i) => ({ ...s, student_id: s.id, code: `DEMO000${i + 1}`, student_active: 1, used: s.has_voted }));
      if (url.searchParams.get('status') === 'unused') tokens = tokens.filter(t => !t.used);
      return json(route, { ...paged(tokens, 'tokens'), unused: 5, sections });
    }
    if (endpoint === '/admin/blockchain') return json(route, { protocol: 'receipt-v2', published, chainStatus: published ? 1 : 0, cluster: 'devnet',
      tokensRegistered: 360, totalTokens: 360, wallet: address, programId: address, electionAddress: address, balance: 2.5, balanceLamports: 2500000000,
      positions: 3, tokens: 360, programExecutable: true, receiptReadiness: readiness, feePayer: { address, balance: 0.5 },
      estimate: { publish: 0.05, allVoters: 0.04, perVoter: 0.0001 }, job: { running: false, error: '', step: '', done: 0, total: 0 },
      explorerLinks: { wallet: explorer, program: explorer, election: explorer } });
    if (endpoint === '/admin/ledger') return json(route, { electionId: 101, status: 'open', address, explorer, tokensRegistered: 360, legacyReceipts: 0, receipts: records,
      positions: tallies.map(p => ({ index: p.index, name: p.name, totalVotes: p.candidates.reduce((n, c) => n + c.votes, 0) })) });
    if (endpoint === '/admin/ledger/verify') return json(route, { note: 'These are consistency checks only.', checks: [
      { id: 'receipts', status: 'PASS', explanation: 'All recorded receipts have transaction evidence.' },
      { id: 'tokens', status: 'PASS', explanation: 'Issued and used token counts are consistent.' },
    ] });
    if (endpoint === '/admin/registration') return json(route, { protocol: 'receipt-v2', published, open: state.registrationOpen ?? true, domain: 'school.example',
      verification: { domain: 'school.example' }, readiness, missingEmails: 0,
      counts: { NOT_REGISTERED: 60, PENDING_VERIFICATION: 40, VERIFIED: 72, VOTED: 248 }, ...paged(students, 'students'),
      audit: [{ id: 1, created_at: '2026-12-05 02:18:00', actor: 'student', action: 'EMAIL_VERIFIED', subject_id: 1 },
        { id: 2, created_at: '2026-12-05 01:00:00', actor: 'admin', action: 'REGISTRATION_OPENED', subject_id: null }] });
    if (endpoint === '/admin/registration/relayer') return json(route, { address, sol: 0.5, lowBalance: false, cluster: 'devnet' });
    if (endpoint === '/public/status') return json(route, { ...stats, ...metadata, published: true, status: 'open', tokensRegistered: 360, votesCast: 248, turnoutPercent: 62 });
    if (endpoint === '/public/results') return json(route, { ...results, resultsVisible: true, programId: address });
    if (endpoint === '/public/network') return json(route, { cluster: 'devnet', commitment: 'confirmed', programId: address,
      payment: { configured: true, treasury: address, amountLamports: 1000 } });
    if (endpoint.startsWith('/public/receipt/')) return json(route, state.receiptMissing ? { valid: false } : { ...receipt, valid: true, createdAt: '2026-12-05 02:18:00', signature: receipt.signatures[0] });
    if (endpoint === '/registration/config') return json(route, { open: state.registrationOpen ?? true, domain: 'school.example', emailAvailable: state.emailAvailable ?? true,
      consentVersion: '2026-11-17-wallet-v2', privacyContact: 'the school administration or designated Data Protection Officer' });
    if (endpoint === '/registration/start') {
      assert.equal(body().consent, true);
      return json(route, { challengeId: 'screenshot-challenge', expiresIn: 600, resendAfter: 60 });
    }
    if (endpoint === '/registration/verify') return body().otp === '123456' ? json(route, { token }) : json(route, { error: 'The verification code is invalid or expired.' }, 400);
    if (endpoint === '/registration/resend') return json(route, { challengeId: 'screenshot-challenge', expiresIn: 600, resendAfter: 60 });
    if (endpoint === '/vote/login') return json(route, { token: 'screenshot-voter-session' });
    if (endpoint === '/vote/me') return json(route, { title, student: { fullName: 'Ana Garcia', grade: 'Grade 10', section: 'Rizal' } });
    if (endpoint === '/vote/ballot') return json(route, { title, positions });
    if (endpoint === '/vote/receipt') return json(route, receipt);
    missing.push(`${req.method()} ${endpoint}`);
    return json(route, { error: `Screenshot fixture missing: ${endpoint}` }, 501);
  });
}

function staticServer() {
  const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.svg': 'image/svg+xml', '.csv': 'text/csv' };
  return http.createServer((req, res) => {
    const pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
    if (pathname.startsWith('/api/')) { res.writeHead(503); res.end('Screenshot fixture required'); return; }
    const candidate = path.resolve(dist, `.${pathname}`);
    if (!candidate.startsWith(`${dist}${path.sep}`) && candidate !== dist) { res.writeHead(403); res.end(); return; }
    const file = fs.existsSync(candidate) && fs.statSync(candidate).isFile() ? candidate : path.join(dist, 'index.html');
    res.writeHead(200, { 'Content-Type': types[path.extname(file)] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  });
}

function writeGallery() {
  const escape = text => String(text).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const cards = report.map(item => `<a class="shot" href="${item.file}" data-device="${item.device}" data-group="${item.group}"><div class="preview"><img src="${item.file}" loading="lazy" alt="${escape(item.name)}"></div><div class="caption"><b>${escape(item.name)}</b><span>${item.group} · ${item.device} · ${item.width} × ${item.height}</span><code>${escape(item.route)}</code></div></a>`).join('\n');
  fs.writeFileSync(path.join(output, 'index.html'), `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>ANHS Vote · Page Screenshots</title><style>
  *{box-sizing:border-box}body{margin:0;background:#f5f7fc;color:#132343;font:14px system-ui,sans-serif}main{max-width:1440px;margin:auto;padding:38px 28px}h1{font-size:32px;letter-spacing:-1px;margin:0 0 10px}p{color:#647897;line-height:1.8;max-width:900px}.filters{display:flex;gap:10px;flex-wrap:wrap;margin:24px 0}select{font:inherit;border:1px solid #d9e2f3;padding:10px 14px;border-radius:8px;background:white;color:#23416a}.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(290px,1fr));gap:20px}.shot{text-decoration:none;color:inherit;border:1px solid #e0e7f3;border-radius:12px;background:white;overflow:hidden}.shot:hover{border-color:#2864f4;box-shadow:0 5px 20px #2864f414}.preview{height:240px;background:#edf2fc;padding:10px;overflow:hidden;display:flex;justify-content:center}.preview img{max-width:100%;height:auto;align-self:flex-start;box-shadow:0 1px 7px #18345a16}.caption{padding:16px;display:grid;gap:8px}.caption span{font-size:11px;color:#6b7e9c;text-transform:capitalize}.caption code{font-size:11px;color:#2864f4;overflow-wrap:anywhere}[hidden]{display:none!important}.note{font-size:12px}footer{padding-top:28px;color:#7487a4;font-size:12px}
  </style><main><h1>ANHS Vote · Page Screenshots</h1><p>All admin, student voting, registration, and public pages. Full-page browser captures at desktop (1440 × 1000) and mobile (390 × 844) viewport sizes. Click a preview to open the original PNG.</p><p class="note">Captured December 5, 2026 using synthetic sample data and intercepted API responses. Student identities, tokens, receipts, and blockchain values are demonstration fixtures. No real vote, payment, email, or database change was made. Table columns on small screens can be scrolled horizontally.</p><div class="filters"><label>Device <select id="device"><option value="all">All devices</option><option>desktop</option><option>mobile</option></select></label><label>Pages <select id="group"><option value="all">All pages</option><option>admin</option><option>registration</option><option>voting</option><option>public</option></select></label><span id="count"></span></div><div class="grid">${cards}</div><footer>Run npm run screenshots to rebuild and recapture. Routes /admin/dashboard, /login, and /admin/system are aliases. Logout redirects to a captured login screen. manifest.json records the complete capture inventory and layout checks.</footer></main><script>function filter(){let n=0;document.querySelectorAll('.shot').forEach(s=>{s.hidden=!(device.value==='all'||s.dataset.device===device.value)||!(group.value==='all'||s.dataset.group===group.value);if(!s.hidden)n++});document.querySelector('#count').textContent=n+' screenshots'}const device=document.querySelector('#device'),group=document.querySelector('#group');device.onchange=group.onchange=filter;filter()</script></html>`);
  fs.writeFileSync(path.join(output, 'manifest.json'), JSON.stringify({ capturedDate: '2026-12-05', timezone: 'Asia/Manila', source: 'Actual built React application with synthetic, intercepted API responses', screenshots: report, pageErrors: errors, unhandledApiRequests: missing }, null, 2));
}

(async () => {
  if (!fs.existsSync(path.join(dist, 'index.html'))) throw new Error('Build the application first: npm --prefix web run build');
  fs.mkdirSync(output, { recursive: true });
  const server = staticServer();
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const origin = `http://127.0.0.1:${server.address().port}`;
  let browser;
  try {
    browser = await chromium.launch(process.env.BROWSER_EXECUTABLE ? { executablePath: process.env.BROWSER_EXECUTABLE } : { channel: process.env.BROWSER_CHANNEL || 'chrome' });
    for (const [device, viewport] of [['desktop', { width: 1440, height: 1000 }], ['mobile', { width: 390, height: 844 }]]) {
      const state = {};
      const context = await browser.newContext({ viewport, locale: 'en-PH', timezoneId: 'Asia/Manila', reducedMotion: 'reduce', serviceWorkers: 'block' });
      await fixtures(context, state);
      const page = await context.newPage();
      page.setDefaultTimeout(12000);
      page.on('pageerror', error => errors.push(error.message));
      async function open(route, ready) {
        await page.goto(origin + route);
        await ready();
        await page.evaluate(() => document.fonts.ready);
      }
      async function capture(group, name) {
        const directory = path.join(output, device, group);
        fs.mkdirSync(directory, { recursive: true });
        await page.evaluate(async () => {
          await Promise.all([...document.images].map(img => img.decode().catch(() => {})));
          if (!document.querySelector('dialog[open]')) document.activeElement?.blur();
          window.scrollTo(0, 0);
        });
        await page.waitForFunction(() => !document.querySelector('.admin-sync-pill .is-spinning'));
        const size = await page.evaluate(() => ({ width: innerWidth, height: document.documentElement.scrollHeight, scrollWidth: document.documentElement.scrollWidth }));
        assert.ok(size.scrollWidth <= size.width + 1, `${device}: page overflows at ${page.url()} (${size.scrollWidth}px > ${size.width}px)`);
        if (device === 'mobile' && await page.locator('.admin-topbar').count()) {
          const left = await page.locator('.admin-topbar-left').boundingBox();
          const right = await page.locator('.admin-topbar-right').boundingBox();
          assert.ok(left.x + left.width <= right.x, `Admin header controls overlap: ${page.url()}`);
        }
        const filename = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/-$/, '') + '.png';
        const file = `${device}/${group}/${filename}`;
        await page.screenshot({ path: path.join(output, file), fullPage: true, animations: 'disabled' });
        report.push({ name, group, device, route: page.url().replace(origin, ''), file, ...size, horizontalOverflow: false });
        console.log(`Captured ${device}/${group}/${filename}`);
      }
      const heading = name => () => page.getByRole('heading', { name, exact: true }).first().waitFor();

      // Registration first, including the guarded pages reached by real UI actions.
      await open('/register', () => page.getByLabel('First name', { exact: true }).waitFor());
      await capture('registration', '01 Student registration');
      if (device === 'desktop') {
        for (const width of [320, 390, 768, 1024, 1440]) {
          await page.setViewportSize({ width, height: 1000 });
          assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `Registration overflows at ${width}px`);
          const bounds = await page.locator('#registration-first_name').boundingBox();
          assert.ok(bounds.width >= 100, `Registration input too narrow at ${width}px`);
        }
        await page.setViewportSize(viewport);
      }
      await page.getByLabel('Registration type', { exact: true }).selectOption('recover');
      await capture('registration', '02 Recover lost token');
      await page.getByLabel('Registration type', { exact: true }).selectOption('register');
      for (const [label, value] of [['First name', 'Ana'], ['Middle name (leave blank if none)', ''], ['Last name', 'Garcia'], ['LRN', students[0].lrn], ['School email', students[0].school_email]]) await page.getByLabel(label, { exact: true }).fill(value);
      await page.getByRole('checkbox').check();
      await page.getByRole('button', { name: 'Send verification code', exact: true }).click();
      await page.waitForURL('**/register/verify');
      await page.getByLabel('Verification code', { exact: true }).waitFor();
      await capture('registration', '03 Email verification');
      await page.getByLabel('Verification code', { exact: true }).fill('000000');
      await page.getByRole('button', { name: 'Verify and issue token', exact: true }).click();
      await page.getByRole('alert').filter({ hasText: 'invalid or expired' }).waitFor();
      await capture('registration', '04 Invalid verification code');
      await page.evaluate(() => { const key = 'anhs-registration-challenge', challenge = JSON.parse(sessionStorage.getItem(key)); challenge.expiresAt = Date.now() - 1; challenge.resendAt = Date.now() - 1; sessionStorage.setItem(key, JSON.stringify(challenge)); });
      await page.reload();
      await page.getByRole('alert').filter({ hasText: 'This code has expired' }).waitFor();
      await capture('registration', '05 Expired verification code');
      await page.getByRole('button', { name: 'Resend code', exact: true }).click();
      await page.getByText('A new verification code has been sent to your email.', { exact: true }).waitFor();
      await page.getByLabel('Verification code', { exact: true }).fill('123456');
      await page.getByRole('button', { name: 'Verify and issue token', exact: true }).click();
      await page.waitForURL('**/register/token');
      await page.getByLabel('Your voting token', { exact: true }).waitFor();
      await capture('registration', '06 Private voting token');
      assert.equal(await page.evaluate(value => JSON.stringify({ ...localStorage, ...sessionStorage, state: history.state }).includes(value), token), false);
      state.registrationOpen = false;
      await open('/register', heading('Registration is currently closed'));
      await capture('registration', '07 Registration closed');
      state.registrationOpen = true; state.emailAvailable = false;
      await open('/register', () => page.getByText('Email verification is unavailable. Contact COMELEC.', { exact: true }).waitFor());
      await capture('registration', '08 Email verification unavailable');
      state.emailAvailable = true;

      await open('/admin/login', heading('Welcome back, Admin'));
      await capture('admin', '01 Admin login');
      await page.getByLabel('Email address', { exact: true }).fill('comelec@school.example');
      await page.getByLabel('Password', { exact: true }).fill('screenshot-demo-password');
      await page.getByRole('button', { name: 'Log in', exact: true }).click();
      await page.getByRole('heading', { name: 'Dashboard', exact: true }).waitFor();
      await page.getByText('Results from the blockchain', { exact: true }).waitFor();
      await capture('admin', '02 Dashboard');
      await open('/admin/students', () => page.getByRole('cell', { name: students[0].lrn, exact: true }).waitFor());
      await capture('admin', '03 Students');
      await page.getByRole('button', { name: 'Add student', exact: true }).click();
      await page.getByRole('dialog', { name: 'Add student', exact: true }).waitFor();
      await capture('admin', '04 Add student dialog');
      await page.getByRole('button', { name: 'Close', exact: true }).click();
      await page.getByRole('button', { name: 'CSV upload', exact: true }).click();
      await page.getByRole('dialog', { name: 'CSV upload', exact: true }).waitFor();
      await capture('admin', '05 Student CSV upload dialog');
      await page.getByRole('button', { name: 'Close', exact: true }).click();
      state.published = false;
      await open('/admin/candidates', () => page.getByText('Ana Garcia', { exact: true }).waitFor());
      await capture('admin', '06 Candidates and positions');
      await page.getByRole('button', { name: 'Add position', exact: true }).click();
      await page.getByRole('dialog', { name: 'Add position', exact: true }).waitFor();
      await capture('admin', '07 Add position dialog');
      await page.getByRole('button', { name: 'Close', exact: true }).click();
      await page.getByRole('button', { name: 'Add candidate', exact: true }).click();
      await page.getByRole('dialog', { name: 'Add candidate', exact: true }).waitFor();
      await page.getByLabel('Candidate student', { exact: true }).selectOption('1');
      await capture('admin', '08 Add candidate dialog');
      await page.getByRole('button', { name: 'Close', exact: true }).click();
      state.published = true;
      await open('/admin/tokens', () => page.getByText('DEMO0001', { exact: true }).waitFor());
      await capture('admin', '09 Voting tokens');
      await open('/admin/tokens/print', () => page.getByText('5 token(s)', { exact: true }).waitFor());
      await capture('admin', '10 Token print preview');
      await open('/admin/registration', () => page.getByRole('cell', { name: 'ana@school.example', exact: true }).waitFor());
      await capture('admin', '11 Registration management');
      state.registrationOpen = false;
      await open('/admin/registration', () => page.getByRole('button', { name: 'Open registration', exact: true }).waitFor());
      await capture('admin', '12 Registration setup');
      state.registrationOpen = true;
      await open('/admin/blockchain', heading('Election information'));
      await capture('admin', '13 Blockchain');
      state.published = false;
      await open('/admin/blockchain', heading('Publish election'));
      await capture('admin', '14 Publish election setup');
      state.published = true;
      await open('/admin/ledger', () => page.getByRole('cell', { name: receiptCode, exact: true }).waitFor());
      await capture('admin', '15 Election ledger');
      await page.getByRole('button', { name: 'Verify', exact: true }).click();
      await page.getByRole('heading', { name: 'Verification report', exact: true }).waitFor();
      await capture('admin', '16 Ledger verification report');

      await open('/vote', () => page.getByLabel('Enter your token', { exact: true }).waitFor());
      await capture('voting', '01 Student token login');
      await page.getByLabel('Enter your token', { exact: true }).fill(token);
      await page.getByRole('button', { name: 'Continue', exact: true }).click();
      await page.getByRole('heading', { name: 'Welcome, Ana Garcia', exact: true }).waitFor();
      await capture('voting', '02 Student dashboard');
      await page.getByRole('button', { name: 'Start voting', exact: true }).click();
      for (const [i, position] of positions.entries()) {
        await page.getByRole('group', { name: position.name, exact: true }).waitFor();
        await page.getByText(position.candidates[0].full_name, { exact: true }).click();
        await capture('voting', `0${i + 3} Ballot ${position.name}`);
        await page.getByRole('button', { name: i === positions.length - 1 ? 'Review' : 'Next', exact: true }).click();
      }
      await page.getByRole('heading', { name: 'Review your vote', exact: true }).waitFor();
      await capture('voting', '06 Review vote and wallet payment');
      await page.getByRole('button', { name: 'Select Wallet', exact: true }).click();
      await page.getByRole('dialog').waitFor();
      await capture('voting', '07 Wallet selection dialog');
      // The completion screen is seeded with a synthetic receipt. No wallet signing
      // or submission endpoint is invoked by this capture script.
      await page.evaluate(value => { sessionStorage.removeItem('voterToken'); sessionStorage.removeItem('selections'); sessionStorage.setItem('receipt', JSON.stringify(value)); }, receipt);
      await open('/vote/receipt', () => page.getByText(receiptCode, { exact: true }).waitFor());
      await capture('voting', '08 Voting receipt');

      await open('/', heading(title));
      await page.getByText('Ana Garcia', { exact: true }).waitFor();
      await capture('public', '01 Public election results');
      await open('/verify', heading('Verify receipt'));
      await capture('public', '02 Verify receipt');
      await page.getByLabel('Receipt code', { exact: true }).fill(receiptCode);
      await page.getByRole('button', { name: 'Verify', exact: true }).click();
      await page.getByRole('heading', { name: 'Valid receipt code', exact: true }).waitFor();
      await capture('public', '03 Valid receipt');
      state.receiptMissing = true;
      await page.getByLabel('Receipt code', { exact: true }).fill('UNKNOWN00001');
      await page.getByRole('button', { name: 'Verify', exact: true }).click();
      await page.getByRole('heading', { name: 'Receipt code not found', exact: true }).waitFor();
      await capture('public', '04 Receipt not found');
      await open('/privacy', heading('Terms and Data Privacy Notice'));
      await capture('public', '05 Terms and privacy notice');
      await context.close();
    }
    assert.deepEqual(errors, [], 'Browser runtime errors');
    assert.deepEqual(missing, [], 'Unhandled screenshot API requests');
    writeGallery();
    console.log(`Saved ${report.length} screenshots and gallery: ${path.join(output, 'index.html')}`);
  } finally {
    if (browser) await browser.close();
    await new Promise(resolve => server.close(resolve));
    if (errors.length || missing.length) { console.error({ pageErrors: errors, unhandledApiRequests: missing }); }
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
