const express = require('express');
const db = require('../db');
const settings = require('../settings');
const election = require('../election');
const s = require('../registration-security');
const config = require('../registration-config');
const { pagination, metadata } = require('../pagination');
const router = express.Router();
// Shared admin operations used by Students, Tokens, Blockchain and Ledger.
router.use((_req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });
router.use(s.csrf);
function assertModern() { if (!s.modern()) throw s.fail(409, 'Use the legacy Tokens page for this election. Enable the new flow for an unpublished election.'); }
const csv = (rows) => rows.map((row) => row.map((v) => `"${String(v ?? '').replace(/^[=+@-]/, "'$&").replace(/"/g, '""')}"`).join(',')).join('\r\n');
router.get('/email-settings', (_req,res) => res.json({ domain:config.voterEmailDomain(), emailAvailable:require('../mailer').configured() }));
router.post('/email-settings', (req,res) => {
  const domain=String(req.body?.domain || '').trim().toLowerCase();
  if (!config.validEmailDomain(domain)) throw s.fail(400,'Choose any provider or enter a valid email domain without @.');
  db.transaction(() => {
    if (domain !== config.voterEmailDomain()) {
      settings.set('voter_email_domain',domain);
      db.prepare("UPDATE vote_email_verifications SET consumed=1,status='expired' WHERE consumed=0").run();
      s.audit(req.adminId,'VOTER_EMAIL_POLICY_SAVED');
    }
  })();
  res.json({ domain, emailAvailable:require('../mailer').configured() });
});
router.post('/school-emails/preview', (req, res) => {
  assertModern();
  const result = require('../school-email-import').inspect(req.body?.csv, { legacy:req.baseUrl.endsWith('/registration') });
  res.json({ added: result.additions.length, unchanged: result.unchanged, total: result.total });
});
router.post('/school-emails/import', (req, res) => {
  assertModern();
  res.json(require('../school-email-import').complete(req.body?.csv, req.adminId, { legacy:req.baseUrl.endsWith('/registration') }));
});
router.get('/', (req, res) => {
  const status = String(req.query.status || '');
  const allowed = ['NOT_REGISTERED', 'PENDING_VERIFICATION', 'VERIFIED', 'VOTED'];
  if (status && !allowed.includes(status)) throw s.fail(400, 'Invalid status.');
  const search = `%${String(req.query.search || '').slice(0, 100)}%`;
  const { page, pageSize, offset } = pagination(req.query, 500);
  const total = db.prepare(`SELECT COUNT(*) AS n FROM students WHERE (? = '' OR registration_status = ?)
    AND (lrn LIKE ? OR last_name LIKE ? OR school_email LIKE ?)`).get(status, status, search, search, search).n;
  const students = db.prepare(`SELECT id, lrn, first_name, given_name, last_name, school_email, grade, section,
    registration_status, registration_blocked, has_voted, consent_at, verified_at,
    (SELECT state FROM voting_tokens t WHERE t.student_id = students.id ORDER BY id DESC LIMIT 1) AS token_state
    FROM students WHERE (? = '' OR registration_status = ?) AND (lrn LIKE ? OR last_name LIKE ? OR school_email LIKE ?)
    ORDER BY last_name, first_name, id LIMIT ? OFFSET ?`).all(status, status, search, search, search, pageSize, offset);
  const counts = Object.fromEntries(allowed.map((key) => [key, 0]));
  for (const row of db.prepare('SELECT registration_status AS status, COUNT(*) AS n FROM students GROUP BY registration_status').all()) counts[row.status] = row.n;
  const missingEmails = db.prepare("SELECT COUNT(*) AS n FROM students WHERE trim(school_email) = ''").get().n;
  res.json({ students, counts, missingEmails, ...metadata(page, pageSize, total), open: settings.get('registration_open') === '1', protocol: settings.get('voting_protocol', 'legacy'),
    domain: config.verification().domain, verification: config.verification(), readiness: config.readiness(), setupOrigins: config.setupOrigins(req),
    published: election.published(), audit: db.prepare('SELECT * FROM admin_audit ORDER BY id DESC LIMIT 100').all() });
});
router.post('/verification', (req, res) => {
  assertModern();
  const body = req.body ?? {};
  const domain = String(body.domain || '').trim().toLowerCase();
  const current = config.verification();
  // OTP supports an exact domain or * for any provider. Older clients can retain Google settings.
  const hasGoogleClientId = Object.hasOwn(body, 'googleClientId');
  const googleClientId = hasGoogleClientId ? String(body.googleClientId || '').trim() : current.googleClientId;
  if (!config.validEmailDomain(domain)) throw s.fail(400, 'Choose any email provider or enter a complete email domain, such as school.edu.ph, without @.');
  if (hasGoogleClientId && !config.validClientId(googleClientId)) throw s.fail(400, 'Enter a Google Web client ID ending in .apps.googleusercontent.com.');
  const changed = current.domain !== domain || current.googleClientId !== googleClientId;
  if (changed && settings.get('registration_open') === '1') throw s.fail(409, 'Close registration before changing verification settings.');
  if (current.domainManaged && domain !== current.domain || current.clientIdManaged && googleClientId !== current.googleClientId)
    throw s.fail(409, 'These verification settings are managed by the server environment.');
  db.transaction(() => {
    if (!current.domainManaged) settings.set('registration_domain', domain);
    if (hasGoogleClientId && !current.clientIdManaged) settings.set('registration_google_client_id', googleClientId);
    if (changed) {
      db.prepare('UPDATE registration_challenges SET consumed = 1').run();
      db.prepare('DELETE FROM registration_oauth_states').run();
    }
    s.audit(req.adminId, 'VERIFICATION_SETTINGS_SAVED');
  })();
  res.json({ verification: config.verification(), readiness: config.readiness() });
});
router.get('/relayer', async (_req, res) => {
  assertModern();
  try {
    const c = require('../chain').receiptContext();
    const lamports = await c.connection.getBalance(c.feeKeypair.publicKey);
    const threshold = Number(process.env.FEE_PAYER_LOW_SOL || 0.1);
    res.json({ address: c.feeKeypair.publicKey.toBase58(), sol: lamports / 1e9, lowBalance: lamports / 1e9 < threshold,
      threshold, cluster: process.env.SOLANA_CLUSTER || 'devnet' });
  } catch { throw s.fail(503, 'Unable to read the fee payer. Check its configuration and RPC connection.'); }
});
router.post('/protocol', (req, res) => {
  if (election.published() || settings.get('publishing') === '1') throw s.fail(409, 'Published elections retain their original voting protocol.');
  if (req.body?.protocol !== 'receipt-v2') throw s.fail(400, 'Select receipt-v2.');
  // Deployment is checked on publication; enabling never broadcasts a transaction.
  settings.set('voting_protocol', 'receipt-v2'); settings.set('registration_open', '0');
  if (!settings.get('election_id')) settings.set('election_id', Date.now());
  s.audit(req.adminId, 'PROTOCOL_ENABLED');
  res.json({ protocol: 'receipt-v2' });
});
router.post('/settings', (req, res) => {
  assertModern();
  if (typeof req.body?.open !== 'boolean') throw s.fail(400, 'Provide open as a boolean.');
  if (req.body.open) {
    if (settings.get('status') === 'closed') throw s.fail(409, 'Start the next election before reopening registration.');
    const readiness = config.readiness();
    if (!readiness.ready) throw s.fail(503, `Registration cannot open yet. ${readiness.blockers.map((item) => item.message).join(' ')}`);
  }
  settings.set('registration_open', req.body.open ? '1' : '0');
  s.audit(req.adminId, req.body.open ? 'REGISTRATION_OPENED' : 'REGISTRATION_CLOSED');
  res.json({ open: req.body.open });
});
router.post('/students/:id/:action', (req, res) => {
  assertModern();
  if (settings.get('publishing')==='1') throw s.fail(409,'Wait for publishing to finish before changing voter tokens.');
  const student = db.prepare('SELECT * FROM students WHERE id = ?').get(Number(req.params.id));
  if (!student) throw s.fail(404, 'Student not found.');
  const action = req.params.action;
  if (!['approve', 'reject', 'revoke', 'regenerate'].includes(action)) throw s.fail(400, 'Invalid action.');
  if (['approve','regenerate'].includes(action) && settings.get('status')==='closed') throw s.fail(409,'Token issuance is closed for this election.');
  if (!req.baseUrl.endsWith('/registration') && action==='regenerate' && student.registration_blocked)
    throw s.fail(409,'Unblock this student in Students before issuing a replacement token.');
  const token = db.transaction(() => {
    const pending = db.prepare("SELECT 1 FROM voting_tokens WHERE student_id = ? AND state = 'VOTING'").get(student.id);
    if (student.has_voted || pending) throw s.fail(409, 'A voted or processing token cannot be changed.');
    let plain;
    if (action === 'approve' || action === 'regenerate') {
      if (!student.active) throw s.fail(409, 'Activate this student first.');
      db.prepare('UPDATE students SET registration_blocked = 0 WHERE id = ?').run(student.id);
      plain = s.issue(student, 'admin');
    } else {
      db.prepare("UPDATE voting_tokens SET state = 'REVOKED' WHERE student_id = ? AND state = 'ACTIVE'").run(student.id);
      db.prepare('DELETE FROM voter_sessions WHERE token_id IN (SELECT id FROM voting_tokens WHERE student_id = ?)').run(student.id);
      db.prepare('UPDATE registration_challenges SET consumed = 1 WHERE student_id = ?').run(student.id);
      db.prepare("UPDATE vote_email_verifications SET consumed=1,status='expired' WHERE student_id=? AND consumed=0").run(student.id);
      db.prepare("UPDATE students SET registration_status = 'NOT_REGISTERED', registration_blocked = ? WHERE id = ?").run(action === 'reject' ? 1 : 0, student.id);
    }
    s.audit(req.adminId, `ADMIN_${action.toUpperCase()}`, student.id);
    return plain;
  })();
  res.json({ ok: true, ...(token ? { token } : {}) });
});
router.get('/export', (req, res) => {
  const tokens = req.query.kind === 'tokens';
  let rows;
  if (tokens) rows = [['LRN', 'LastName', 'FirstName', 'Token'], ...db.prepare(`SELECT s.lrn, s.last_name, s.first_name, t.code
    FROM voting_tokens t JOIN students s ON s.id = t.student_id WHERE t.source IN ('admin','legacy') AND t.state = 'ACTIVE' AND t.used = 0`)
    .all().map((r) => [r.lrn, r.last_name, r.first_name, r.code])];
  else rows = [['LRN', 'LastName', 'FirstName', 'SchoolEmail', 'Status', 'ConsentAt', 'EmailVerifiedAt', 'Active', 'Blocked', 'HasVoted'], ...db.prepare('SELECT * FROM students ORDER BY last_name').all()
    .map((r) => [r.lrn, r.last_name, r.first_name, r.school_email, r.registration_status, r.consent_at, r.email_verified_at, r.active, r.registration_blocked, r.has_voted])];
  s.audit(req.adminId, tokens ? 'ADMIN_TOKENS_EXPORTED' : 'REGISTRATION_REPORT_EXPORTED');
  res.set('Content-Disposition', `attachment; filename="${tokens ? 'admin-tokens' : 'registration-report'}.csv"`).type('csv').send(csv(rows));
});
module.exports = router;
