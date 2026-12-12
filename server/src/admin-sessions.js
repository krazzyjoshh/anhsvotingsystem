const crypto = require('node:crypto');
const db = require('./db');
const settings = require('./settings');
const prefix = 'admin_logout:';
const key = (token) => prefix + crypto.createHash('sha256').update(token).digest('hex');

// Revocation markers use the existing persistent key/value store. Never store the JWT.
const revoked = (token) => settings.get(key(token)) !== null;
const version = (adminId) => settings.get(`admin_session_version:${adminId}`, '0');
function revoke(token, expiresAt) {
  db.transaction(() => {
    db.prepare("DELETE FROM settings WHERE key GLOB 'admin_logout:*' AND CAST(value AS INTEGER) <= ?").run(Math.floor(Date.now() / 1000));
    settings.set(key(token), expiresAt);
  })();
}
module.exports = { revoked, revoke, version };
