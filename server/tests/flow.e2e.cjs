// Runs the unchanged production app against real SQLite, authenticated STARTTLS
// SMTP delivery and a local Solana validator. Never connects to a live cluster.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawn, spawnSync } = require('node:child_process');
const { once } = require('node:events');
const { SMTPServer } = require('smtp-server');
const { DatabaseSync } = require('node:sqlite');
const anchor = require('@anchor-lang/core');
const root = path.resolve(__dirname, '../..');
const rpc = new URL(process.env.LOCAL_SOLANA_RPC_URL || 'http://127.0.0.1:8899');
if (rpc.protocol !== 'http:' || !['127.0.0.1', 'localhost', '[::1]'].includes(rpc.hostname) || rpc.username || rpc.password)
  throw new Error('test:flow only accepts a local loopback Solana RPC.');
const idl = require('../../chain/target/idl/voting_system.json');
const connection = new anchor.web3.Connection(rpc.href, 'confirmed');
const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'anhs-real-flow-'));
const keypair = () => anchor.web3.Keypair.generate();
const authority = keypair(), relayer = keypair();
const treasury = keypair(), voterWallet = keypair(), abstainWallet = keypair(), failureWallet = keypair();
const secret = () => crypto.randomBytes(32).toString('hex');
const letters = () => [...crypto.randomBytes(8)].map(value => String.fromCharCode(65 + value % 26)).join('');
const mailbox = new Map();
const accounts = new Set();
const smtpUser = `${secret().slice(0, 16)}@flow.localhost`, smtpPassword = secret();
const privateValues = [smtpPassword];
const redact = value => privateValues.reduce((text, secret) => text.split(secret).join('[redacted]'), String(value));
let smtp, child, origin, admin, errors = '', output = '';
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
function pass(description) { console.log(`PASS ${description}`); }

