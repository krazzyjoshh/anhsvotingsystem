// Additive migration: legacy codes, receipts, accounts and elections are preserved.
module.exports = function migrate(db) {
  db.transaction(() => {
    const add = (table, columns) => {
      const existing = new Set(db.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name));
      for (const [name, definition] of columns) if (!existing.has(name)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${name} ${definition}`);
    };
    add('students', [ ['school_email', "TEXT NOT NULL DEFAULT ''"], ['registration_status', "TEXT NOT NULL DEFAULT 'NOT_REGISTERED'"],
      ['consent_at', 'TEXT'], ['consent_version', 'TEXT'], ['verified_at', 'TEXT'], ['registration_blocked', 'INTEGER NOT NULL DEFAULT 0'] ]);
    add('voting_tokens', [ ['token_hash', 'TEXT'], ['source', "TEXT NOT NULL DEFAULT 'legacy'"],
      ['state', "TEXT NOT NULL DEFAULT 'ACTIVE'"], ['lock_until', 'INTEGER NOT NULL DEFAULT 0'], ['lock_owner', 'TEXT'], ['retry_count', 'INTEGER NOT NULL DEFAULT 0'] ]);
    db.exec(`
      CREATE UNIQUE INDEX IF NOT EXISTS token_hash_unique ON voting_tokens(token_hash) WHERE token_hash IS NOT NULL;
      CREATE UNIQUE INDEX IF NOT EXISTS personal_token_per_student ON voting_tokens(student_id)
        WHERE source != 'legacy' AND state IN ('ACTIVE', 'VOTING');
      CREATE INDEX IF NOT EXISTS school_email_lookup ON students(school_email COLLATE NOCASE);
      CREATE TABLE IF NOT EXISTS registration_challenges (
        id TEXT PRIMARY KEY, student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
        election_id INTEGER NOT NULL, purpose TEXT NOT NULL, email TEXT NOT NULL,
        otp_hash TEXT NOT NULL, expires_at INTEGER NOT NULL, attempts INTEGER NOT NULL DEFAULT 0,
        sent_at INTEGER NOT NULL, consumed INTEGER NOT NULL DEFAULT 0,
        UNIQUE(student_id, election_id)
      );
      CREATE TABLE IF NOT EXISTS registration_limits (key TEXT PRIMARY KEY, window_start INTEGER NOT NULL, count INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS admin_audit (
        id INTEGER PRIMARY KEY, actor TEXT NOT NULL, action TEXT NOT NULL, subject_id INTEGER,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
      -- No student/token/session foreign keys, identity or ballot choices here.
      CREATE TABLE IF NOT EXISTS private_vote_submissions (
        election_id INTEGER NOT NULL, nullifier TEXT NOT NULL, signature TEXT NOT NULL,
        last_valid_block_height INTEGER NOT NULL, ballot_digest TEXT NOT NULL,
        state TEXT NOT NULL DEFAULT 'prepared', created_at TEXT NOT NULL DEFAULT (datetime('now')),
        PRIMARY KEY(election_id, nullifier)
      );
    `);
    // Only run participation backfill once; never overwrite a later revocation.
    if (!db.prepare("SELECT 1 FROM settings WHERE key = 'registration_schema_v1'").get()) {
      db.exec(`UPDATE students SET registration_status = 'VERIFIED' WHERE id IN (SELECT student_id FROM voting_tokens);
        UPDATE students SET registration_status = 'VOTED' WHERE has_voted = 1;
        UPDATE voting_tokens SET state = 'USED' WHERE used = 1;
        INSERT INTO settings(key,value) VALUES ('registration_schema_v1','1');`);
    }
  })();
};
