const fs = require("node:fs");
const path = require("node:path");
require("dotenv").config({ path: path.join(__dirname, "../.env"), quiet: true });
try {
  const args = process.argv.slice(2), index = args.indexOf("--db");
  const file = index >= 0 ? args[index + 1] : process.env.DB_PATH;
  if (!file || !path.isAbsolute(file)) throw new Error("Supply --db with an absolute database filename (or set DB_PATH).");
  if (!fs.existsSync(file) && !args.includes("--create")) throw new Error("The database does not exist. Use --create only for an intentionally new installation.");
  if (args.includes("--create")) fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  const db = require("../src/database").openDatabase(file, { create: args.includes("--create") });
  try {
    require("../src/migrations").migrate(db, true);
    if (db.prepare("PRAGMA integrity_check").get().integrity_check !== "ok") throw new Error("Database integrity check failed.");
  }
  finally { db.close(); }
  console.log("Migrations complete; integrity and foreign keys checked.");
} catch (error) { console.error(error.message); process.exitCode = 1; }
