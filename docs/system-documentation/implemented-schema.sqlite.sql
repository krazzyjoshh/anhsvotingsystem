-- ANHS Vote implemented schema after migrations 001, 002, and 003.
-- Schema only: no student records, secrets, or migration-history rows.
-- Modeling snapshot, not a replacement for the supported migration command.
PRAGMA foreign_keys=ON;

CREATE TABLE access_events (
  id INTEGER PRIMARY KEY,
  election_id INTEGER,
  admin_id INTEGER REFERENCES admins(id),
  enabled INTEGER NOT NULL CHECK(enabled IN (0, 1)),
  reason TEXT NOT NULL,
  source TEXT NOT NULL CHECK(source IN ('admin', 'new-election', 'migration')),
  created_at INTEGER NOT NULL
);

CREATE TABLE admins (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    email TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL
  );

CREATE TABLE candidates (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    full_name TEXT NOT NULL,
    position_id INTEGER NOT NULL REFERENCES positions(id) ON DELETE CASCADE,
    partylist TEXT,
    grade TEXT,
    section TEXT,
    photo_url TEXT
  , student_id INTEGER REFERENCES students(id) ON DELETE SET NULL);

CREATE TABLE credential_batches (
  election_id INTEGER NOT NULL,
  token_id INTEGER NOT NULL REFERENCES voting_credentials(id),
  batch_index INTEGER NOT NULL,
  signature TEXT NOT NULL,
  last_valid_block_height INTEGER NOT NULL,
  state TEXT NOT NULL CHECK(state IN ('prepared', 'confirmed')),
  PRIMARY KEY(election_id, token_id, batch_index)
);

CREATE TABLE credential_sessions (
  token_id INTEGER PRIMARY KEY REFERENCES voting_credentials(id),
  session_id TEXT NOT NULL UNIQUE,
  election_id INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);

CREATE TABLE election_archive (
    election_id INTEGER PRIMARY KEY,
    title TEXT NOT NULL,
    school_year TEXT NOT NULL DEFAULT '',
    period_start TEXT NOT NULL DEFAULT '',
    period_end TEXT NOT NULL DEFAULT '',
    announcement TEXT NOT NULL DEFAULT '',
    election_address TEXT NOT NULL,
    results_json TEXT NOT NULL,
    archived_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

CREATE TABLE email_confirmations (
  id INTEGER PRIMARY KEY,
  account_id INTEGER NOT NULL REFERENCES student_accounts(id),
  token_hash TEXT NOT NULL UNIQUE,
  expires_at INTEGER NOT NULL,
  consumed_at INTEGER
);

CREATE TABLE pairing_imports (
  id INTEGER PRIMARY KEY,
  csv_sha256 TEXT NOT NULL,
  approved_report_sha256 TEXT NOT NULL,
  imported_count INTEGER NOT NULL,
  updated_count INTEGER NOT NULL,
  actor TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE TABLE positions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    sort_order INTEGER NOT NULL DEFAULT 0
  );

CREATE TABLE rate_limits (
  bucket TEXT PRIMARY KEY,
  attempts INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);

CREATE TABLE receipt_transactions (
    receipt_id INTEGER NOT NULL REFERENCES receipts(id),
    signature TEXT NOT NULL,
    batch_index INTEGER NOT NULL,
    PRIMARY KEY (receipt_id, signature)
  );

CREATE TABLE receipts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    receipt_code TEXT NOT NULL UNIQUE,
    token_hash TEXT NOT NULL,
    solana_signature TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  , election_id INTEGER, kind TEXT NOT NULL DEFAULT 'legacy');

CREATE TABLE schema_migrations (version TEXT PRIMARY KEY, applied_at TEXT NOT NULL DEFAULT (datetime('now')));

CREATE TABLE settings (
    key TEXT PRIMARY KEY,
    value TEXT
  );

CREATE TABLE student_accounts (
  id INTEGER PRIMARY KEY,
  student_id INTEGER NOT NULL UNIQUE REFERENCES students(id),
  email TEXT NOT NULL COLLATE NOCASE UNIQUE,
  password_hash TEXT NOT NULL,
  verified_at INTEGER,
  created_at INTEGER NOT NULL
);

CREATE TABLE students (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    lrn TEXT NOT NULL UNIQUE,
    last_name TEXT NOT NULL,
    first_name TEXT NOT NULL,
    given_name TEXT,
    grade TEXT NOT NULL,
    section TEXT NOT NULL,
    sex TEXT NOT NULL DEFAULT 'Male',
    active INTEGER NOT NULL DEFAULT 1,
    has_voted INTEGER NOT NULL DEFAULT 0,
    voted_at TEXT
  , approved_email TEXT COLLATE NOCASE);

CREATE TABLE submission_batches (
    election_id INTEGER NOT NULL,
    token_id INTEGER NOT NULL REFERENCES voting_tokens(id),
    batch_index INTEGER NOT NULL,
    signature TEXT NOT NULL,
    last_valid_block_height INTEGER NOT NULL,
    state TEXT NOT NULL CHECK(state IN ('prepared', 'confirmed')),
    PRIMARY KEY (election_id, token_id, batch_index)
  );

CREATE TABLE vote_participation (
  student_id INTEGER NOT NULL,
  election_id INTEGER NOT NULL,
  position_id INTEGER NOT NULL REFERENCES positions(id),
  PRIMARY KEY(student_id, election_id, position_id),
  FOREIGN KEY(student_id, election_id) REFERENCES vote_submissions(student_id, election_id)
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

CREATE TABLE voter_sessions (
    token_id INTEGER PRIMARY KEY REFERENCES voting_tokens(id) ON DELETE CASCADE,
    session_id TEXT NOT NULL UNIQUE,
    election_id INTEGER NOT NULL,
    expires_at INTEGER NOT NULL
  );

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

CREATE TABLE voting_tokens (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    code TEXT NOT NULL UNIQUE,
    student_id INTEGER REFERENCES students(id) ON DELETE SET NULL,
    grade TEXT,
    used INTEGER NOT NULL DEFAULT 0,
    used_at TEXT
  );

CREATE UNIQUE INDEX candidates_student ON candidates(student_id) WHERE student_id IS NOT NULL;
CREATE INDEX email_confirmations_account ON email_confirmations(account_id);
CREATE INDEX receipts_election ON receipts(election_id);
CREATE UNIQUE INDEX receipts_token_election ON receipts(election_id, token_hash);
CREATE UNIQUE INDEX students_approved_email ON students(approved_email) WHERE approved_email IS NOT NULL;
