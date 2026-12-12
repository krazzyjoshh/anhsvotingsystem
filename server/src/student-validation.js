const fields = { lrn: 64, last_name: 100, first_name: 100, given_name: 100, grade: 32, section: 100, sex: 16, school_email: 254 };
const required = ['lrn', 'last_name', 'first_name', 'grade', 'section'];
function normalizeGrade(value) {
  const text = String(value ?? '').trim();
  const match = text.match(/^(?:grade|gr\.?|g|year)?\s*(\d{1,2})$/i);
  return match ? `Grade ${Number(match[1])}` : text;
}
function studentError(student, { voterRoll = false } = {}) {
  for (const [field, max] of Object.entries(fields)) {
    const value = student[field];
    if (value != null && typeof value !== 'string') return `${field} must be text.`;
    if (value?.length > max) return `${field} must be at most ${max} characters.`;
  }
  const missing = required.filter((field) => !student[field]?.trim());
  if (missing.length) return `Missing ${missing.join(', ')}.`;
  // Existing elections also accept legacy identifiers; new voter rolls require LRNs.
  if (!/^[a-z0-9-]+$/i.test(student.lrn))
    return voterRoll ? 'LRN must contain exactly 12 digits.' : 'LRN may contain only letters, digits and hyphens.';
  if (!/^Grade (?:[7-9]|1[0-2])$/.test(student.grade)) return 'Select a grade from Grade 7 to Grade 12.';
  if (student.sex && !['Male', 'Female'].includes(student.sex)) return 'Select a valid sex.';
  if ((voterRoll || student.school_email) && !require('./registration-security').validEmail(student.school_email || ''))
    return 'A valid student email is required.';
  return '';
}
module.exports = { fields, normalizeGrade, studentError };
