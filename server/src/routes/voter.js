const express = require("express");
const crypto = require("crypto");
const voterSessions = require("../voter-sessions");
const db = require("../db");
const settings = require("../settings");
const chain = require("../chain");
const election = require("../election");
const models = require("../models");
const { voterReceipt } = require("../receipts");
const { requireVoter } = require("../auth");
const { logError } = require("../errors");
const credentials = require("../voting-credentials");
const submissions = require("../vote-submissions");
const { limit } = require("../rate-limit");
const router = express.Router();
const fail = (status, message, code) => Object.assign(new Error(message), { status, code });
router.use((_req, res, next) => { res.set("Cache-Control", "no-store"); next(); });
const tokenHash = (code) => typeof code === "object" ? code.hash : crypto.createHmac("sha256", process.env.TOKEN_PEPPER).update(code).digest("hex");
const makeCode = () => crypto.randomBytes(9).toString("hex").toUpperCase().slice(0, 12);

function loadToken(tokenId, allowUsed = false, access = "legacy") {
  if (credentials.enabled() !== (access === "email")) throw fail(401, "Log in with your code for the current election.");
  if (access === "email" && !credentials.active()) throw fail(403, "Email voting access has not been activated by COMELEC.");
  const row = access === "email" ? db.prepare(`SELECT t.*, s.active AS student_active, s.has_voted AS student_has_voted, a.verified_at, s.approved_email, a.email
    FROM voting_credentials t JOIN students s ON s.id = t.student_id
    JOIN student_accounts a ON a.student_id = s.id WHERE t.id = ?`).get(tokenId) : db.prepare(`SELECT t.*, s.active AS student_active, s.has_voted AS student_has_voted FROM voting_tokens t
    LEFT JOIN students s ON s.id = t.student_id WHERE t.id = ?`).get(tokenId);
  if (!row) throw fail(401, "Token not found.");
  if (access === "email") {
    if (row.election_id !== election.electionId() || !row.verified_at || row.email.toLowerCase() !== row.approved_email?.toLowerCase()) throw fail(403, "A verified, eligible student account is required.");
    row.used = row.used_at !== null; row.code = { hash: row.chain_hash };
    if (!row.used && row.expires_at <= Date.now()) throw fail(401, "Your voting code has expired. Request another code.");
  }
  if (row.used && !allowUsed) throw fail(409, "This token has already been used.", "TOKEN_USED");
  if (!row.student_id || !row.student_active) throw fail(403, "The student is inactive. Contact COMELEC.");
  return row;
}
function sessionElection(req) {
  const id = election.electionId();
  if (req.voterElectionId !== id) throw fail(401, "This is a different election. Log in again with your token.");
  return id;
}
async function openElection() {
  if (!election.published() || (await election.snapshot({ fresh: true })).status !== 1)
    throw fail(403, "Voting has not opened or has already closed.");
}
// Preserve the existing ballot queries and ordering; use the published snapshot for indices.
async function ballotPositions(result) {
  const positions = db.prepare("SELECT id, name FROM positions ORDER BY sort_order, id").all();
  const candidates = db.prepare("SELECT id, full_name, partylist, grade, section, photo_url, position_id FROM candidates ORDER BY full_name COLLATE NOCASE").all();
  const map = await models.verifiedChainMap(result);
  return positions.map((position) => {
    const frozen = map.find((p) => p.id === position.id);
    if (!frozen) throw fail(503, "The ballot does not match the blockchain.");
    const rows = candidates.filter((candidate) => candidate.position_id === position.id);
    if (rows.length !== frozen.candidates.length || rows.some((c, i) => c.id !== frozen.candidates[i].id || c.full_name !== frozen.candidates[i].name))
      throw fail(503, "The ballot does not match the blockchain.");
    return { ...position, index: frozen.index, candidates: rows };
  });
}
function ownReceipt(row, id) {
  return db.prepare("SELECT * FROM receipts WHERE election_id = ? AND token_hash = ?").get(id, tokenHash(row.code));
}
router.post("/login", limit("code-entry", () => credentials.enabled() ? 120 : 10, 60000),
  limit("code-entry-value", 10, 60000, (req) => String(req.body?.token || "").trim().toUpperCase().slice(0, 64)), async (req, res) => {
  const code = String(req.body?.token ?? "").trim().toUpperCase();
  const access = credentials.enabled() ? "email" : "legacy";
  if (access === "email" && !credentials.active()) throw fail(403, "Email voting access has not been activated by COMELEC.");
  const found = access === "email"
    ? /^[A-F0-9]{32}$/.test(code) && db.prepare("SELECT id FROM voting_credentials WHERE code_hash = ? AND election_id = ?").get(credentials.digest("vote", code), election.electionId())
    : /^[A-Z0-9]{8}$/.test(code) && db.prepare("SELECT id FROM voting_tokens WHERE code = ?").get(code);
  if (!found) throw fail(401, "Invalid token. Please check it and try again.");
  loadToken(found.id, false, access);
  const id = election.electionId();
  await openElection();
  if (election.electionId() !== id) throw fail(409, "The election changed. Please try again.");
  const current = loadToken(found.id, false, access);
  if (access === "email" && current.code_hash !== credentials.digest("vote", code)) throw fail(401, "Invalid token. Please check it and try again.");
  const token = voterSessions.create(found.id, id, access);
  res.json({ token });
});
router.post("/logout", requireVoter, (req, res) => {
  voterSessions.release(req.tokenId, req.voterSessionId, req.voterAccess);
  res.json({ ok: true });
});
router.get("/me", requireVoter, async (req, res) => {
  sessionElection(req); const row = loadToken(req.tokenId, false, req.voterAccess); await openElection();
  const student = db.prepare("SELECT * FROM students WHERE id = ?").get(row.student_id);
  // Explicit whitelist: no participation, token codes, hashes or choices.
  res.json({ title: settings.get("title", ""), student: {
    fullName: [student.first_name, student.given_name, student.last_name].filter(Boolean).join(" "),
    grade: student.grade, section: student.section } });
});
router.get("/ballot", requireVoter, async (req, res) => {
  sessionElection(req); loadToken(req.tokenId, false, req.voterAccess); await openElection();
  res.json({ title: settings.get("title", ""), positions: await ballotPositions() });
});
router.get("/receipt", requireVoter, (req, res) => {
  const id = sessionElection(req);
  const row = loadToken(req.tokenId, true, req.voterAccess);
  const receipt = ownReceipt(row, id);
  if (!receipt) throw fail(404, "No completed receipt yet.");
  res.json(voterReceipt(receipt));
});