async function api(url, { method = 'GET', body, token = admin } = {}) {
  try {
    const response = await fetch(`${origin}/api${url}`, { method,
      headers: { 'Content-Type': 'application/json', 'X-ANHS-Request': '1', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }), signal: AbortSignal.timeout(45000) });
    return { status: response.status, data: await response.json() };
  } catch (error) {
    throw new Error(`${url}: ${error.message}. Server diagnostics: ${redact(errors).slice(-5000)}`);
  }
}
async function ok(url, options, expected = 200) {
  const response = await api(url, options);
  assert.equal(response.status, expected, `${url}: ${response.data.error || 'unexpected status'}`);
  return response.data;
}
async function fund(wallet) {
  const signature = await connection.requestAirdrop(wallet.publicKey, 10 * anchor.web3.LAMPORTS_PER_SOL);
  const confirmed = await connection.confirmTransaction(signature, 'confirmed');
  assert.equal(confirmed.value.err, null);
}
async function mailServer() {
  const openssl = process.env.OPENSSL_BINARY || (process.platform === 'win32' && fs.existsSync('C:/Program Files/Git/usr/bin/openssl.exe')
    ? 'C:/Program Files/Git/usr/bin/openssl.exe' : 'openssl');
  const cert = path.join(directory, 'smtp-cert.pem'), key = path.join(directory, 'smtp-key.pem');
  const created = spawnSync(openssl, ['req', '-x509', '-newkey', 'rsa:2048', '-sha256', '-days', '1', '-nodes',
    '-subj', '/CN=localhost', '-addext', 'subjectAltName=DNS:localhost,IP:127.0.0.1',
    '-addext', 'basicConstraints=critical,CA:TRUE', '-keyout', key, '-out', cert], { encoding: 'utf8' });
  assert.equal(created.status, 0, 'OpenSSL is required to create the trusted local SMTP certificate. Set OPENSSL_BINARY if needed.');
  smtp = new SMTPServer({ secure: false, name: 'localhost', key: fs.readFileSync(key), cert: fs.readFileSync(cert),
    logger: false, disableReverseLookup: true, closeTimeout: 2000,
    onAuth(auth, _session, done) {
      if (auth.username !== smtpUser || auth.password !== smtpPassword) return done(new Error('Invalid SMTP credentials'));
      done(null, { user: auth.username });
    },
    onRcptTo(recipient, _session, done) {
      done(accounts.has(recipient.address.toLowerCase()) ? null : new Error('Unknown mailbox'));
    },
    onData(stream, session, done) {
      const chunks = [];
      stream.on('data', chunk => chunks.push(chunk));
      stream.once('error', done);
      stream.once('end', () => {
        if (!session.secure) return done(new Error('TLS is required'));
        const raw = Buffer.concat(chunks).toString('utf8');
        fs.writeFileSync(path.join(directory, `${crypto.randomUUID()}.eml`), raw, { mode: 0o600 });
        for (const recipient of session.envelope.rcptTo) {
          const address = recipient.address.toLowerCase();
          mailbox.set(address, [...(mailbox.get(address) || []), { raw, deliveredAt: Date.now() }]);
        }
        done();
      });
    } });
  await new Promise((resolve, reject) => { smtp.once('error', reject); smtp.listen(0, '127.0.0.1', resolve); });
  return { port: smtp.server.address().port, cert };
}
async function boot(mail, existingEnv = null) {
  output = ''; errors = '';
  const env = existingEnv || { NODE_ENV: 'production', HOST: '127.0.0.1', PORT: '0',
    DB_PATH: path.join(directory, 'election.sqlite').replaceAll('\\', '/'),
    JWT_SECRET: secret(), TOKEN_PEPPER: secret(), OTP_SECRET: secret(), NULLIFIER_SECRET: secret(),
    ADMIN_EMAIL: `${letters().toLowerCase()}@flow.localhost`, ADMIN_PASSWORD: secret(),
    WALLET_PATH: '', WALLET_JSON: '', AUTHORITY_SECRET_KEY: JSON.stringify([...authority.secretKey]),
    FEE_PAYER_SECRET_KEY: JSON.stringify([...relayer.secretKey]), RPC_URL: rpc.href,
    SOLANA_RPC_URL: rpc.href, SOLANA_EXPECTED_GENESIS_HASH: await connection.getGenesisHash(),
    TREASURY_WALLET: treasury.publicKey.toBase58(), VOTE_PRICE_SOL: '0.000001',
    SOLANA_CLUSTER: 'localnet', SOLANA_PROGRAM_ID: idl.address, SOLANA_COMMITMENT: 'confirmed',
    SCHOOL_EMAIL_DOMAIN: 'flow.localhost', GOOGLE_CLIENT_ID: '', APP_ORIGIN: '', REQUIRE_PERSISTENT_STORAGE: 'false',
    SMTP_HOST: '127.0.0.1', SMTP_PORT: String(mail.port), SMTP_SECURE: 'false', SMTP_USER: smtpUser,
    SMTP_PASSWORD: smtpPassword, SMTP_FROM: smtpUser, PUBLIC_LIVE_RESULTS: 'true', TRUST_PROXY_HOPS: '' };
  const envFile = path.join(directory, 'server.env');
  privateValues.push(...['JWT_SECRET', 'TOKEN_PEPPER', 'OTP_SECRET', 'NULLIFIER_SECRET', 'ADMIN_PASSWORD',
    'AUTHORITY_SECRET_KEY', 'FEE_PAYER_SECRET_KEY'].map(name => env[name]));
  fs.writeFileSync(envFile, Object.entries(env).map(([key, value]) => `${key}=${JSON.stringify(value)}`).join('\n'), { mode: 0o600 });
  const inherited = { ...process.env };
  for (const name of Object.keys(env)) delete inherited[name];
  child = spawn(process.execPath, ['server/scripts/start-production.js'], { cwd: root,
    env: { ...inherited, ANHS_ENV_FILE: envFile, NODE_EXTRA_CA_CERTS: mail.cert }, stdio: ['ignore', 'pipe', 'pipe'] });
  child.stderr.on('data', data => { errors += data; });
  const port = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => { child.kill(); reject(new Error('Production server startup timed out')); }, 15000);
    child.stdout.on('data', data => {
      output += data;
      const match = output.match(/ANHS Vote ready on port (\d+)/);
      if (match) { clearTimeout(timer); resolve(match[1]); }
    });
    child.once('error', reject);
    child.once('exit', () => { clearTimeout(timer); reject(new Error(`Production server failed: ${errors}`)); });
  });
  origin = `http://127.0.0.1:${port}`;
  const login = await ok('/admin/login', { method: 'POST', token: null, body: { email: env.ADMIN_EMAIL, password: env.ADMIN_PASSWORD } });
  admin = login.token;
  assert.equal((await api('/admin/stats', { token: null })).status, 401);
  for (const value of [env.JWT_SECRET, env.ADMIN_PASSWORD, env.AUTHORITY_SECRET_KEY])
    assert.ok(!output.includes(value) && !errors.includes(value), 'A private configuration value leaked into logs');
  return env;
}
async function register(student, purpose = 'register') {
  const body = { lrn: student.lrn, first_name: student.first_name, middle_name: '', last_name: student.last_name,
    email: student.school_email, consent: true, purpose };
  const before = (mailbox.get(student.school_email) || []).length;
  const started = await ok('/registration/start', { method: 'POST', token: null, body });
  const messages = mailbox.get(student.school_email) || [];
  assert.equal(messages.length, before + 1, 'The OTP was not actually delivered over authenticated STARTTLS');
  const message = messages.at(-1);
  const otp = message.raw.match(/code is (\d{6})/)[1];
  assert.ok(!JSON.stringify(started).includes(otp), 'The API must not return the OTP');
  const wrong = String((Number(otp) + 1) % 1000000).padStart(6, '0');
  assert.equal((await api('/registration/verify', { method: 'POST', token: null, body: { challengeId: started.challengeId, otp: wrong } })).status, 400);
  const verified = await ok('/registration/verify', { method: 'POST', token: null, body: { challengeId: started.challengeId, otp } });
  assert.match(verified.token, /^[A-F0-9]{32}$/);
  privateValues.push(verified.token);
  return { token: verified.token, deliveredAt: message.deliveredAt, body };
}

