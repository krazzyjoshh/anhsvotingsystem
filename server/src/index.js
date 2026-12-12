const fs = require("fs");
const path = require("path");
const crypto = require('node:crypto');
const envPath = process.env.ANHS_ENV_FILE || path.join(__dirname, "..", ".env");
if (process.env.ANHS_ENV_FILE && !fs.existsSync(envPath)) throw new Error('ANHS_ENV_FILE could not be read.');
try {
  const loaded = require("dotenv").config({ path: envPath, quiet: true });
  if (process.env.ANHS_ENV_FILE && loaded.error) throw new Error('ANHS_ENV_FILE could not be read.');
} catch (error) {
  if (!error || error.code !== "MODULE_NOT_FOUND" || !String(error.message || "").includes("dotenv")) {
    throw error;
  }
  if (fs.existsSync(envPath)) {
    for (const line of fs.readFileSync(envPath, "utf8").split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      const equalsIndex = trimmed.indexOf("=");
      if (equalsIndex === -1) continue;
      const key = trimmed.slice(0, equalsIndex).trim();
      if (!key || process.env[key] !== undefined) continue;
      let value = trimmed.slice(equalsIndex + 1).trim();
      if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
        value = value.slice(1, -1);
      }
      process.env[key] = value;
    }
  }
}
const express = require("express");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const db = require("./db");
const settings = require("./settings");
const { requireAdmin } = require("./auth");
const { logError } = require("./errors");
const { requireOrigin } = require('./request-origin');

const { JWT_SECRET, ADMIN_EMAIL, ADMIN_PASSWORD, PORT } = process.env;
if (!JWT_SECRET || !ADMIN_EMAIL || !ADMIN_PASSWORD) throw new Error("Required .env settings are missing");

if (!db.prepare("SELECT 1 FROM admins LIMIT 1").get()) {
  db.prepare("INSERT INTO admins (email, password_hash) VALUES (?, ?)").run(
    ADMIN_EMAIL.toLowerCase(),
    bcrypt.hashSync(ADMIN_PASSWORD, 10)
  );
  console.log("Initial admin created.");
}
if (settings.get("status") === null) settings.set("status", "pending");
if (settings.get("title") === null) settings.set("title", "SSLG Election 2026");
if (settings.get("school_year") === null) settings.set("school_year", "SY 2026-2027");
if (settings.get("period_start") === null) settings.set("period_start", "");
if (settings.get("period_end") === null) settings.set("period_end", "");
if (settings.get("announcement") === null) settings.set("announcement", "");

