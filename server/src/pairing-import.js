const crypto = require("node:crypto");
const { parse } = require("csv-parse/sync");
const { email, validEmail } = require("./registration-validation");
const sha = (value) => crypto.createHash("sha256").update(value).digest("hex");
const fail = (message) => Object.assign(new Error(message), { status: 409 });
const key = (value) => String(value || "").trim().toLowerCase().replace(/[^a-z0-9]/g, "");
const lrnNames = new Set(["lrn", "studentid", "learnerreferencenumber"]);
const emailNames = new Set(["email", "emailaddress", "approvedemail", "schoolemail"]);

function decode(buffer) {
  if (Buffer.byteLength(buffer) > 5 * 1024 * 1024) throw fail("The pairings CSV exceeds 5 MB.");
  if (!Buffer.isBuffer(buffer)) return String(buffer);
  try {
    const encoding = buffer[0] === 255 && buffer[1] === 254 ? "utf-16le" : buffer[0] === 254 && buffer[1] === 255 ? "utf-16be" : "utf-8";
    return new TextDecoder(encoding, { fatal: true }).decode(buffer);
  } catch { throw fail("Use a valid UTF-8 or UTF-16 CSV file."); }
}
function rows(buffer) {
  const text = decode(buffer), candidates = [];
  for (const delimiter of [",", ";", "\t", "|"]) {
    try {
      const parsed = parse(text, { delimiter, bom: true, skip_empty_lines: true, trim: true });
      const headers = (parsed[0] || []).map(key);
      const lrn = headers.map((h, i) => lrnNames.has(h) ? i : -1).filter((i) => i >= 0);
      const address = headers.map((h, i) => emailNames.has(h) ? i : -1).filter((i) => i >= 0);
      if (lrn.length === 1 && address.length === 1) candidates.push({ parsed, lrn: lrn[0], address: address[0] });
    } catch { /* Never expose CSV values in parser errors. */ }
  }
  if (candidates.length !== 1) throw fail("The CSV must have exactly one LRN column and one approved-email column, with unambiguous headers and separators.");
  const { parsed, lrn, address } = candidates[0];
  return parsed.slice(1).filter((row) => row.some((cell) => String(cell).trim())).map((row, index) => ({
    row: index + 2,
    lrn: String(row[lrn] || "").trim().replace(/^="(\d+)"$/, "$1").replace(/^'(\d+)$/, "$1").replace(/[\s-]/g, ""),
    email: email(row[address]),
  }));
}
function rosterHash(db) {
  return sha(JSON.stringify({
    students: db.prepare("SELECT id, lrn, active, approved_email FROM students ORDER BY id").all(),
    accounts: db.prepare("SELECT student_id, email, verified_at FROM student_accounts ORDER BY student_id").all(),
  }));
}
function inspect(db, buffer) {
  const input = rows(buffer);
  const students = db.prepare("SELECT id, lrn, active, approved_email FROM students").all();
  const accounts = new Map(db.prepare("SELECT student_id, email FROM student_accounts").all().map((r) => [r.student_id, r.email]));
  const byLrn = new Map(students.map((r) => [r.lrn, r]));
  const byEmail = new Map(students.filter((r) => r.approved_email).map((r) => [email(r.approved_email), r.id]));
  const frequencies = (field) => input.reduce((map, row) => { if (row[field]) map.set(row[field], (map.get(row[field]) || 0) + 1); return map; }, new Map());
  const lrns = frequencies("lrn"), emails = frequencies("email");
  const counts = { totalRows: input.length, validRows: 0, duplicateLrnRows: 0, duplicateEmailRows: 0, invalidEmails: 0,
    missingLrns: 0, invalidLrns: 0, unknownLrns: 0, inactiveStudents: 0, assignedEmailConflicts: 0, registeredEmailChanges: 0, updates: 0, unchanged: 0 };
  const valid = [], samples = [];
  for (const row of input) {
    const student = byLrn.get(row.lrn), issues = [];
    const mark = (condition, name) => { if (condition) { counts[name]++; issues.push(name); } };
    mark(!row.lrn, "missingLrns");
    mark(!!row.lrn && !/^\d{12}$/.test(row.lrn), "invalidLrns");
    mark(!validEmail(row.email), "invalidEmails");
    mark((lrns.get(row.lrn) || 0) > 1, "duplicateLrnRows");
    mark((emails.get(row.email) || 0) > 1, "duplicateEmailRows");
    mark(/^\d{12}$/.test(row.lrn) && !student, "unknownLrns");
    mark(!!student && !student.active, "inactiveStudents");
    mark(!!student && byEmail.has(row.email) && byEmail.get(row.email) !== student.id, "assignedEmailConflicts");
    mark(!!student && accounts.has(student.id) && email(accounts.get(student.id)) !== row.email, "registeredEmailChanges");
    if (!issues.length) {
      counts.validRows++; valid.push({ ...row, studentId: student.id });
      if (email(student.approved_email) === row.email) counts.unchanged++; else counts.updates++;
    }
    if (samples.length < 5) samples.push({ row: row.row, lrn: row.lrn ? "********" + row.lrn.slice(-4) : "missing", email: row.email ? row.email[0] + "***@***" : "missing", issues });
  }
  const setting = (name) => db.prepare("SELECT value FROM settings WHERE key = ?").get(name)?.value || "";
  const context = { electionId: setting("election_id"), status: setting("status"), opening: setting("opening"), publishing: setting("publishing") };
  const boundaryAllowed = context.status !== "open" && context.opening !== "1" && context.publishing !== "1";
  const report = { counts, samples, context, csvSha256: sha(buffer), rosterSha256: rosterHash(db),
    canImport: boundaryAllowed && counts.totalRows > 0 && counts.validRows === counts.totalRows };
  report.approvalSha256 = sha(JSON.stringify(report));
  return { report, valid };
}
function apply(db, buffer, { approvalSha256, backupDb, actor }) {
  if (!backupDb || typeof actor !== "string" || !actor.trim() || actor.length > 100) throw fail("A verified backup and an operator identity are required.");
  const integrity = backupDb.prepare("PRAGMA integrity_check").get().integrity_check;
  if (integrity !== "ok" || backupDb.prepare("PRAGMA foreign_key_check").all().length) throw fail("Backup integrity/foreign-key validation failed.");
  const backupHash = rosterHash(backupDb);
  return db.transaction(() => {
    const { report, valid } = inspect(db, buffer);
    if (report.approvalSha256 !== approvalSha256) throw fail("The CSV or roster changed after dry-run approval. Generate and approve a fresh report.");
    if (!report.canImport) throw fail("The dry-run contains blocked rows or an election operation is active. No rows were imported.");
    if (backupHash !== report.rosterSha256) throw fail("The backup does not match the current roster/account state. Take a fresh backup.");
    const update = db.prepare("UPDATE students SET approved_email = ? WHERE id = ?");
    for (const row of valid) update.run(row.email, row.studentId);
    db.prepare("INSERT INTO pairing_imports(csv_sha256, approved_report_sha256, imported_count, updated_count, actor, created_at) VALUES (?, ?, ?, ?, ?, ?)")
      .run(report.csvSha256, report.approvalSha256, valid.length, report.counts.updates, actor.trim(), Date.now());
    return { importedRows: valid.length, updatedRows: report.counts.updates, unchangedRows: report.counts.unchanged, csvSha256: report.csvSha256 };
  })();
}
module.exports = { inspect, apply, rosterHash };
