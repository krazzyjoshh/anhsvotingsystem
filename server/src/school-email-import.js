const { parse } = require('csv-parse/sync');
const db = require('./db');
const settings = require('./settings');
const security = require('./registration-security');
const config = require('./registration-config');
function inspect(csv, { legacy=false } = {}) {
  if (typeof csv !== 'string' || !csv.trim()) throw security.fail(400, 'Choose a CSV with LRN,SchoolEmail columns.');
  if (legacy && settings.get('registration_open') === '1') throw security.fail(409,'Close registration before completing school emails.');
  if (settings.get('publishing') === '1') throw security.fail(409,'Wait for publishing to finish before completing school emails.');
  if (legacy && !config.validEmailDomain(config.verification().domain)) throw security.fail(400, 'Save the allowed email providers in Registration settings first.');
  let rows;
  try { rows = parse(csv, { bom: true, skip_empty_lines: true, trim: true }); }
  catch { throw security.fail(400, 'The school email CSV is malformed.'); }
  const headers = rows.shift()?.map(value => value.toLowerCase().replace(/[ _-]/g, ''));
  if (headers?.length !== 2 || !headers.includes('lrn') || !headers.includes('schoolemail'))
    throw security.fail(400, 'Only LRN and SchoolEmail columns are accepted. Names and ballot data cannot be changed here.');
  if (!rows.length || rows.length > 20000) throw security.fail(400, 'Include between 1 and 20,000 school email rows.');
  const seenLrn = new Set(), seenEmail = new Set(), additions = [];
  let unchanged = 0;
  for (let index = 0; index < rows.length; index++) {
    const lrn = rows[index][headers.indexOf('lrn')], email = security.email(rows[index][headers.indexOf('schoolemail')]);
    const invalid = message => { throw security.fail(400, `Row ${index + 2}: ${message}`); };
    if (!(legacy ? /^\d{12}$/ : /^[a-z0-9-]{1,64}$/i).test(lrn || '') || !(legacy ? security.allowedEmail(email) : config.voterEmailAllowed(email))) invalid('Use an existing Student ID and an email allowed by the email settings.');
    if (seenLrn.has(lrn) || seenEmail.has(email)) invalid('Duplicate LRN or email in the CSV.');
    seenLrn.add(lrn); seenEmail.add(email);
    const student = db.prepare('SELECT id, school_email, has_voted FROM students WHERE lrn = ?').get(lrn);
    if (!student) invalid('LRN is not in the official voter roll.');
    if (security.email(student.school_email) === email) { unchanged++; continue; }
    if (student.school_email?.trim()) throw security.fail(409, `Row ${index + 2}: an existing email cannot be replaced.`);
    if (student.has_voted) throw security.fail(409, `Row ${index + 2}: a completed voter record cannot be changed.`);
    if (db.prepare('SELECT id FROM students WHERE lower(trim(school_email)) = ? AND id != ?').get(email, student.id))
      throw security.fail(409, `Row ${index + 2}: the email already belongs to another student.`);
    additions.push({ studentId: student.id, email });
  }
  return { additions, unchanged, total: rows.length };
}
function complete(csv, actor, options) {
  // Revalidate inside the same write transaction; no preview trust or partial import.
  return db.transaction(() => {
    const result = inspect(csv,options);
    const update = db.prepare("UPDATE students SET school_email = ? WHERE id = ? AND trim(school_email) = '' AND has_voted = 0");
    for (const { studentId, email } of result.additions) {
      if (update.run(email, studentId).changes !== 1) throw security.fail(409, 'A student record changed. Preview the CSV again.');
      security.audit(actor, 'SCHOOL_EMAIL_COMPLETED', studentId);
    }
    return { added: result.additions.length, unchanged: result.unchanged, total: result.total };
  })();
}
module.exports = { inspect, complete };