const app = express();
if (process.env.TRUST_PROXY_HOPS) app.set('trust proxy', Number(process.env.TRUST_PROXY_HOPS));
app.use(express.json({ limit: "5mb" }));
app.use('/api', (req, res, next) => {
  res.set({ 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer' });
  next();
});
app.use('/api', requireOrigin);

app.get("/api/health", (_req, res) => res.json({ ok: true, time: new Date().toISOString() }));

app.post("/api/admin/login", async (req, res) => {
  const { email, password } = req.body ?? {};
  const normalizedEmail = String(email ?? '').trim().toLowerCase().slice(0, 254);
  let success;
  try { success = require('./admin-login-limits').reserve(normalizedEmail, req.ip || 'unknown'); }
  catch (error) {
    if (error.retryAfter) res.set('Retry-After', String(error.retryAfter));
    throw error;
  }
  const admin = db
    .prepare("SELECT * FROM admins WHERE email = ?")
    .get(normalizedEmail);
  if (!admin || !await bcrypt.compare(String(password ?? ""), admin.password_hash)) {
    return res.status(401).json({ error: "Incorrect email or password." });
  }
  // Read the password and version in one SQLite snapshot: a concurrent reset
  // must never let an old-password comparison mint a new-version session.
  const token = db.transaction(() => {
    if (db.prepare('SELECT password_hash FROM admins WHERE id = ?').get(admin.id)?.password_hash !== admin.password_hash)
      throw Object.assign(new Error('Credentials changed. Please log in again.'), { status: 401 });
    return jwt.sign({ sub: admin.id, role: "admin", sessionVersion: require('./admin-sessions').version(admin.id) }, JWT_SECRET, { expiresIn: "8h", jwtid: crypto.randomUUID() });
  })();
  success();
  res.json({ token, email: admin.email });
});

app.get("/api/admin/me", requireAdmin, (req, res) => {
  res.json(db.prepare("SELECT id, email FROM admins WHERE id = ?").get(req.adminId));
});

app.post('/api/admin/logout', requireAdmin, (req, res) => {
  require('./admin-sessions').revoke(req.adminToken, req.adminTokenExpiresAt);
  res.json({ ok: true });
});

// Removed operations return 404 even before admin authentication.
const removed = [
  ["POST", /^\/api\/admin\/students\/reset\/?$/],
  ["DELETE", /^\/api\/admin\/students(?:\/[^/]+)?\/?$/],
  ["PUT", /^\/api\/admin\/candidates\/[^/]+\/?$/],
  ["DELETE", /^\/api\/admin\/(?:candidates|positions|tokens)\/[^/]+\/?$/],
];
app.use((req, res, next) => removed.some(([method, pattern]) => req.method === method && pattern.test(req.path))
  ? res.status(404).json({ error: "Endpoint not found." }) : next());
app.use('/api/admin', requireAdmin, (req, res, next) => {
  const actor = req.adminId;
  if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method)) res.on('finish', () => {
    if (res.statusCode >= 400 || typeof req.route?.path !== 'string') return;
    const action = `ADMIN_${req.method}_${req.route.path.replace(/[^a-z0-9]/gi, '_').toUpperCase()}`;
    try { require('./registration-security').audit(actor, action); } catch { logError('audit_write_failed', { status: 500 }); }
  });
  next();
});
app.use("/api/admin", requireAdmin, require("./routes/admin"));
app.use('/api/admin/voters', requireAdmin, require('./routes/voter-management'));
// Compatibility for existing admin clients; no public registration is exposed.
app.use('/api/admin/registration', requireAdmin, require('./routes/voter-management'));
app.use("/api/admin", requireAdmin, require("./routes/blockchain"));
app.use("/api/admin", requireAdmin, require("./routes/ledger"));
app.use('/api/vote/verification', require('./routes/vote-verification').router);
app.use("/api/vote", require("./routes/voter"));
app.use('/api/registration', (_req, res) => res.status(404).json({ error: 'Not found.' }));
app.use("/api/public", require("./routes/public"));
app.get('/api/public/privacy', (_req,res) => res.json({ consentVersion:'2026-11-17-wallet-v2',
  privacyContact:process.env.PRIVACY_CONTACT || '', retentionNotice:process.env.DATA_RETENTION_NOTICE || '' }));

if (process.env.NODE_ENV === "production") {
  const frontend = path.join(__dirname, "..", "..", "web", "dist");
  if (!fs.existsSync(path.join(frontend, "index.html"))) {
    throw new Error("Frontend build is missing. Run npm --prefix web run build before starting production.");
  }
  app.use("/api", (_req, res) => res.status(404).json({ error: "Endpoint not found." }));
  app.use(express.static(frontend, { index: false }));
  app.get(/.*/, (req, res, next) => {
    if (path.extname(req.path) || /(^|\/)\./.test(req.path) || !req.accepts("html")) return next();
    res.sendFile("index.html", { root: frontend });
  });
}

app.use((err, _req, res, _next) => {
  if (!err.status) logError("request_failed", err);
  res.status(err.status || 500).json({ error: err.status ? err.message : "A server error occurred.",
    ...(err.code && (["TOKEN_USED", "TOKEN_IN_USE", "BALLOT_LOCKED"].includes(err.code) || /^(?:WALLET|VOTE)_[A-Z_]+$/.test(err.code)) ? { code: err.code } : {}) });
});

if (require.main === module) {
  require('./solana-network').check({ log: true }).then(() => {
    require('./wallet-voting').startReconciliation();
    require('./sponsored-voting').startReconciliation();
    app.listen(PORT || 4000, "127.0.0.1", () => console.log(`API ready at http://127.0.0.1:${PORT || 4000}`));
  }).catch(() => { console.error('Solana startup check failed. The API was not started.'); process.exitCode = 1; });
}
module.exports = app;
