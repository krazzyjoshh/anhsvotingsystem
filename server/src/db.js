const path = require("node:path");
const { openDatabase } = require("./database");

const db = openDatabase(process.env.DB_PATH || path.join(__dirname, "../data.sqlite"));
try { require("./migrations").migrate(db, false); }
catch (error) { db.close(); throw error; }
module.exports = db;
