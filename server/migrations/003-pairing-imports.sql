CREATE TABLE pairing_imports (
  id INTEGER PRIMARY KEY,
  csv_sha256 TEXT NOT NULL,
  approved_report_sha256 TEXT NOT NULL,
  imported_count INTEGER NOT NULL,
  updated_count INTEGER NOT NULL,
  actor TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
