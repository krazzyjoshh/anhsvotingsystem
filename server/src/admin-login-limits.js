const crypto = require('node:crypto');
const db = require('./db');
const windowMs = 15 * 60 * 1000;
const prefix = 'admin_login_limit:';
const key = (kind, value) => prefix + kind + ':' + crypto.createHmac('sha256', process.env.JWT_SECRET).update(value).digest('hex');
function reserve(email, ip) {
  const now = Date.now();
  const accountKey = key('account', email), ipKey = key('ip', ip);
  const limits = [[accountKey, 10], [ipKey, 100]];
  db.transaction(() => {
    db.prepare("DELETE FROM settings WHERE key GLOB 'admin_login_limit:*' AND CAST(json_extract(value, '$.until') AS INTEGER) <= ?").run(now);
    const rows = limits.map(([name, limit]) => {
      const raw = db.prepare('SELECT value FROM settings WHERE key = ?').get(name);
      const value = raw ? JSON.parse(raw.value) : { count: 0, until: now + windowMs };
      if (value.count >= limit) throw Object.assign(new Error('Too many login attempts. Please try again later.'),
        { status: 429, retryAfter: Math.max(1, Math.ceil((value.until - now) / 1000)) });
      return [name, { ...value, count: value.count + 1 }];
    });
    const save = db.prepare('INSERT INTO settings(key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value');
    for (const [name, value] of rows) save.run(name, JSON.stringify(value));
  })();
  return () => db.prepare('DELETE FROM settings WHERE key = ?').run(accountKey);
}
module.exports = { reserve };
