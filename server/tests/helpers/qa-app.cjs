// Shared isolated application for API and real-browser QA. Never opens the live DB.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');

const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'anhs-qa-'));
const mailbox = [];
const credentials = { email: 'qa-admin@example.invalid', password: crypto.randomBytes(24).toString('hex') };
const qaTreasury = require('@anchor-lang/core').web3.Keypair.generate().publicKey.toBase58();
Object.assign(process.env, {
  DB_PATH: path.join(directory, 'qa.sqlite'), JWT_SECRET: crypto.randomBytes(32).toString('hex'),
  TOKEN_PEPPER: crypto.randomBytes(32).toString('hex'), OTP_SECRET: crypto.randomBytes(32).toString('hex'),
  NULLIFIER_SECRET: crypto.randomBytes(32).toString('hex'), ADMIN_EMAIL: credentials.email,
  ADMIN_PASSWORD: credentials.password, SCHOOL_EMAIL_DOMAIN: 'school.example', GOOGLE_CLIENT_ID: '',
  APP_ORIGIN: '', TRUST_PROXY_HOPS: '', SMTP_HOST: 'smtp.example.invalid', SMTP_FROM: 'qa@school.example',
  SOLANA_CLUSTER: 'devnet', SOLANA_RPC_URL:'', TREASURY_WALLET:qaTreasury, VOTE_PRICE_SOL:'0.000001', SOLANA_EXPECTED_GENESIS_HASH:'',
  SMTP_USER: '', SMTP_PASSWORD: '', RPC_URL: 'http://127.0.0.1:1', PUBLIC_LIVE_RESULTS: 'true',
});
let deliveryFailure = false;
// Exercise the real mailer, replacing only its external SMTP transport.
require('nodemailer').createTransport = () => ({
  async sendMail(message) {
    if (deliveryFailure) throw new Error('Simulated SMTP failure');
    mailbox.push({ ...message, otp: message.text.match(/code is (\d{6})/)?.[1] });
  }, close() {},
});
const chainPath = require.resolve('../../src/chain');
const fakeChain = {
  authority: { toBase58: () => 'qa-authority' }, programId: { toBase58: () => 'qa-program' },
  results: async () => ({ title: 'QA election', status: 1, tokensRegistered: 0, electionAddress: 'qa-election',
    positions: [{ index: 0, name: 'President', candidates: [{ name: 'QA Candidate', votes: 0 }] }] }),
  receiptContext: () => ({ feeKeypair: { publicKey: { toBase58: () => 'qa-relayer' } }, connection: { getBalance: async () => 1e9 } }),
  explorerTx: () => '',
};
require.cache[chainPath] = { id: chainPath, filename: chainPath, loaded: true, exports: fakeChain };
const app = require('../../src/index');
const db = require('../../src/db');
const settings = require('../../src/settings');
function fixture({ modern = true, published = false } = {}) {
  for (const table of ['sponsored_vote_intents', 'vote_email_verifications', 'registration_challenges', 'registration_oauth_states', 'registration_limits', 'admin_audit',
    'private_vote_submissions', 'receipt_transactions', 'submission_batches', 'receipts', 'voter_sessions',
    'voting_tokens', 'candidates', 'students', 'positions', 'settings']) db.prepare(`DELETE FROM ${table}`).run();
  settings.set('voting_protocol', modern ? 'receipt-v2' : 'legacy');
  settings.set('registration_open', '1'); settings.set('election_id', 101);
  settings.set('status', published ? 'open' : 'pending');
  if (published) settings.set('election_address', 'qa-election');
  settings.set('title', 'QA election');
  db.prepare("INSERT INTO positions(id, name) VALUES (1, 'President')").run();
  db.prepare("INSERT INTO candidates(id, position_id, full_name) VALUES (1, 1, 'QA Candidate')").run();
  mailbox.length = 0; deliveryFailure = false;
  require('../../src/election').invalidate();
}
function close() {
  db.close();
  if (path.dirname(directory) !== os.tmpdir() || !path.basename(directory).startsWith('anhs-qa-')) throw new Error('Unsafe QA cleanup path');
  fs.rmSync(directory, { recursive: true, force: true });
}
module.exports = { app, db, settings, fixture, close, mailbox, credentials,
  failDelivery: (value) => { deliveryFailure = value; } };
