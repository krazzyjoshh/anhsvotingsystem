CREATE TABLE access_events (
  id INTEGER PRIMARY KEY,
  election_id INTEGER,
  admin_id INTEGER REFERENCES admins(id),
  enabled INTEGER NOT NULL CHECK(enabled IN (0, 1)),
  reason TEXT NOT NULL,
  source TEXT NOT NULL CHECK(source IN ('admin', 'new-election', 'migration')),
  created_at INTEGER NOT NULL
);
-- Preserve an already published email election; new enrollment requires activation.
INSERT OR IGNORE INTO settings(key, value)
SELECT 'email_access_active', CASE WHEN
  (SELECT value FROM settings WHERE key='voting_access')='email' AND
  (SELECT value FROM settings WHERE key='status') IN ('published','open','closed')
  THEN '1' ELSE '0' END;
INSERT INTO access_events(election_id, enabled, reason, source, created_at)
VALUES ((SELECT CAST(value AS INTEGER) FROM settings WHERE key='election_id'),
  (SELECT CAST(value AS INTEGER) FROM settings WHERE key='email_access_active'),
  'Recorded existing access state during migration; no live election policy changed.',
  'migration', CAST(strftime('%s','now') AS INTEGER)*1000);
