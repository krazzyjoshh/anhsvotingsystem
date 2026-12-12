const fs = require('node:fs');
const path = require('node:path');

try {
  const loaded = require('dotenv').config({ path: process.env.ANHS_ENV_FILE || path.join(__dirname, '../.env'), quiet: true });
  if (process.env.ANHS_ENV_FILE && loaded.error) throw new Error('ANHS_ENV_FILE could not be read.');
  if (!process.env.DB_PATH || !path.isAbsolute(process.env.DB_PATH)) throw new Error('Set DB_PATH to an absolute database file path.');
  fs.mkdirSync(path.dirname(process.env.DB_PATH), { recursive: true });
  const db = require('../src/db');
  try {
    const results = db.prepare('PRAGMA integrity_check').all();
    if (results.some(row => row.integrity_check !== 'ok')) throw new Error('Database integrity check failed. Restore or inspect the database before starting.');
    console.log('Database migrations and integrity check passed.');
  } finally { db.close(); }
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
