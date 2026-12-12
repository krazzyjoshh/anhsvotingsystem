// Real production HTTP server, generated isolated credentials and temporary SQLite.
// No SMTP or Solana transaction is required for the startup/persistence checks.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawn, spawnSync } = require('node:child_process');
const { once } = require('node:events');
const root = path.resolve(process.env.ANHS_STARTUP_ROOT || path.join(__dirname, '../..'));
const anchor = require(path.join(root, 'server/node_modules/@anchor-lang/core'));
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'anhs-startup-check-'));
const config = path.join(scratch, 'server.env');
fs.writeFileSync(config, '', { mode: 0o600 });
const wallet = JSON.stringify([...anchor.web3.Keypair.generate().secretKey]);
const secret = () => crypto.randomBytes(32).toString('hex');
const environment = {
  ...process.env, ANHS_ENV_FILE: config, NODE_ENV: 'production', HOST: '127.0.0.1', PORT: '0',
  DB_PATH: path.join(scratch, 'check.sqlite'), REQUIRE_PERSISTENT_STORAGE: 'false',
  JWT_SECRET: secret(), TOKEN_PEPPER: secret(),
  ADMIN_EMAIL: 'startup-check@example.invalid', ADMIN_PASSWORD: secret(),
  RPC_URL: 'http://127.0.0.1:1', WALLET_JSON: wallet, AUTHORITY_SECRET_KEY: '', WALLET_PATH: '',
};
let child;
async function boot() {
  child = spawn(process.execPath, ['server/scripts/start-production.js'], {
    cwd: root, env: environment, stdio: ['ignore', 'pipe', 'pipe'],
  });
  let output = '', errors = '';
  child.stderr.on('data', data => { errors += data; });
  const port = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => { child.kill(); reject(new Error('Production startup timed out')); }, 20000);
    child.stdout.on('data', data => {
      output += data;
      const match = output.match(/ANHS Vote ready on port (\d+)/);
      if (match) { clearTimeout(timer); resolve(match[1]); }
    });
    child.once('error', error => { clearTimeout(timer); reject(error); });
    child.once('exit', code => { clearTimeout(timer); reject(new Error(`Production exited with ${code}`)); });
  });
  assert.ok(!output.includes(wallet) && !errors.includes(wallet), 'wallet leaked into logs');
  return `http://127.0.0.1:${port}`;
}
async function stop() {
  if (!child || child.exitCode !== null) return;
  const closed = once(child, 'exit');
  child.kill('SIGTERM');
  await closed;
}
async function signIn(base) {
  const response = await fetch(`${base}/api/admin/login`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: environment.ADMIN_EMAIL, password: environment.ADMIN_PASSWORD }),
  });
  assert.equal(response.status, 200);
  return (await response.json()).token;
}
(async () => {
  try {
    const rpc = process.env.LOCAL_SOLANA_RPC_URL || 'http://127.0.0.1:8899';
    if (!['localhost','127.0.0.1','[::1]'].includes(new URL(rpc).hostname)) throw new Error('Startup checks require a loopback RPC.');
    environment.RPC_URL = environment.SOLANA_RPC_URL = rpc;
    environment.SOLANA_CLUSTER = 'localnet';
    environment.SOLANA_EXPECTED_GENESIS_HASH = await new anchor.web3.Connection(rpc).getGenesisHash();
    let base = await boot();
    assert.equal((await (await fetch(`${base}/api/health`)).json()).ok, true);
    const home = await fetch(`${base}/`);
    assert.equal(home.status, 200, 'production homepage');
    const html = await home.text();
    assert.match(html, /<div id="root"><\/div>/);
    assert.equal(await (await fetch(`${base}/admin/login`)).text(), html);
    assert.equal(await (await fetch(`${base}/vote`)).text(), html);
    const asset = html.match(/src="([^"]+\.js)"/)[1];
    assert.equal((await fetch(`${base}${asset}`)).status, 200);
    assert.equal((await fetch(`${base}/assets/missing.js`)).status, 404);
    const unknown = await fetch(`${base}/api/missing`);
    assert.equal(unknown.status, 404);
    assert.deepEqual(await unknown.json(), { error: 'Endpoint not found.' });
    for (const secretPath of ['/server/.env', '/.env', '/server/data.sqlite', '/wallet.json', '/.runtime/server.env', '/chain/target/idl/voting_system.json']) {
      assert.equal((await fetch(`${base}${secretPath}`)).status, 404, secretPath);
    }
    const token = await signIn(base);
    const update = await fetch(`${base}/api/admin/election/settings`, {
      method: 'PUT', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ title: 'Startup persistence check', announcement: 'Persists across restart' }),
    });
    assert.equal(update.status, 200);
    await stop();
    base = await boot();
    const nextToken = await signIn(base);
    const state = await (await fetch(`${base}/api/admin/election/settings`, {
      headers: { Authorization: `Bearer ${nextToken}` },
    })).json();
    assert.equal(state.announcement, 'Persists across restart');
    await stop();
    const badWallet = spawnSync(process.execPath, ['server/scripts/start-production.js'], {
      cwd: root, env: { ...environment, WALLET_JSON: 'invalid-wallet-json' }, encoding: 'utf8', timeout: 10000,
    });
    assert.equal(badWallet.status, 1);
    assert.match(badWallet.stderr, /WALLET_JSON must contain/);
    assert.ok(!badWallet.stderr.includes('invalid-wallet-json'));
    const missingMount = spawnSync(process.execPath, ['server/scripts/start-production.js'], {
      cwd: root, env: { ...environment, REQUIRE_PERSISTENT_STORAGE: 'true', STORAGE_PATH: scratch,
        DB_PATH: path.join(scratch, 'must-not-exist.sqlite') }, encoding: 'utf8', timeout: 10000,
    });
    assert.equal(missingMount.status, 1);
    assert.equal(fs.existsSync(path.join(scratch, 'must-not-exist.sqlite')), false);
    console.log('PASS Production routes/assets, private-path protection, actual login, SQLite restart persistence and invalid configuration rejection.');
  } finally {
    await stop();
    for (const name of ['check.sqlite', 'check.sqlite-wal', 'check.sqlite-shm', 'server.env']) {
      const file = path.join(scratch, name);
      if (fs.existsSync(file)) fs.unlinkSync(file);
    }
    fs.rmdirSync(scratch);
  }
})().catch(error => { console.error(error.stack); process.exitCode = 1; });