(async () => {
  try {
    const executable = await connection.getAccountInfo(new anchor.web3.PublicKey(idl.address));
    assert.ok(executable?.executable, 'Start a local validator with the compiled voting program before test:flow.');
    await Promise.all([fund(authority), fund(relayer), fund(voterWallet), fund(abstainWallet), fund(treasury), fund(failureWallet)]);
    const treasuryBefore = await connection.getBalance(treasury.publicKey);
    const mail = await mailServer();
    const env = await boot(mail);
    pass('Production startup, real admin login and protected API authentication');
    await ok('/admin/registration/protocol', { method: 'POST', body: { protocol: 'receipt-v2' } });
    const students = [];
    for (let i = 0; i < 6; i++) {
      const student = { lrn: String(crypto.randomInt(100000000000, 999999999999)), first_name: letters(), last_name: letters(),
        given_name: '', grade: 'Grade 7', section: letters(), school_email: `${letters().toLowerCase()}@flow.localhost` };
      student.id = (await ok('/admin/students', { method: 'POST', body: student }, 201)).id;
      accounts.add(student.school_email); students.push(student);
    }
    for (let office = 0; office < 2; office++) {
      const position = await ok('/admin/positions', { method: 'POST', body: { name: letters() } }, 201);
      for (const candidate of students.slice(office * 2, office * 2 + 2))
        await ok('/admin/candidates', { method: 'POST', body: { position_id: position.id, student_id: candidate.id } }, 201);
    }
    await ok('/admin/registration/settings', { method: 'POST', body: { open: true } });
    const first = await register(students[4]), second = await register(students[5]);
    pass('Real STARTTLS email delivery, OTP rejection/verification and private token issuance');
    await ok('/admin/blockchain/publish', { method: 'POST' }, 202);
    const deadline = Date.now() + 60000;
    let finished = false;
    while (Date.now() < deadline) {
      const progress = await ok('/admin/blockchain/job');
      if (!progress.job.running) {
        assert.equal(progress.job.error, '', progress.job.error);
        assert.equal(progress.publishingIncomplete, false);
        finished = true; break;
      }
      await pause(300);
    }
    assert.ok(finished, 'Publishing did not finish');
    const published = await ok('/admin/blockchain');
    assert.equal(published.receiptReadiness.ready, true);
    assert.equal(published.tokensRegistered, 0);
    assert.equal((await api('/admin/positions', { method: 'POST', body: { name: letters() } })).status, 409);
    await ok('/admin/status', { method: 'POST', body: { status: 'open' } });
    pass('Actual Solana election/positions/relay creation, published locks and opening checks');
    const voter = await ok('/vote/login', { method: 'POST', token: null, body: { token: first.token } });
    const ballot = await ok('/vote/ballot', { token: voter.token });
    const selections = Object.fromEntries(ballot.positions.map(position => [position.id, position.candidates[0].id]));
    assert.equal((await api('/vote/submit', { method: 'POST', token: voter.token, body: { selections } })).status, 400);
    const prepared = await ok('/vote/wallet/prepare', { method: 'POST', token: voter.token, body: { selections, wallet: voterWallet.publicKey.toBase58() } });
    assert.equal(prepared.amountLamports, 1000);
    const unsigned = anchor.web3.Transaction.from(Buffer.from(prepared.transaction, 'base64'));
    assert.equal(unsigned.signatures.filter(s => s.signature).length, 1, 'Only service authorization is present before client signing');
    const tampered = anchor.web3.Transaction.from(Buffer.from(prepared.transaction, 'base64'));
    tampered.instructions[0] = anchor.web3.SystemProgram.transfer({ fromPubkey: voterWallet.publicKey, toPubkey: treasury.publicKey, lamports: 999 });
    tampered.partialSign(voterWallet);
    assert.equal((await api('/vote/wallet/broadcast', { method: 'POST', token: voter.token, body: { intentId: prepared.intentId,
      signedTransaction: tampered.serialize({ requireAllSignatures: false, verifySignatures: false }).toString('base64') } })).status, 400);
    assert.equal((await api('/vote/submit', { method: 'POST', token: voter.token, body: { intentId: prepared.intentId, signature: '1'.repeat(88) } })).status, 400);
    unsigned.partialSign(voterWallet); // Actual client signing; the API never receives this private key.
    const signature = anchor.utils.bytes.bs58.encode(unsigned.signature);
    const beforeVerification = new DatabaseSync(env.DB_PATH, { readOnly: true });
    assert.equal(beforeVerification.prepare('SELECT COUNT(*) AS n FROM receipts').get().n, 0);
    beforeVerification.close();
    await ok('/vote/wallet/broadcast', { method: 'POST', token: voter.token, body: { intentId: prepared.intentId, signedTransaction: unsigned.serialize().toString('base64') } });
    const stopped = once(child, 'exit'); child.kill(); await stopped;
    await boot(mail, env);
    // The browser sends no confirmation request here. The restarted production
    // worker must recover the persisted payment, verify RPC and create its receipt.
    const recoveredDb = new DatabaseSync(env.DB_PATH, { readOnly: true });
    try {
      const deadline = Date.now() + 20000;
      while (!recoveredDb.prepare('SELECT 1 FROM receipts WHERE solana_signature=?').get(signature) && Date.now() < deadline) await pause(500);
      assert.ok(recoveredDb.prepare('SELECT 1 FROM receipts WHERE solana_signature=?').get(signature), 'Restart reconciliation must complete the on-chain payment without the browser.');
    } finally { recoveredDb.close(); }
    pass('Restarted production worker recovered and independently verified the pending wallet transaction');
    async function confirmed(intentId, signature, token) {
      for (let attempt = 0; attempt < 40; attempt++) {
        const result = await ok('/vote/submit', { method: 'POST', token, body: { intentId, signature } });
        if (result.receipt) return result.receipt;
        await pause(500);
      }
      throw Error('Wallet transaction confirmation timed out');
    }
    const receipt = await confirmed(prepared.intentId, signature, voter.token);
    assert.match(receipt.receiptCode, /^[A-F0-9]{18}$/);
    assert.equal(receipt.signatures.length, 1);
    const state = await connection.getSignatureStatuses(receipt.signatures, { searchTransactionHistory: true });
    assert.equal(state.value[0].err, null);
    assert.ok(['confirmed', 'finalized'].includes(state.value[0].confirmationStatus));
    const repeated = await ok('/vote/submit', { method: 'POST', token: voter.token, body: { intentId: prepared.intentId, signature } });
    assert.equal(repeated.receipt.receiptCode, receipt.receiptCode);
    const actual = await connection.getTransaction(signature, { commitment: 'confirmed', maxSupportedTransactionVersion: 0 });
    assert.equal(receipt.payment.amount_lamports, 1000);
    assert.equal(receipt.payment.fee_lamports, actual.meta.fee);
    assert.equal(receipt.payment.balance_before - receipt.payment.balance_after, 1000 + actual.meta.fee);
    assert.equal(await connection.getBalance(treasury.publicKey), treasuryBefore + 1000);
    if (process.env.WALLET_AUDIT_OUTPUT) fs.writeFileSync(process.env.WALLET_AUDIT_OUTPUT, JSON.stringify({
      network: 'localnet', genesisHash: await connection.getGenesisHash(), signature,
      from: voterWallet.publicKey.toBase58(), to: treasury.publicKey.toBase58(), amountLamports: 1000,
      feeLamports: actual.meta.fee, balanceBeforeLamports: actual.meta.preBalances[0], balanceAfterLamports: actual.meta.postBalances[0],
      slot: actual.slot, verified: true,
    }, null, 2));
    assert.equal((await ok(`/public/receipt/${receipt.receiptCode}`, { token: null })).valid, true);
    const results = await ok('/public/results', { token: null });
    assert.ok(results.positions.every(position => position.candidates.reduce((sum, candidate) => sum + candidate.votes, 0) === 1));
    assert.match(results.explorerLinks.election, /cluster=custom/);
    pass('Actual client wallet signature, atomic SOL transfer + ballot, no pre-verification DB vote, tamper/replay rejection, exact RPC fees/balances and on-chain tallies');
    // Respect the actual 60-second recovery cooldown; do not alter database clocks.
    const wait = second.deliveredAt + 61000 - Date.now();
    if (wait > 0) { console.log('Waiting for the real recovery cooldown.'); await pause(wait); }
    const oldSession = await ok('/vote/login', { method: 'POST', token: null, body: { token: second.token } });
    const recovered = await register(students[5], 'recover');
    assert.equal((await api('/vote/ballot', { token: oldSession.token })).status, 401);
    const session = await ok('/vote/login', { method: 'POST', token: null, body: { token: recovered.token } });
    const abstentions = Object.fromEntries(ballot.positions.map(position => [position.id, null]));
    const secondIntent = await ok('/vote/wallet/prepare', { method: 'POST', token: session.token,
      body: { selections: abstentions, wallet: abstainWallet.publicKey.toBase58() } });
    assert.equal((await api('/vote/submit', { method: 'POST', token: session.token, body: { intentId: secondIntent.intentId, signature } })).status, 400);
    const secondTx = anchor.web3.Transaction.from(Buffer.from(secondIntent.transaction, 'base64'));
    secondTx.partialSign(abstainWallet);
    const secondSignature = anchor.utils.bytes.bs58.encode(secondTx.signature);
    // Recover when the browser signed but its broadcast request never arrived.
    const abstain = await confirmed(secondIntent.intentId, secondSignature, session.token);
    assert.equal(abstain.signatures.length, 1);
    assert.equal((await ok('/admin/ledger/verify', { method: 'POST' })).consistent, true);
    const db = new DatabaseSync(env.DB_PATH, { readOnly: true });
    try {
      assert.equal(db.prepare('SELECT COUNT(*) AS n FROM receipts').get().n, 2);
      assert.equal(db.prepare('SELECT COUNT(*) AS n FROM voting_tokens WHERE used = 1').get().n, 2);
      assert.equal(db.prepare('SELECT COUNT(*) AS n FROM voting_tokens WHERE code IN (?, ?, ?)').get(first.token, second.token, recovered.token).n, 0);
      assert.ok(!db.prepare('PRAGMA table_info(students)').all().some(column => ['signature', 'nullifier', 'choices'].includes(column.name)));
    } finally { db.close(); }
    pass('Recovery email, old-session revocation, actual all-abstain receipt, ledger verification and privacy separation');
    const third = await register(students[0]);
    const thirdSession = await ok('/vote/login',{method:'POST',token:null,body:{token:third.token}});
    const unfunded = keypair();
    assert.equal((await api('/vote/wallet/prepare',{method:'POST',token:thirdSession.token,body:{wallet:unfunded.publicKey.toBase58(),selections:abstentions}})).status,402);
    const failureIntent = await ok('/vote/wallet/prepare',{method:'POST',token:thirdSession.token,body:{wallet:failureWallet.publicKey.toBase58(),selections:abstentions}});
    assert.equal((await api(`/admin/students/${students[0].id}/active`,{method:'PATCH',body:{active:false}})).status,409);
    const failureTx = anchor.web3.Transaction.from(Buffer.from(failureIntent.transaction,'base64'));
    failureTx.partialSign(failureWallet);
    const failureSignature = anchor.utils.bytes.bs58.encode(failureTx.signature);
    const treasuryBeforeFailure = await connection.getBalance(treasury.publicKey);
    await ok('/admin/status', { method: 'POST', body: { status: 'closed' } });
    // Deliberately submit a real now-invalid transaction to the LOCAL chain.
    // The System transfer must roll back when the closed-election program fails.
    await connection.sendRawTransaction(failureTx.serialize(),{skipPreflight:true,maxRetries:0});
    let rejected;
    for(let attempt=0;attempt<40;attempt++) {
      rejected=await api('/vote/submit',{method:'POST',token:thirdSession.token,body:{intentId:failureIntent.intentId,signature:failureSignature}});
      if(rejected.status===409 && rejected.data.code==='WALLET_CHAIN_FAILURE')break;await pause(500);
    }
    assert.equal(rejected.status,409);assert.equal(rejected.data.code,'WALLET_CHAIN_FAILURE');
    const failedProof=await connection.getTransaction(failureSignature,{commitment:'confirmed',maxSupportedTransactionVersion:0});
    assert.ok(failedProof.meta.err);
    assert.equal(await connection.getBalance(treasury.publicKey),treasuryBeforeFailure);
    assert.equal(failedProof.meta.preBalances[0]-failedProof.meta.postBalances[0],failedProof.meta.fee);
    const finalDb=new DatabaseSync(env.DB_PATH,{readOnly:true});
    try {assert.equal(finalDb.prepare('SELECT count(*) AS n FROM receipts').get().n,2);}
    finally {finalDb.close();}
    pass('Real insufficient-funds rejection and failed on-chain ballot: treasury transfer rolled back, only the network fee charged, no DB vote');
    assert.equal((await ok('/registration/config', { token: null })).open, false);
    pass('Closing the real local election also closes registration');
    console.log('Full production flow passed against real local services. No live-cluster transactions or production data changes.');
  } finally {
    if (child && child.exitCode === null && child.signalCode === null) { const stopped = once(child, 'exit'); child.kill(); await stopped; }
    if (smtp) await new Promise(resolve => smtp.close(resolve));
    if (path.dirname(directory) !== os.tmpdir() || !path.basename(directory).startsWith('anhs-real-flow-')) throw new Error('Unsafe test cleanup path');
    fs.rmSync(directory, { recursive: true, force: true });
  }
})().catch(error => { console.error(error.stack); process.exitCode = 1; });
