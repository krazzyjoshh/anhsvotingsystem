const express = require('express');
const crypto = require('node:crypto');
const db = require('../db');
const election = require('../election');
const s = require('../registration-security');
const mailer = require('../mailer');
const router = express.Router();
const generic = 'Student ID not found or not eligible to vote';
const hash = token => crypto.createHash('sha256').update(token).digest('hex');
function origin() {
  const value = process.env.VOTE_CONFIRMATION_ORIGIN || String(process.env.APP_ORIGIN || '').split(',')[0];
  let url;
  try { url = new URL(value); } catch { throw s.fail(503, 'Configure VOTE_CONFIRMATION_ORIGIN before sending confirmation emails.'); }
  if (url.origin !== value || (url.protocol !== 'https:' && !(url.protocol === 'http:' && ['127.0.0.1','localhost','[::1]'].includes(url.hostname))))
    throw s.fail(503, 'Use an HTTPS confirmation origin, or HTTP on localhost.');
  return url.origin;
}
function eligible(student) {
  if (!student || !student.active || student.registration_blocked || !require('../registration-config').voterEmailAllowed(student.school_email)) throw s.fail(400, generic);
  if (student.has_voted) throw s.fail(409, 'This student has already voted.');
  return student;
}
function current(id) {
  const row = db.prepare('SELECT * FROM vote_email_verifications WHERE id=?').get(String(id || '').slice(0,128));
  if (!row || row.consumed || row.election_id !== election.electionId()) throw s.fail(401, 'Start email verification again.');
  if (row.expires_at <= Date.now()) {
    db.prepare("UPDATE vote_email_verifications SET status='expired' WHERE id=? AND status IN ('pending','confirmed')").run(row.id);
    row.status = 'expired';
  }
  const student = eligible(db.prepare('SELECT * FROM students WHERE id=?').get(row.student_id));
  if (student.school_email !== row.email) throw s.fail(401, 'Start email verification again.');
  return row;
}
async function deliver(student, previous) {
  const now = Date.now(), id = crypto.randomBytes(32).toString('hex'), token = crypto.randomBytes(32).toString('hex');
  const base = origin();
  db.transaction(() => {
    const recent = db.prepare('SELECT created_at FROM vote_email_verifications WHERE student_id=? ORDER BY created_at DESC LIMIT 1').get(student.id);
    if (recent && now - recent.created_at < 60000) throw s.fail(429, 'Please wait 60 seconds before requesting another email.');
    if (previous) current(previous.id);
    db.prepare("UPDATE vote_email_verifications SET status='expired', consumed=1 WHERE student_id=? AND consumed=0").run(student.id);
    db.prepare(`INSERT INTO vote_email_verifications(id,student_id,election_id,email,confirmation_token_hash,status,expires_at,created_at)
      VALUES (?,?,?,?,?,'pending',?,?)`).run(id,student.id,election.electionId(),student.school_email,hash(token),now+600000,now);
  })();
  try { await mailer.sendVoteConfirmation(student.school_email, `${base}/vote/confirm#${token}`); }
  catch (error) { db.prepare("UPDATE vote_email_verifications SET status='expired',consumed=1 WHERE id=?").run(id); throw error; }
  const [local, domain] = student.school_email.split('@');
  return { verificationId:id, maskedEmail:`${local[0]}***@${domain}`, status:'pending', resendAt:now+60000, expiresAt:now+600000 };
}
router.use(s.csrf);
router.post('/start', async (req,res) => {
  s.rateLimit(`vote-id-ip:${req.ip}`,20,600000);
  const id = String(req.body?.studentId || '').trim();
  if (!/^[a-z0-9-]{1,64}$/i.test(id)) throw s.fail(400,generic);
  s.rateLimit(`vote-id:${id}`,5,600000);
  const student = eligible(db.prepare('SELECT * FROM students WHERE lrn=?').get(id));
  res.json(await deliver(student));
});
router.post('/resend', async (req,res) => {
  s.rateLimit(`vote-resend:${req.ip}`,20,600000);
  const row = current(req.body?.verificationId);
  if (row.status !== 'pending' && row.status !== 'expired') throw s.fail(409,'Start email verification again.');
  res.json(await deliver(eligible(db.prepare('SELECT * FROM students WHERE id=?').get(row.student_id)), row));
});
router.post('/status', (req,res) => {
  s.rateLimit(`vote-poll:${req.ip}`,600,600000);
  res.json({ status:current(req.body?.verificationId).status });
});
router.post('/confirm', (req,res) => {
  s.rateLimit(`vote-confirm:${req.ip}`,40,600000);
  const token = String(req.body?.token || '');
  if (!/^[a-f0-9]{64}$/.test(token) || !['yes','no'].includes(req.body?.answer)) throw s.fail(400,'The confirmation link is invalid or expired.');
  const row = db.prepare("SELECT * FROM vote_email_verifications WHERE confirmation_token_hash=? AND status='pending' AND consumed=0 AND expires_at>?").get(hash(token),Date.now());
  if (!row) throw s.fail(400,'The confirmation link is invalid or expired.');
  current(row.id);
  db.transaction(() => {
    const result = db.prepare("UPDATE vote_email_verifications SET status=? WHERE id=? AND status='pending' AND consumed=0 AND expires_at>?")
      .run(req.body.answer === 'yes' ? 'confirmed':'rejected',row.id,Date.now());
    if (!result.changes) throw s.fail(400,'The confirmation link is invalid or expired.');
    if (req.body.answer === 'yes') db.prepare("UPDATE students SET email_verified_at=datetime('now') WHERE id=?").run(row.student_id);
  })();
  res.json({ status:req.body.answer === 'yes' ? 'confirmed':'rejected' });
});
function confirmed(id, studentId) {
  const row = current(id);
  if (row.status !== 'confirmed' || row.student_id !== studentId) throw s.fail(401,'Confirm your email before entering your own voting token.');
  return row;
}
module.exports = { router, confirmed };
