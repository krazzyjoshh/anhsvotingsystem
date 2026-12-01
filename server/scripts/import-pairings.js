const fs = require("node:fs"), path = require("node:path"), os = require("node:os");
const { openDatabase } = require("../src/database");
const importer = require("../src/pairing-import");
const args = process.argv.slice(2), value = (name) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : undefined; };
let db, backupDb;
try {
  const file = value("--db"), csv = value("--csv"), apply = args.includes("--apply");
  if (!file || !csv || !path.isAbsolute(file) || !path.isAbsolute(csv)) throw new Error("Supply absolute --db and --csv paths. The default action is dry-run only.");
  if (fs.statSync(csv).size > 5 * 1024 * 1024) throw new Error("The pairings CSV exceeds 5 MB.");
  db = openDatabase(file, { readOnly: !apply }); require("../src/migrations").migrate(db, false);
  const buffer = fs.readFileSync(csv);
  if (!apply) console.log(JSON.stringify({ dryRun: true, ...importer.inspect(db, buffer).report }, null, 2));
  else {
    const backup = value("--backup"), approvalSha256 = value("--approve-report");
    if (!backup || !path.isAbsolute(backup) || !/^[a-f0-9]{64}$/.test(approvalSha256 || "")) throw new Error("Real import requires --backup and the exact --approve-report SHA-256 from the approved dry-run.");
    const sourceStat = fs.statSync(file), backupStat = fs.statSync(backup);
    if (fs.realpathSync(file) === fs.realpathSync(backup) || sourceStat.dev === backupStat.dev && sourceStat.ino === backupStat.ino) throw new Error("Backup must be a separate database file.");
    if (Date.now() - backupStat.mtimeMs > 15 * 60000) throw new Error("Take a fresh backup immediately before import (within 15 minutes).");
    if (process.platform !== "win32" && (backupStat.mode & 0o077)) throw new Error("The backup must have private filesystem permissions.");
    backupDb = openDatabase(backup, { readOnly: true });
    console.log(JSON.stringify({ applied: true, ...importer.apply(db, buffer, { approvalSha256, backupDb, actor: "operator:" + os.userInfo().username }) }, null, 2));
  }
} catch (error) {
  // Input values, source rows and underlying parser/SQL details never enter logs.
  const message = error.status === 409 ? error.message : error.code ? "Import stopped: input/database access failed. No source data was printed." : error.message;
  console.error(message); process.exitCode = 1;
} finally { backupDb?.close(); db?.close(); }
