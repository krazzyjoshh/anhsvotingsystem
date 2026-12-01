const fs = require("node:fs");
const path = require("node:path");
const { DatabaseSync, backup } = require("node:sqlite");
(async () => {
  const args = process.argv.slice(2);
  const value = (name) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : undefined; };
  const source = value("--db"), destination = value("--out");
  if (!source || !destination || !path.isAbsolute(source) || !path.isAbsolute(destination)) throw new Error("Supply absolute --db and --out filenames.");
  if (!fs.existsSync(source) || fs.existsSync(destination) || path.resolve(source) === path.resolve(destination)) throw new Error("The source must exist and the backup destination must be a new file.");
  const db = new DatabaseSync(source, { readOnly: true });
  try { await backup(db, destination); fs.chmodSync(destination, 0o600); }
  finally { db.close(); }
  const copy = new DatabaseSync(destination, { readOnly: true });
  try { if (copy.prepare("PRAGMA integrity_check").get().integrity_check !== "ok") throw new Error("Backup integrity check failed."); }
  finally { copy.close(); }
  console.log("Consistent SQLite backup created and checked. Store configuration and wallet backups separately.");
})().catch((error) => { console.error(error.message); process.exitCode = 1; });
