const crypto = require('node:crypto');
const db = require('./db');
const settings = require('./settings');
const { acceptsOrigin } = require('./request-origin');
const fail = (status, message) => Object.assign(new Error(message), { status });
const normalize = (value) => String(value ?? '').normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase();
const email = (value) => String(value ?? '').trim().toLowerCase();
function validEmail(value) {
  if (typeof value !== 'string' || value.length > 254) return false;
  const parts = value.split('@');
  if (parts.length !== 2) return false;
  const [local, domain] = parts;
  return local.length <= 64 && /^[a-z0-9!#$%&'*+/=?^_`{|}~-]+(?:\.[a-z0-9!#$%&'*+/=?^_`{|}~-]+)*$/i.test(local) &&
    /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i.test(domain);
}
function secret(name) {
  const value = process.env[name];
  if (!value || value.length < 32) throw fail(503, 'Registration security configuration is incomplete. Contact COMELEC.');
  return value;
}
const hmac = (key, value) => crypto.createHmac('sha256', key).update(value).digest('hex');
const tokenHash = (token) => hmac(secret('TOKEN_PEPPER'), token);
// Fixed-length uppercase token + decimal election id is an unambiguous encoding.
const nullifier = (token, electionId) => hmac(secret('NULLIFIER_SECRET'), token + String(electionId));
const otpHash = (id, otp) => hmac(secret('OTP_SECRET'), `${id}:${otp}`);
function allowedEmail(value) {
  const { domain } = require('./registration-config').verification();
  return validEmail(value) && (domain === '*' || value.split('@')[1].toLowerCase() === domain);
}
const modern = () => settings.get('voting_protocol') === 'receipt-v2';
function writable() {
  if (!modern()) throw fail(409, 'Self-registration will be available for the next election. Contact COMELEC for this election.');
  if (settings.get('registration_open') !== '1' || settings.get('status') === 'closed' || settings.get('publishing') === '1')
    throw fail(403, 'Registration is currently closed.');
}
function rateLimit(key, limit, period = 3600000) {
  const digest = hmac(secret('OTP_SECRET'), key);
  const now = Date.now();
  const row = db.prepare(`INSERT INTO registration_limits(key, window_start, count) VALUES (?, ?, 1)
    ON CONFLICT(key) DO UPDATE SET count = CASE WHEN window_start <= ? THEN 1 ELSE count + 1 END,
      window_start = CASE WHEN window_start <= ? THEN excluded.window_start ELSE window_start END
    RETURNING count`).get(digest, now, now - period, now - period);
  if (row.count > limit) throw fail(429, 'Too many requests. Please try again later.');
  db.prepare('DELETE FROM registration_limits WHERE window_start < ?').run(now - 86400000);
}
function audit(actor, action, subjectId = null) {
  // Deliberate fixed vocabulary: no payloads, emails, credentials, choices or signatures.
  db.prepare('INSERT INTO admin_audit(actor, action, subject_id) VALUES (?, ?, ?)').run(String(actor), action, subjectId);
}
// JSON + custom header blocks cross-site form submissions; CORS is never enabled.
function csrf(req, res, next) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  const json = req.is('application/json') || req.method === 'DELETE' && /^application\/json(?:;|$)/i.test(req.get('Content-Type') || '');
  if (!json || req.get('X-ANHS-Request') !== '1') return res.status(403).json({ error: 'Invalid request origin.' });
  if (!acceptsOrigin(req))
    return res.status(403).json({ error: 'Invalid request origin.' });
  next();
}
function issue(student, source = 'self') {
  student = db.prepare('SELECT * FROM students WHERE id = ?').get(student.id);
  if (!student || !student.active || student.registration_blocked) throw fail(409, 'This student cannot receive a new token. Contact COMELEC.');
  const live = db.prepare("SELECT * FROM voting_tokens WHERE student_id = ? AND (state = 'VOTING' OR used = 1)").get(student.id);
  if (live || student.has_voted) throw fail(409, 'This student cannot receive a new token. Contact COMELEC.');
  db.prepare("UPDATE voting_tokens SET state = 'REVOKED' WHERE student_id = ? AND state = 'ACTIVE'").run(student.id);
  db.prepare('DELETE FROM voter_sessions WHERE token_id IN (SELECT id FROM voting_tokens WHERE student_id = ?)').run(student.id);
  const plain = crypto.randomBytes(16).toString('hex').toUpperCase();
  // The legacy NOT NULL code column gets a non-credential marker for private tokens.
  db.prepare('INSERT INTO voting_tokens(code, token_hash, student_id, grade, source) VALUES (?, ?, ?, ?, ?)')
    .run(source === 'admin' ? plain : `private:${crypto.randomUUID()}`, tokenHash(plain), student.id, student.grade, source);
  db.prepare("UPDATE students SET registration_status = 'VERIFIED', verified_at = datetime('now') WHERE id = ?").run(student.id);
  db.prepare('UPDATE registration_challenges SET consumed = 1 WHERE student_id = ?').run(student.id);
  db.prepare("UPDATE vote_email_verifications SET consumed=1,status='expired' WHERE student_id=? AND consumed=0").run(student.id);
  return plain;
}
module.exports = { fail, normalize, email, validEmail, allowedEmail, secret, tokenHash, nullifier, otpHash, modern, writable, rateLimit, audit, csrf, issue };
