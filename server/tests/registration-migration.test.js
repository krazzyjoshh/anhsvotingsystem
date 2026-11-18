const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs"), os = require("node:os"), path = require("node:path");
const { DatabaseSync } = require("node:sqlite");
const { spawnSync } = require("node:child_process");
const crypto = require("node:crypto");
const { migrate } = require("../src/migrations");
function legacy() {
  const db = new DatabaseSync(":memory:");
  db.exec(`PRAGMA foreign_keys=ON;
    CREATE TABLE students(id INTEGER PRIMARY KEY, approved_placeholder TEXT);
    CREATE TABLE voting_tokens(id INTEGER PRIMARY KEY, student_id INTEGER);
    CREATE TABLE settings(key TEXT PRIMARY KEY, value TEXT);
    CREATE TABLE positions(id INTEGER PRIMARY KEY);
    INSERT INTO students VALUES(1,'preserved'); INSERT INTO voting_tokens VALUES(9,1);
    INSERT INTO settings VALUES('election_id','100');`);
  return db;
}
test("additive migration preserves legacy identities and policy and is repeatable", () => {
  const db = legacy();
  try {
    migrate(db); migrate(db);
    assert.equal(db.prepare("SELECT approved_placeholder FROM students WHERE id=1").get().approved_placeholder, "preserved");
    assert.equal(db.prepare("SELECT id FROM voting_tokens").get().id, 9);
    assert.equal(db.prepare("SELECT value FROM settings WHERE key='voting_access'").get().value, "legacy");
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM schema_migrations").get().n, 1);
    assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(), []);
  } finally { db.close(); }
});
test("duplicate legacy tokens abort migration atomically without removing records", () => {
  const db = legacy();
  try {
    db.exec("INSERT INTO voting_tokens VALUES(10,1)");
    assert.throws(() => migrate(db), /Duplicate student/);
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM voting_tokens").get().n, 2);
    assert.ok(!db.prepare("PRAGMA table_info(students)").all().some((c) => c.name === "approved_email"));
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE name='schema_migrations'").get().n, 0);
  } finally { db.close(); }
});
test("production refuses pending migrations without applying them", () => {
  const db = legacy();
  try { assert.throws(() => migrate(db, false), /migration required/); assert.ok(!db.prepare("PRAGMA table_info(students)").all().some((c) => c.name === "approved_email")); }
  finally { db.close(); }
});
test("explicit migration and backup commands preserve a consistent database", (t) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "anhs-migration-cli-"));
  t.after(() => { for (const file of fs.readdirSync(directory)) fs.unlinkSync(path.join(directory, file)); fs.rmdirSync(directory); });
  const file = path.join(directory, "data.sqlite"), copy = path.join(directory, "backup.sqlite");
  const invoke = (script, args) => spawnSync(process.execPath, [path.join(__dirname, "../scripts", script), ...args], { encoding: "utf8", env: { ...process.env, NODE_ENV: "production" } });
  assert.notEqual(invoke("migrate.js", ["--db", file]).status, 0);
  let result = invoke("migrate.js", ["--db", file, "--create"]); assert.equal(result.status, 0, result.stderr);
  const db = new DatabaseSync(file); db.exec("PRAGMA journal_mode=WAL; INSERT INTO settings(key,value) VALUES('audit_marker','preserved')");
  try { result = invoke("backup.js", ["--db", file, "--out", copy]); assert.equal(result.status, 0, result.stderr); }
  finally { db.close(); }
  const saved = new DatabaseSync(copy, { readOnly: true });
  try { assert.equal(saved.prepare("SELECT value FROM settings WHERE key='audit_marker'").get().value, "preserved"); }
  finally { saved.close(); }
  assert.notEqual(invoke("backup.js", ["--db", file, "--out", copy]).status, 0);
  result = invoke("migrate.js", ["--db", file]); assert.equal(result.status, 0, result.stderr);
});

test("application startup cannot create or migrate a database, including with a legacy override", (t) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "anhs-no-startup-migration-"));
  t.after(() => { for (const file of fs.readdirSync(directory)) fs.unlinkSync(path.join(directory, file)); fs.rmdirSync(directory); });
  const file = path.join(directory, "legacy.sqlite");
  const boot = () => spawnSync(process.execPath, ["-e", "require(process.argv[1])", require.resolve("../src/db")], {
    encoding: "utf8", env: { ...process.env, DB_PATH: file, NODE_ENV: "production", RUN_MIGRATIONS: "true" },
  });
  assert.notEqual(boot().status, 0); assert.equal(fs.existsSync(file), false);
  const original = new DatabaseSync(file); original.exec("CREATE TABLE marker(value TEXT); INSERT INTO marker VALUES('preserved')"); original.close();
  const digest = () => crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");
  const before = digest(); assert.notEqual(boot().status, 0); assert.equal(digest(), before);
  const check = new DatabaseSync(file, { readOnly: true });
  try { assert.deepEqual(check.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map((r) => r.name), ["marker"]); }
  finally { check.close(); }
});
