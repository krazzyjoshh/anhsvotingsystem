const jwt = require("jsonwebtoken");
const voterSessions = require("./voter-sessions");
const db = require('./db');
const adminSessions = require('./admin-sessions');

function requireAdmin(req, res, next) {
  try {
    const raw = (req.get("authorization") ?? "").replace("Bearer ", "");
    const payload = jwt.verify(raw, process.env.JWT_SECRET);
    if (payload.role !== "admin") throw new Error("not admin");
    if (!Number.isSafeInteger(payload.sub) || !db.prepare('SELECT 1 FROM admins WHERE id = ?').get(payload.sub)) throw new Error('inactive admin');
    if ((payload.sessionVersion ?? '0') !== adminSessions.version(payload.sub)) throw new Error('password changed');
    if (adminSessions.revoked(raw)) throw new Error('revoked admin session');
    req.adminId = payload.sub;
    req.adminToken = raw;
    req.adminTokenExpiresAt = payload.exp;
    next();
  } catch {
    res.status(401).json({ error: "Please log in." });
  }
}

function requireVoter(req, res, next) {
  try {
    const raw = (req.get("authorization") ?? "").replace("Bearer ", "");
    const payload = jwt.verify(raw, process.env.JWT_SECRET);
    if (payload.role !== "voter") throw new Error("not voter");
    if (!voterSessions.active(payload)) throw new Error("inactive voter session");
    req.tokenId = payload.sub;
    req.voterElectionId = payload.electionId;
    req.voterSessionId = payload.sid;
    req.voterNullifier = payload.nullifier;
    next();
  } catch {
    res.status(401).json({ error: "Your session has expired. Log in again with your token." });
  }
}

module.exports = { requireAdmin, requireVoter };
