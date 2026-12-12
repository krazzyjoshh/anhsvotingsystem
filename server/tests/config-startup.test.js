const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawn, spawnSync } = require('node:child_process');
const { once } = require('node:events');
const { Keypair } = require('@anchor-lang/core').web3;
const { DatabaseSync } = require('node:sqlite');
const root = path.resolve(__dirname, '../..');

test('production starts from an explicit env file, preserves its database on restart and honors runtime overrides', async t => {
  // Isolated metadata-only RPC fixture for configuration tests. Actual wallet
  // payments are verified separately by test:flow against a Solana validator.
  const http = require('node:http');
  const rpc = http.createServer(async (req,res) => {
    let raw=''; for await (const part of req) raw += part;
    const body=JSON.parse(raw), results={ getGenesisHash:'EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG', getVersion:{'solana-core':'unit-fixture'}, getSlot:1 };
    res.setHeader('Content-Type','application/json'); res.end(JSON.stringify({jsonrpc:'2.0',id:body.id,result:results[body.method]}));
  });
  await new Promise(resolve => rpc.listen(0,'127.0.0.1',resolve));
  t.after(() => new Promise(resolve => rpc.close(resolve)));
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'anhs-config-startup-'));
  const envFile = path.join(directory, 'server.env');
  const database = path.join(directory, 'election.sqlite');
  const secret = () => crypto.randomBytes(32).toString('hex');
  const config = { HOST: '127.0.0.1', PORT: '0', DB_PATH: database.replaceAll('\\', '/'),
    JWT_SECRET: secret(), TOKEN_PEPPER: secret(), ADMIN_EMAIL: 'startup@example.invalid', ADMIN_PASSWORD: secret(),
    SOLANA_RPC_URL: `http://127.0.0.1:${rpc.address().port}`, RPC_URL: '', SOLANA_CLUSTER:'devnet',
    SOLANA_EXPECTED_GENESIS_HASH:'EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG', SOLANA_COMMITMENT:'confirmed',
    WALLET_JSON: JSON.stringify([...Keypair.generate().secretKey]),
    AUTHORITY_SECRET_KEY: '', WALLET_PATH: '', REQUIRE_PERSISTENT_STORAGE: 'false' };
  fs.writeFileSync(envFile, Object.entries(config).map(([key, value]) => `${key}=${JSON.stringify(value)}`).join('\n'));
  const environment = { ...process.env };
  for (const key of Object.keys(config)) delete environment[key];
  environment.ANHS_ENV_FILE = envFile;
  // Real runtime variables must take priority over values in a local env file.
  environment.ADMIN_EMAIL = 'override@example.invalid';
  const children = [];
  t.after(async () => {
    for (const child of children) if (child.exitCode === null && child.signalCode === null) {
      const stopped = once(child, 'exit'); child.kill(); await stopped;
    }
    assert.equal(path.dirname(directory), os.tmpdir());
    fs.rmSync(directory, { recursive: true, force: true });
  });
  async function boot() {
    const child = spawn(process.execPath, ['server/scripts/start-production.js'], { cwd: root, env: environment,
      stdio: ['ignore', 'pipe', 'pipe'] });
    children.push(child);
    let output = '', errors = '';
    child.stderr.on('data', data => { errors += data; });
    const port = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => { child.kill(); reject(new Error('Production startup timed out')); }, 15000);
      child.stdout.on('data', data => {
        output += data;
        const match = output.match(/ANHS Vote ready on port (\d+)/);
        if (match) { clearTimeout(timer); resolve(match[1]); }
      });
      child.once('exit', code => { clearTimeout(timer); reject(new Error(`Production startup failed (${code}): ${errors}`)); });
      child.once('error', reject);
    });
    assert.ok(!output.includes(config.JWT_SECRET) && !errors.includes(config.ADMIN_PASSWORD));
    return { child, origin: `http://127.0.0.1:${port}` };
  }
  const first = await boot();
  assert.equal((await fetch(`${first.origin}/api/health`)).status, 200);
  const login = await fetch(`${first.origin}/api/admin/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: environment.ADMIN_EMAIL, password: config.ADMIN_PASSWORD }) });
  assert.equal(login.status, 200);
  const token = (await login.json()).token;
  const update = await fetch(`${first.origin}/api/admin/election/settings`, { method: 'PUT',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ title: 'Persistent election' }) });
  assert.equal(update.status, 200);
  const stopped = once(first.child, 'exit'); first.child.kill(); await stopped;
  const second = await boot();
  assert.equal((await (await fetch(`${second.origin}/api/public/status`)).json()).title, 'Persistent election');
  const db = new DatabaseSync(database, { readOnly: true });
  try {
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM admins').get().n, 1);
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM students').get().n, 0);
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM candidates').get().n, 0);
  } finally { db.close(); }
});

test('an unreadable explicit configuration fails instead of falling back to the live configuration', () => {
  const result = spawnSync(process.execPath, ['server/scripts/start-production.js'], { cwd: root,
    env: { ...process.env, ANHS_ENV_FILE: path.join(os.tmpdir(), crypto.randomUUID(), 'missing.env') }, encoding: 'utf8' });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /ANHS_ENV_FILE could not be read/);
  assert.doesNotMatch(result.stdout, /Initial admin created|ANHS Vote ready/);
});
