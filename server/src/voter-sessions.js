const crypto = require("crypto");
const jwt = require("jsonwebtoken");
const db = require("./db");

function create(tokenId, electionId, access = "legacy") {
  const sid = crypto.randomUUID();
  const token = jwt.sign({ sub: tokenId, role: "voter", electionId, sid, access }, process.env.JWT_SECRET, { expiresIn: "2h" });
  const table = access === "email" ? "credential_sessions" : "voter_sessions";
  const expiresAt = jwt.decode(token).exp * 1000;
  // One atomic claim also protects against simultaneous logins and server restarts.
  const result = db.prepare(`INSERT INTO ${table} (token_id, session_id, election_id, expires_at)
    VALUES (?, ?, ?, ?) ON CONFLICT(token_id) DO UPDATE SET
    session_id = excluded.session_id, election_id = excluded.election_id, expires_at = excluded.expires_at
    WHERE ${table}.expires_at <= ? OR ${table}.election_id != excluded.election_id`)
    .run(tokenId, sid, electionId, expiresAt, Date.now());
  if (!result.changes) throw Object.assign(new Error(
    "This token is already in use on another device or browser. Log out there first, or wait for the session to expire (up to 2 hours)."
  ), { status: 409, code: "TOKEN_IN_USE" });
  return token;
}

function active(payload) {
  if (typeof payload.sid !== "string") return false;
  const table = payload.access === "email" ? "credential_sessions" : "voter_sessions";
  return !!db.prepare(`SELECT 1 FROM ${table}
    WHERE token_id = ? AND session_id = ? AND election_id = ? AND expires_at > ?`)
    .get(payload.sub, payload.sid, payload.electionId, Date.now());
}

function release(tokenId, sid, access = "legacy") {
  const table = access === "email" ? "credential_sessions" : "voter_sessions";
  db.prepare(`DELETE FROM ${table} WHERE token_id = ? AND session_id = ?`).run(tokenId, sid);
}

module.exports = { create, active, release };
