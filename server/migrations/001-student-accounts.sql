-- Additive: existing codes, sessions, election settings and receipts are preserved.
ALTER TABLE students ADD COLUMN approved_email TEXT COLLATE NOCASE;
CREATE UNIQUE INDEX students_approved_email ON students(approved_email) WHERE approved_email IS NOT NULL;

CREATE TABLE student_accounts (
  id INTEGER PRIMARY KEY,
  student_id INTEGER NOT NULL UNIQUE REFERENCES students(id),
  email TEXT NOT NULL COLLATE NOCASE UNIQUE,
  password_hash TEXT NOT NULL,
  verified_at INTEGER,
  created_at INTEGER NOT NULL
);
CREATE TABLE email_confirmations (
  id INTEGER PRIMARY KEY,
  account_id INTEGER NOT NULL REFERENCES student_accounts(id),
  token_hash TEXT NOT NULL UNIQUE,
  expires_at INTEGER NOT NULL,
  consumed_at INTEGER
);
CREATE INDEX email_confirmations_account ON email_confirmations(account_id);

CREATE TABLE voting_credentials (
  id INTEGER PRIMARY KEY,
  student_id INTEGER NOT NULL REFERENCES students(id),
  election_id INTEGER NOT NULL,
  code_hash TEXT NOT NULL UNIQUE,
  chain_hash TEXT NOT NULL UNIQUE,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  used_at INTEGER,
  delivery_status TEXT NOT NULL DEFAULT 'pending' CHECK(delivery_status IN ('pending', 'sent', 'failed')),
  UNIQUE(student_id, election_id)
);
CREATE TABLE credential_sessions (
  token_id INTEGER PRIMARY KEY REFERENCES voting_credentials(id),
  session_id TEXT NOT NULL UNIQUE,
  election_id INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE TABLE vote_submissions (
  election_id INTEGER NOT NULL,
  student_id INTEGER NOT NULL REFERENCES students(id),
  credential_key TEXT NOT NULL,
  ballot_hash TEXT NOT NULL,
  state TEXT NOT NULL CHECK(state IN ('pending', 'complete')),
  lease_owner TEXT,
  lease_until INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY(student_id, election_id)
);
CREATE TABLE vote_participation (
  student_id INTEGER NOT NULL,
  election_id INTEGER NOT NULL,
  position_id INTEGER NOT NULL REFERENCES positions(id),
  PRIMARY KEY(student_id, election_id, position_id),
  FOREIGN KEY(student_id, election_id) REFERENCES vote_submissions(student_id, election_id)
);
-- Email credentials use separate batch/session tables to preserve all legacy IDs.
CREATE TABLE credential_batches (
  election_id INTEGER NOT NULL,
  token_id INTEGER NOT NULL REFERENCES voting_credentials(id),
  batch_index INTEGER NOT NULL,
  signature TEXT NOT NULL,
  last_valid_block_height INTEGER NOT NULL,
  state TEXT NOT NULL CHECK(state IN ('prepared', 'confirmed')),
  PRIMARY KEY(election_id, token_id, batch_index)
);
CREATE TABLE rate_limits (
  bucket TEXT PRIMARY KEY,
  attempts INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);

-- Existing installations keep their access policy until the next election.
INSERT OR IGNORE INTO settings(key, value)
SELECT 'voting_access', CASE WHEN EXISTS(SELECT 1 FROM settings) OR EXISTS(SELECT 1 FROM voting_tokens)
  THEN 'legacy' ELSE 'email' END;