const inflight = new Set();
router.post("/submit", requireVoter, async (req, res, next) => {
  const id = sessionElection(req);
  const tokenId = req.tokenId;
  const key = `${id}:${req.voterAccess}:${tokenId}`;
  const batchTable = req.voterAccess === "email" ? "credential_batches" : "submission_batches";
  let claim;
  if (inflight.has(key)) throw fail(423, "Your vote is still being processed. Please wait.");
  inflight.add(key);
  try {
    const row = loadToken(tokenId, true, req.voterAccess);
    const previousReceipt = ownReceipt(row, id);
    if (previousReceipt) return res.json(voterReceipt(previousReceipt)); // Lost-response recovery.
    if (row.used) throw fail(409, "This token has already been used.", "TOKEN_USED");
    if (row.student_has_voted) throw fail(409, "This student has already voted.", "TOKEN_USED");
    if (!election.published()) throw fail(403, "The election has not been published yet.");
    const result = await election.snapshot({ fresh: true });
    const positions = await ballotPositions(result);
    if (!positions.length) throw fail(400, "There are no positions on the ballot.");
    const sel = req.body?.selections;
    if (!sel || typeof sel !== "object" || Array.isArray(sel)) throw fail(400, "Please complete the ballot.");
    const indexed = positions.map((p) => {
      if (!Object.prototype.hasOwnProperty.call(sel, String(p.id))) throw fail(400, `No selection for ${p.name}.`);
      if (sel[p.id] === null) return null;
      const candidateIndex = p.candidates.findIndex((c) => c.id === sel[p.id]);
      if (candidateIndex < 0) throw fail(400, "Invalid candidate.");
      return { positionIndex: p.index, candidateIndex };
    });
    const completed = [];
    if (!voterSessions.active({ sub: tokenId, sid: req.voterSessionId, electionId: id, access: req.voterAccess })) throw fail(401, "Your session has expired. Log in with your current code.");
    loadToken(tokenId, false, req.voterAccess);
    claim = submissions.claim(row.student_id, id, `${req.voterAccess}:${tokenId}`, indexed, positions.map((p) => p.id));
    // Fixed position groups keep retries stable even when some positions are abstentions.
    for (let batchIndex = 0; batchIndex * 6 < indexed.length; batchIndex++) {
      const batch = indexed.slice(batchIndex * 6, batchIndex * 6 + 6).filter(Boolean);
      const saved = db.prepare(`SELECT * FROM ${batchTable} WHERE election_id = ? AND token_id = ? AND batch_index = ?`).get(id, tokenId, batchIndex);
      if (saved) {
        const [state] = await chain.signatureStatuses([saved.signature]);
        if (state && !state.err && ["confirmed", "finalized"].includes(state.confirmationStatus)) {
          if (!await chain.matchesVoteTransaction(saved.signature, id, row.code, batch))
            throw fail(409, "The ballot does not match the submitted batch. Keep your original selections and contact COMELEC.", "BALLOT_LOCKED");
          db.prepare(`UPDATE ${batchTable} SET state = 'confirmed' WHERE election_id = ? AND token_id = ? AND batch_index = ?`).run(id, tokenId, batchIndex);
          completed.push({ batchIndex, signature: saved.signature });
          continue;
        }
        if (saved.state === "confirmed" || state && !state.err || !state && await chain.blockHeight() <= saved.last_valid_block_height)
          throw fail(503, "Waiting for confirmation of the previous transaction. Please try again later.");
        // A missing signature after expiry is uncertain: check vote records before any resend.
        if (!state && await chain.hasVoteRecords(id, row.code, batchIndex * 6, Math.min(6, indexed.length - batchIndex * 6)))
          throw fail(503, "A batch was recorded on the blockchain, but its signature history is incomplete. Contact COMELEC.");
      }
      if (!batch.length) continue;
      if (result.status !== 1) throw fail(403, "Voting is closed. Contact COMELEC if a batch is pending.");
      const sent = await chain.vote(id, row.code, batch, ({ signature, lastValidBlockHeight }) => {
        claim.assertOwned();
        db.prepare(`INSERT INTO ${batchTable} (election_id, token_id, batch_index, signature, last_valid_block_height, state)
          VALUES (?, ?, ?, ?, ?, 'prepared') ON CONFLICT(election_id, token_id, batch_index)
          DO UPDATE SET signature = excluded.signature, last_valid_block_height = excluded.last_valid_block_height, state = 'prepared'`)
          .run(id, tokenId, batchIndex, signature, lastValidBlockHeight);
      });
      db.prepare(`UPDATE ${batchTable} SET state = 'confirmed' WHERE election_id = ? AND token_id = ? AND batch_index = ?`).run(id, tokenId, batchIndex);
      completed.push({ batchIndex, signature: sent.signature });
    }
    if (!completed.length && result.status !== 1) throw fail(403, "Voting is closed.");
    if (election.electionId() !== id) throw fail(409, "The election changed during processing. Contact COMELEC.");
    const receiptCode = makeCode();
    db.transaction(() => {
      if (req.voterAccess === "email") db.prepare("UPDATE voting_credentials SET used_at = ? WHERE id = ?").run(Date.now(), tokenId);
      else db.prepare("UPDATE voting_tokens SET used = 1, used_at = datetime('now') WHERE id = ?").run(tokenId);
      db.prepare("UPDATE students SET has_voted = 1, voted_at = datetime('now') WHERE id = ?").run(row.student_id);
      const receipt = db.prepare("INSERT INTO receipts (receipt_code, token_hash, solana_signature, election_id, kind) VALUES (?, ?, ?, ?, ?)")
        .run(receiptCode, tokenHash(row.code), completed[0]?.signature ?? null, id, completed.length ? "onchain" : "abstain");
      for (const t of completed) db.prepare("INSERT INTO receipt_transactions (receipt_id, signature, batch_index) VALUES (?, ?, ?)")
        .run(receipt.lastInsertRowid, t.signature, t.batchIndex);
      claim.complete();
    })();
    election.invalidate();
    res.json(voterReceipt(ownReceipt(row, id)));
  } catch (error) {
    if (!error.status || [402, 502].includes(error.status)) {
      logError("voter_submission_failed", error);
      return next(fail(503, "The system is temporarily unavailable. Please try again later or contact COMELEC."));
    }
    next(error);
  } finally { claim?.release(); inflight.delete(key); }
});
module.exports = router;
