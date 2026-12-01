const crypto = require("node:crypto");
const db = require("./db");

function limit(scope, maximum, windowMs, identity = (req) => req.ip) {
  return (req, res, next) => {
    const now = Date.now();
    const bucket = crypto.createHmac("sha256", process.env.JWT_SECRET).update(`${scope}:${identity(req)}`).digest("hex");
    db.prepare("DELETE FROM rate_limits WHERE expires_at <= ?").run(now);
    const row = db.prepare(`INSERT INTO rate_limits(bucket, attempts, expires_at) VALUES (?, 1, ?)
      ON CONFLICT(bucket) DO UPDATE SET attempts = attempts + 1 RETURNING attempts, expires_at`).get(bucket, now + windowMs);
    if (row.attempts > (typeof maximum === "function" ? maximum(req) : maximum)) {
      res.set("Retry-After", String(Math.max(1, Math.ceil((row.expires_at - now) / 1000))));
      return res.status(429).json({ error: "Too many requests. Please try again later." });
    }
    next();
  };
}
module.exports = { limit };
