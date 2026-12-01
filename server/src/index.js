const fs = require("fs");
const path = require("path");
try {
  require("dotenv").config({ path: path.join(__dirname, "..", ".env") });
} catch (error) {
  if (!error || error.code !== "MODULE_NOT_FOUND" || !String(error.message || "").includes("dotenv")) {
    throw error;
  }
  const envPath = path.join(__dirname, "..", ".env");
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
const { limit } = require("./rate-limit");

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
app.disable("x-powered-by");
if (process.env.TRUST_PROXY) {
  if (/^(true|false|\d+)$/i.test(process.env.TRUST_PROXY)) throw new Error("TRUST_PROXY must list trusted proxy addresses/CIDRs, not a blanket trust setting.");
  app.set("trust proxy", process.env.TRUST_PROXY.split(",").map((s) => s.trim()));
}
require("./mail").validateConfiguration();
app.use((req, res, next) => {
  res.set({ "X-Content-Type-Options": "nosniff", "X-Frame-Options": "DENY", "Referrer-Policy": "no-referrer",
    "Content-Security-Policy": "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' data: https:; connect-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'" });
  if (process.env.NODE_ENV === "production") res.set("Strict-Transport-Security", "max-age=31536000");
  if (req.path.startsWith("/api/")) res.set("Cache-Control", "no-store");
  next();
});
const json = express.json({ limit: "5mb" }), smallJson = express.json({ limit: "16kb" });
app.use((req, res, next) => (req.path.startsWith("/api/student/") || req.path.startsWith("/api/vote/") || req.path === "/api/admin/login" ? smallJson : json)(req, res, next));

app.get("/api/health", (_req, res) => res.json({ ok: true, time: new Date().toISOString() }));

app.post("/api/admin/login", limit("admin-login", 10, 60000), (req, res) => {
  const { email, password } = req.body ?? {};
  if (typeof email !== "string" || email.length > 254 || typeof password !== "string" || Buffer.byteLength(password) > 72) return res.status(401).json({ error: "Incorrect email or password." });
  const admin = db
    .prepare("SELECT * FROM admins WHERE email = ?")
    .get(String(email ?? "").toLowerCase());
  if (!admin || !bcrypt.compareSync(String(password ?? ""), admin.password_hash)) {
    return res.status(401).json({ error: "Incorrect email or password." });
  }
  const token = jwt.sign({ sub: admin.id, role: "admin" }, JWT_SECRET, { expiresIn: "8h" });
  res.json({ token, email: admin.email });
});

app.get("/api/admin/me", requireAdmin, (req, res) => {
  res.json(db.prepare("SELECT id, email FROM admins WHERE id = ?").get(req.adminId));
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
app.use("/api/admin", requireAdmin, require("./routes/admin"));
app.use("/api/admin", requireAdmin, require("./routes/blockchain"));
app.use("/api/admin", requireAdmin, require("./routes/ledger"));
app.use("/api/vote", require("./routes/voter"));
app.use("/api/student", require("./routes/student"));
app.use("/api/public", require("./routes/public"));

if (process.env.NODE_ENV === "production") {
  const frontend = path.join(__dirname, "..", "..", "web", "dist");
  if (!fs.existsSync(path.join(frontend, "index.html"))) {
    throw new Error("Frontend build is missing. Run npm --prefix web run build before starting production.");
  }
  app.use("/api", (_req, res) => res.status(404).json({ error: "Endpoint not found." }));
  app.use(express.static(frontend, { index: false }));
  app.get(/.*/, (req, res, next) => {
    if (path.extname(req.path) || /(^|\/)\./.test(req.path) || !req.accepts("html")) return next();
    res.sendFile(path.join(frontend, "index.html"));
  });
}

app.use((err, _req, res, _next) => {
  if (!err.status) logError("request_failed", err);
  res.status(err.status || 500).json({ error: err.type === "entity.parse.failed" ? "Invalid JSON request." : err.status ? err.message : "A server error occurred.",
    ...(err.code && ["TOKEN_USED", "TOKEN_IN_USE", "BALLOT_LOCKED"].includes(err.code) ? { code: err.code } : {}) });
});

if (require.main === module) {
  app.listen(PORT || 4000, "127.0.0.1", () =>
    console.log(`API ready at http://127.0.0.1:${PORT || 4000}`)
  );
}
module.exports = app;
