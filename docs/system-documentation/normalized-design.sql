-- ANHS Vote proposed 3NF design, documentation only.
-- This is NOT an application migration. Use only in an empty modeling database.
-- Standard types and constraints are accepted by PostgreSQL and SQLite.
-- IDs are supplied by the application; times are UTC Unix milliseconds.

CREATE TABLE admins (
  id BIGINT PRIMARY KEY,
  email VARCHAR(254) NOT NULL UNIQUE,
  password_hash VARCHAR(60) NOT NULL
);

CREATE TABLE school_sections (
  id BIGINT PRIMARY KEY,
  grade SMALLINT NOT NULL CHECK (grade BETWEEN 7 AND 12),
  name VARCHAR(100) NOT NULL,
  UNIQUE (grade, name)
);

CREATE TABLE students (
  id BIGINT PRIMARY KEY,
  lrn VARCHAR(12) NOT NULL UNIQUE,
  first_name VARCHAR(100) NOT NULL,
  given_name VARCHAR(100),
  last_name VARCHAR(100) NOT NULL,
  section_id BIGINT NOT NULL REFERENCES school_sections(id),
  sex VARCHAR(6) NOT NULL CHECK (sex IN ('Male', 'Female')),
  active BOOLEAN NOT NULL DEFAULT TRUE,
  approved_email VARCHAR(254) UNIQUE
);

CREATE TABLE student_accounts (
  id BIGINT PRIMARY KEY,
  student_id BIGINT NOT NULL UNIQUE REFERENCES students(id),
  email VARCHAR(254) NOT NULL UNIQUE,
  password_hash VARCHAR(60) NOT NULL,
  verified_at BIGINT,
  created_at BIGINT NOT NULL
);

CREATE TABLE email_confirmations (
  id BIGINT PRIMARY KEY,
  account_id BIGINT NOT NULL REFERENCES student_accounts(id),
  token_hash CHAR(64) NOT NULL UNIQUE,
  expires_at BIGINT NOT NULL,
  consumed_at BIGINT
);

CREATE TABLE elections (
  election_id BIGINT PRIMARY KEY,
  title VARCHAR(64) NOT NULL,
  school_year VARCHAR(32) NOT NULL,
  period_start BIGINT,
  period_end BIGINT,
  announcement TEXT,
  election_address VARCHAR(44) UNIQUE,
  status VARCHAR(10) NOT NULL CHECK (status IN ('pending', 'published', 'open', 'closed')),
  access_mode VARCHAR(6) NOT NULL CHECK (access_mode IN ('legacy', 'email')),
  email_access_active BOOLEAN NOT NULL DEFAULT FALSE,
  archived_at BIGINT,
  CHECK (period_end IS NULL OR period_start IS NULL OR period_end >= period_start)
);

CREATE TABLE election_runtime (
  election_id BIGINT PRIMARY KEY REFERENCES elections(election_id),
  publishing BOOLEAN NOT NULL DEFAULT FALSE,
  opening BOOLEAN NOT NULL DEFAULT FALSE,
  expected_token_count INTEGER,
  publishing_error TEXT
);

CREATE TABLE positions (
  id BIGINT PRIMARY KEY,
  election_id BIGINT NOT NULL REFERENCES elections(election_id),
  name VARCHAR(32) NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  UNIQUE (election_id, name)
);

CREATE TABLE candidates (
  id BIGINT PRIMARY KEY,
  student_id BIGINT NOT NULL REFERENCES students(id),
  position_id BIGINT NOT NULL REFERENCES positions(id),
  partylist VARCHAR(100),
  photo_url TEXT,
  UNIQUE (student_id, position_id)
);

CREATE TABLE published_positions (
  position_id BIGINT PRIMARY KEY REFERENCES positions(id),
  chain_index INTEGER NOT NULL CHECK (chain_index >= 0)
);

CREATE TABLE published_candidates (
  candidate_id BIGINT PRIMARY KEY REFERENCES candidates(id),
  chain_index INTEGER NOT NULL CHECK (chain_index >= 0)
);

