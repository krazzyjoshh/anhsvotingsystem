const fs = require("node:fs");
const path = require("node:path");

function migrate(db, apply = true) {
  const exists = db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'schema_migrations'").get();
  const done = new Set(exists ? db.prepare("SELECT version FROM schema_migrations").all().map((r) => r.version) : []);
  const directory = path.join(__dirname, "../migrations");
  for (const version of fs.readdirSync(directory).filter((f) => /^\d+.*\.sql$/.test(f)).sort()) {
    if (done.has(version)) continue;
    if (!apply) throw new Error("Database migration required. Back up the database and run the migrate command before starting production.");
    db.exec("BEGIN IMMEDIATE");
    try {
      if (version === "001-student-accounts.sql" && db.prepare("SELECT student_id FROM voting_tokens WHERE student_id IS NOT NULL GROUP BY student_id HAVING COUNT(*) > 1 LIMIT 1").get()) {
        throw new Error("Duplicate student voting tokens found. Reconcile them against receipts on a backup copy before migrating; no records were removed.");
      }
      db.exec("CREATE TABLE IF NOT EXISTS schema_migrations (version TEXT PRIMARY KEY, applied_at TEXT NOT NULL DEFAULT (datetime('now')))");
      db.exec(fs.readFileSync(path.join(directory, version), "utf8"));
      if (db.prepare("PRAGMA foreign_key_check").all().length) throw new Error("Migration failed foreign-key validation.");
      db.prepare("INSERT INTO schema_migrations(version) VALUES (?)").run(version);
      db.exec("COMMIT");
    } catch (error) { db.exec("ROLLBACK"); throw error; }
  }
}

module.exports = { migrate };
