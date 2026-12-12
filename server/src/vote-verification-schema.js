// Additive and idempotent; retain LRN/names/email aliases and existing election data.
module.exports = db => {
  const add = (table, name, definition) => {
    if (!db.prepare(`PRAGMA table_info(${table})`).all().some(c => c.name === name))
      db.exec(`ALTER TABLE ${table} ADD COLUMN ${name} ${definition}`);
  };
  db.transaction(() => {
    add('students', 'email_verified_at', 'TEXT');
    add('students', 'created_at', 'TEXT');
    add('voter_sessions', 'email_confirmed', 'INTEGER NOT NULL DEFAULT 0');
    db.exec(`UPDATE students SET created_at = datetime('now') WHERE created_at IS NULL;
      CREATE TRIGGER IF NOT EXISTS students_created_at AFTER INSERT ON students
      WHEN NEW.created_at IS NULL BEGIN UPDATE students SET created_at=datetime('now') WHERE id=NEW.id; END;
      CREATE TABLE IF NOT EXISTS vote_email_verifications (
        id TEXT PRIMARY KEY, student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
        election_id INTEGER NOT NULL, email TEXT NOT NULL, confirmation_token_hash TEXT NOT NULL UNIQUE,
        status TEXT NOT NULL CHECK(status IN ('pending','confirmed','rejected','expired')),
        expires_at INTEGER NOT NULL, created_at INTEGER NOT NULL, consumed INTEGER NOT NULL DEFAULT 0
      );
      CREATE INDEX IF NOT EXISTS vote_email_student ON vote_email_verifications(student_id, created_at);`);
    // Retained for existing administrator configuration/reset operations.
    db.exec('CREATE TABLE IF NOT EXISTS registration_oauth_states (nonce TEXT PRIMARY KEY, expires_at INTEGER NOT NULL)');
  })();
};
