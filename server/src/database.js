const fs = require("node:fs");
const { DatabaseSync } = require("node:sqlite");

function openDatabase(file, { create = false, readOnly = false } = {}) {
  if (!create && !fs.existsSync(file)) throw new Error("Database missing. Run the explicit migrate command with --create for a new installation.");
  const db = new DatabaseSync(file, { readOnly });
  db.exec("PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;");
  db.transaction = (fn) => (...args) => {
    db.exec("BEGIN IMMEDIATE");
    try { const result = fn(...args); db.exec("COMMIT"); return result; }
    catch (error) { db.exec("ROLLBACK"); throw error; }
  };
  return db;
}
module.exports = { openDatabase };