CREATE TABLE voting_credentials (
  id BIGINT PRIMARY KEY,
  student_id BIGINT NOT NULL REFERENCES students(id),
  election_id BIGINT NOT NULL REFERENCES elections(election_id),
  code_hash CHAR(64) NOT NULL UNIQUE,
  chain_hash CHAR(64) NOT NULL UNIQUE,
  created_at BIGINT NOT NULL,
  expires_at BIGINT NOT NULL,
  used_at BIGINT,
  delivery_status VARCHAR(7) NOT NULL DEFAULT 'pending'
    CHECK (delivery_status IN ('pending', 'sent', 'failed')),
  UNIQUE (student_id, election_id),
  CHECK (expires_at > created_at)
);

CREATE TABLE legacy_codes (
  credential_id BIGINT PRIMARY KEY REFERENCES voting_credentials(id),
  code CHAR(8) NOT NULL UNIQUE
);

CREATE TABLE registered_credentials (
  credential_id BIGINT PRIMARY KEY REFERENCES voting_credentials(id),
  registered_at BIGINT NOT NULL
);

CREATE TABLE credential_sessions (
  token_id BIGINT PRIMARY KEY REFERENCES voting_credentials(id),
  session_id VARCHAR(64) NOT NULL UNIQUE,
  expires_at BIGINT NOT NULL
);

CREATE TABLE rate_limits (
  bucket TEXT PRIMARY KEY,
  attempts INTEGER NOT NULL CHECK (attempts >= 0),
  expires_at BIGINT NOT NULL
);

CREATE TABLE vote_submissions (
  submission_id BIGINT PRIMARY KEY,
  credential_id BIGINT NOT NULL UNIQUE REFERENCES voting_credentials(id),
  ballot_hash CHAR(64) NOT NULL,
  state VARCHAR(8) NOT NULL CHECK (state IN ('pending', 'complete')),
  lease_owner VARCHAR(36),
  lease_until BIGINT NOT NULL DEFAULT 0
);

CREATE TABLE vote_participation (
  submission_id BIGINT NOT NULL REFERENCES vote_submissions(submission_id),
  position_id BIGINT NOT NULL REFERENCES positions(id),
  PRIMARY KEY (submission_id, position_id)
);

CREATE TABLE submission_batches (
  submission_id BIGINT NOT NULL REFERENCES vote_submissions(submission_id),
  batch_index INTEGER NOT NULL CHECK (batch_index >= 0),
  signature VARCHAR(88) NOT NULL UNIQUE,
  last_valid_block_height BIGINT NOT NULL,
  state VARCHAR(9) NOT NULL CHECK (state IN ('prepared', 'confirmed')),
  PRIMARY KEY (submission_id, batch_index)
);

CREATE TABLE receipts (
  id BIGINT PRIMARY KEY,
  receipt_code CHAR(12) NOT NULL UNIQUE,
  election_id BIGINT NOT NULL REFERENCES elections(election_id),
  token_hash CHAR(64) NOT NULL,
  kind VARCHAR(7) NOT NULL CHECK (kind IN ('legacy', 'vote', 'abstain')),
  created_at BIGINT NOT NULL,
  UNIQUE (election_id, token_hash)
);

CREATE TABLE receipt_transactions (
  receipt_id BIGINT NOT NULL REFERENCES receipts(id),
  signature VARCHAR(88) NOT NULL REFERENCES submission_batches(signature),
  PRIMARY KEY (receipt_id, signature)
);

CREATE TABLE archived_results (
  candidate_id BIGINT PRIMARY KEY REFERENCES candidates(id),
  vote_count BIGINT NOT NULL CHECK (vote_count >= 0),
  captured_at BIGINT NOT NULL
);

CREATE TABLE access_events (
  id BIGINT PRIMARY KEY,
  election_id BIGINT REFERENCES elections(election_id),
  admin_id BIGINT REFERENCES admins(id),
  enabled BOOLEAN NOT NULL,
  reason TEXT NOT NULL,
  source VARCHAR(12) NOT NULL CHECK (source IN ('admin', 'new-election', 'migration')),
  created_at BIGINT NOT NULL
);

CREATE TABLE pairing_imports (
  id BIGINT PRIMARY KEY,
  csv_sha256 CHAR(64) NOT NULL,
  approved_report_sha256 CHAR(64) NOT NULL,
  imported_count INTEGER NOT NULL CHECK (imported_count >= 0),
  updated_count INTEGER NOT NULL CHECK (updated_count >= 0),
  actor VARCHAR(254) NOT NULL,
  created_at BIGINT NOT NULL
);
