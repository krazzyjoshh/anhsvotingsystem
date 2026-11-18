const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs"), os = require("node:os"), path = require("node:path");
const { backup } = require("node:sqlite");
const { spawnSync } = require("node:child_process");
const { openDatabase } = require("../src/database");
const { migrate } = require("../src/migrations");
const importer = require("../src/pairing-import");
const header = "lrn,approved_email\n";
function fixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "anhs-pairings-"));
  const file = path.join(dir, "data.sqlite"), db = openDatabase(file, { create: true }), copies = [];
  migrate(db);
  for (let i = 1; i <= 5; i++) db.prepare("INSERT INTO students(id,lrn,first_name,last_name,grade,section,active) VALUES(?,?,'Local','Student','Grade 7','A',?)").run(i, String(i).padStart(12, "0"), i === 5 ? 0 : 1);
  db.exec("UPDATE students SET approved_email='registered@example.invalid' WHERE id=3; INSERT INTO student_accounts(student_id,email,password_hash,verified_at,created_at) VALUES(3,'registered@example.invalid','test-placeholder',1,1); INSERT INTO settings(key,value) VALUES('status','pending');");
  t.after(() => { for (const copy of copies) copy.close(); db.close(); for (const name of fs.readdirSync(dir)) fs.unlinkSync(path.join(dir, name)); fs.rmdirSync(dir); });
  return { db, file, dir, async snapshot() { const name = path.join(dir, `backup-${copies.length}.sqlite`); await backup(db, name); fs.chmodSync(name, 0o600); const copy = openDatabase(name, { readOnly: true }); copies.push(copy); return { db: copy, file: name }; } };
}
test("pairing dry-run reports every required category without exposing full records", (t) => {
  const { db } = fixture(t);
  const csv = header + "000000000001,first@example.invalid\n000000000001,second@example.invalid\n000000000002,shared@example.invalid\n000000000004,SHARED@EXAMPLE.INVALID\n,missing@example.invalid\n000000000004,invalid-email\n999999999999,unknown@example.invalid\nshort,other@example.invalid";
  const { report } = importer.inspect(db, csv);
  assert.equal(report.counts.totalRows, 8); assert.equal(report.counts.validRows, 0);
  // Both members of each duplicated LRN group are blocked: 0001 and 0004.
  for (const [name, count] of Object.entries({ duplicateLrnRows: 4, duplicateEmailRows: 2, invalidEmails: 1, missingLrns: 1, invalidLrns: 1, unknownLrns: 1 })) assert.equal(report.counts[name], count);
  assert.equal(report.canImport, false);
  const output = JSON.stringify(report); assert.ok(!output.includes("000000000001")); assert.ok(!output.includes("first@example.invalid"));
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM pairing_imports").get().n, 0);
});
test("pairing import updates existing email bindings only, in one transaction", async (t) => {
  const f = fixture(t), csv = header + "000000000001,FIRST@EXAMPLE.INVALID\n000000000002,second@example.invalid\n000000000003,registered@example.invalid";
  const before = f.db.prepare("SELECT id,lrn,first_name,last_name,active,has_voted FROM students ORDER BY id").all();
  const { report } = importer.inspect(f.db, csv), saved = await f.snapshot(); assert.equal(report.canImport, true);
  const result = importer.apply(f.db, csv, { approvalSha256: report.approvalSha256, backupDb: saved.db, actor: "isolated-test" });
  assert.equal(result.importedRows, 3); assert.equal(result.updatedRows, 2); assert.equal(result.unchangedRows, 1);
  assert.deepEqual(f.db.prepare("SELECT id,lrn,first_name,last_name,active,has_voted FROM students ORDER BY id").all(), before);
  assert.equal(f.db.prepare("SELECT approved_email FROM students WHERE id=1").get().approved_email, "first@example.invalid");
  assert.equal(f.db.prepare("SELECT COUNT(*) AS n FROM pairing_imports").get().n, 1);
});
test("pairing conflicts and inactive or registered students are reported before import", (t) => {
  const { db } = fixture(t);
  const { report } = importer.inspect(db, header + "000000000001,registered@example.invalid\n000000000003,changed@example.invalid\n000000000005,inactive@example.invalid");
  assert.equal(report.counts.assignedEmailConflicts, 1); assert.equal(report.counts.registeredEmailChanges, 1); assert.equal(report.counts.inactiveStudents, 1); assert.equal(report.canImport, false);
});
test("pairing approval cannot be reused for changed input, a changed roster, or an old backup", async (t) => {
  const f = fixture(t), csv = header + "000000000001,first@example.invalid";
  const report = importer.inspect(f.db, csv).report, saved = await f.snapshot();
  const options = { approvalSha256: report.approvalSha256, backupDb: saved.db, actor: "isolated-test" };
  assert.throws(() => importer.apply(f.db, csv.replace("first@", "changed@"), options), /changed after dry-run/);
  f.db.prepare("UPDATE students SET active=0 WHERE id=2").run();
  assert.throws(() => importer.apply(f.db, csv, options), /changed after dry-run/);
  const next = importer.inspect(f.db, csv).report;
  assert.throws(() => importer.apply(f.db, csv, { ...options, approvalSha256: next.approvalSha256 }), /backup does not match/);
  assert.equal(f.db.prepare("SELECT approved_email FROM students WHERE id=1").get().approved_email, null);
});
test("pairing import rolls back all rows if an SQL update fails", async (t) => {
  const f = fixture(t), csv = header + "000000000001,first@example.invalid\n000000000002,second@example.invalid";
  f.db.exec("CREATE TRIGGER reject_second BEFORE UPDATE OF approved_email ON students WHEN NEW.id=2 BEGIN SELECT RAISE(ABORT,'test rejection'); END;");
  const report = importer.inspect(f.db, csv).report, saved = await f.snapshot();
  assert.throws(() => importer.apply(f.db, csv, { approvalSha256: report.approvalSha256, backupDb: saved.db, actor: "isolated-test" }));
  assert.equal(f.db.prepare("SELECT approved_email FROM students WHERE id=1").get().approved_email, null);
  assert.equal(f.db.prepare("SELECT COUNT(*) AS n FROM pairing_imports").get().n, 0);
});
test("an open election blocks pairing writes, while dry-run still reports counts", async (t) => {
  const f = fixture(t), csv = header + "000000000001,first@example.invalid";
  f.db.prepare("UPDATE settings SET value='open' WHERE key='status'").run();
  const report = importer.inspect(f.db, csv).report, saved = await f.snapshot(); assert.equal(report.canImport, false);
  assert.throws(() => importer.apply(f.db, csv, { approvalSha256: report.approvalSha256, backupDb: saved.db, actor: "isolated-test" }), /blocked rows or an election operation/);
});
test("the pairing CLI defaults to dry-run and requires approval plus a separate fresh backup", async (t) => {
  const f = fixture(t), csv = path.join(f.dir, "approved.csv"); fs.writeFileSync(csv, header + "000000000001,first@example.invalid");
  const run = (extra) => spawnSync(process.execPath, [path.join(__dirname, "../scripts/import-pairings.js"), "--db", f.file, "--csv", csv, ...extra], { encoding: "utf8" });
  const dry = run([]); assert.equal(dry.status, 0, dry.stderr); const report = JSON.parse(dry.stdout); assert.equal(report.dryRun, true);
  assert.ok(!dry.stdout.includes("first@example.invalid")); assert.equal(f.db.prepare("SELECT approved_email FROM students WHERE id=1").get().approved_email, null);
  assert.notEqual(run(["--apply"]).status, 0);
  const saved = await f.snapshot();
  const applied = run(["--apply", "--approve-report", report.approvalSha256, "--backup", saved.file]); assert.equal(applied.status, 0, applied.stderr);
  assert.equal(JSON.parse(applied.stdout).updatedRows, 1);
});
test("ambiguous or malformed CSV is rejected without printing parser input", (t) => {
  const { db } = fixture(t);
  for (const csv of ["lrn,lrn,email\n000000000001,000000000001,a@example.invalid", 'lrn,email\n000000000001,"private-unclosed']) assert.throws(() => importer.inspect(db, csv), /unambiguous headers and separators/);
  const utf16 = Buffer.concat([Buffer.from([255, 254]), Buffer.from("LRN;School Email\n000000000001;FIRST@EXAMPLE.INVALID", "utf16le")]);
  assert.equal(importer.inspect(db, utf16).report.counts.validRows, 1);
});
