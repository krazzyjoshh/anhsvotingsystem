const fs = require("node:fs");
const path = require("node:path");

function migrate(db, apply = true) {
  const exists = db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'schema_migrations'").get();
  const done = new Set(exists ? db.prepare("SELECT version FROM schema_migrations").all().map((r) => r.version) : []);
  const directory = path.join(__dirname, "../migrations");
  const pending = fs.readdirSync(directory).filter((f) => /^\d+.*\.sql$/.test(f) && !done.has(f)).sort();
  if (!pending.length) return;
  if (!apply) throw new Error("Database migration required. Back up the database and run the explicit migrate command before starting the app.");
  db.exec("PRAGMA journal_mode = WAL;");
  db.exec("BEGIN IMMEDIATE");
  try {
    const tokensExist = db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='voting_tokens'").get();
    if (tokensExist && !done.has("001-student-accounts.sql") && db.prepare("SELECT student_id FROM voting_tokens WHERE student_id IS NOT NULL GROUP BY student_id HAVING COUNT(*) > 1 LIMIT 1").get()) {
        throw new Error("Duplicate student voting tokens found. Reconcile them against receipts on a backup copy before migrating; no records were removed.");
    }
    require("./schema").initialize(db);
    db.exec("CREATE TABLE IF NOT EXISTS schema_migrations (version TEXT PRIMARY KEY, applied_at TEXT NOT NULL DEFAULT (datetime('now')))");
    for (const version of pending) {
      db.exec(fs.readFileSync(path.join(directory, version), "utf8"));
      db.prepare("INSERT INTO schema_migrations(version) VALUES (?)").run(version);
    }
    if (db.prepare("PRAGMA foreign_key_check").all().length) throw new Error("Migration failed foreign-key validation.");
    db.exec("COMMIT");
  } catch (error) { db.exec("ROLLBACK"); throw error; }
}

module.exports = { migrate };
