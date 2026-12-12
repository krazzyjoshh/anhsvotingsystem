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
const registration = require('../registration-security');
const router = express.Router();
const fail = (status, message, code) => Object.assign(new Error(message), { status, code });
router.use((_req, res, next) => { res.set("Cache-Control", "no-store"); next(); });
const tokenHash = (code) => crypto.createHmac("sha256", process.env.TOKEN_PEPPER).update(code).digest("hex");
const makeCode = () => crypto.randomBytes(9).toString("hex").toUpperCase().slice(0, 12);
const failures = new Map();
const recent = (ip) => (failures.get(ip) ?? []).filter((t) => Date.now() - t < 60_000);
const recordFail = (ip) => {
  for (const [key, attempts] of failures) if (!attempts.some((t) => Date.now() - t < 60_000)) failures.delete(key);
  failures.set(ip, [...recent(ip), Date.now()]);
};

function loadToken(tokenId, allowUsed = false) {
  const row = db.prepare(`SELECT t.*, s.active AS student_active, s.has_voted AS student_voted FROM voting_tokens t
    LEFT JOIN students s ON s.id = t.student_id WHERE t.id = ?`).get(tokenId);
  if (!row) throw fail(401, "Token not found.");
  if (row.state === 'REVOKED') throw fail(401, 'This token is no longer active.');
  if (row.used && !allowUsed) throw fail(409, "This token has already been used.", "TOKEN_USED");
  if (row.student_voted && !allowUsed) throw fail(409, 'This student has already voted.', 'TOKEN_USED');
  if (!row.student_id || !row.student_active) throw fail(403, "The student is inactive. Contact COMELEC.");
  return row;
}
function sessionElection(req) {
  const id = election.electionId();
  if (req.voterElectionId !== id) throw fail(401, "This is a different election. Log in again with your token.", 'VOTE_SESSION');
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
router.post("/login", registration.csrf, async (req, res) => {
  registration.rateLimit(`vote-token:${req.ip}`,30,600000);
  const verification = require('./vote-verification');
  const challenge = db.prepare('SELECT student_id FROM vote_email_verifications WHERE id=?').get(String(req.body?.verificationId || '').slice(0,128));
  if (!challenge) throw fail(401, 'Confirm your email before entering your own voting token.');
  verification.confirmed(req.body.verificationId, challenge.student_id);
  if (recent(req.ip).length >= 10) throw fail(429, "Too many failed attempts. Please wait one minute.");
  const code = String(req.body?.token ?? "").trim().toUpperCase();
  const found = /^[A-F0-9]{32}$/.test(code) ? db.prepare("SELECT id FROM voting_tokens WHERE token_hash = ?").get(registration.tokenHash(code)) :
    /^[A-Z0-9]{8}$/.test(code) ? db.prepare("SELECT id FROM voting_tokens WHERE source = 'legacy' AND code = ?").get(code) : null;
  if (!found) { recordFail(req.ip); throw fail(401, "Invalid token. Please check it and try again."); }
  const owner = loadToken(found.id);
  if (owner.student_id !== challenge.student_id) { recordFail(req.ip); throw fail(401, 'Invalid token. Please check it and try again.'); }
  const id = election.electionId();
  await openElection();
  if (election.electionId() !== id) throw fail(409, "The election changed. Please try again.");
  loadToken(found.id);
  const token = db.transaction(() => {
    verification.confirmed(req.body.verificationId, owner.student_id);
    loadToken(found.id);
    const session = voterSessions.create(found.id, id, registration.modern() ? registration.nullifier(code, id) : undefined, true);
    const claimed = db.prepare("UPDATE vote_email_verifications SET consumed=1 WHERE id=? AND consumed=0 AND status='confirmed'").run(req.body.verificationId);
    if (!claimed.changes) throw fail(401,'Start email verification again.');
    return session;
  })();
  res.json({ token });
});
router.post("/logout", requireVoter, (req, res) => {
  voterSessions.release(req.tokenId, req.voterSessionId);
  res.json({ ok: true });
});
router.get("/me", requireVoter, async (req, res) => {
  sessionElection(req); loadToken(req.tokenId); await openElection();
  const student = models.tokenStudent(req.tokenId);
  // Explicit whitelist: no participation, token codes, hashes or choices.
  res.json({ title: settings.get("title", ""), student: {
    fullName: [student.first_name, student.given_name, student.last_name].filter(Boolean).join(" "),
    grade: student.grade, section: student.section } });
});
router.get("/ballot", requireVoter, async (req, res) => {
  sessionElection(req); loadToken(req.tokenId); await openElection();
  res.json({ title: settings.get("title", ""), positions: await ballotPositions() });
});
router.get("/receipt", requireVoter, (req, res) => {
  const id = sessionElection(req);
  const row = loadToken(req.tokenId, true);
  const receipt = registration.modern() ? require('../wallet-voting').receipt(id, req.voterNullifier) : ownReceipt(row, id);
  if (!receipt) throw fail(404, "No completed receipt yet.");
  res.json(voterReceipt(receipt));
});

const wallet = require('../wallet-voting');
router.use('/wallet', registration.csrf);
function walletAction(handler) {
  return async (req, res, next) => {
    try {
      sessionElection(req);
      registration.rateLimit('wallet:' + req.voterElectionId + ':' + req.tokenId, 90, 60000);
      const result = await wallet.exclusive(req, () => handler(req));
      res.json(result);
    } catch (error) { next(wallet.safe(error)); }
  };
}
router.get('/wallet/balance', requireVoter, walletAction(req => wallet.info(req.query.wallet)));
router.post('/wallet/prepare', requireVoter, walletAction(async req => {
  if (registration.modern()) throw fail(410,'Voting is funded by the school. Submit your ballot without connecting a wallet.','VOTE_SPONSORED');
  const row = loadToken(req.tokenId, true);
  if (!election.published()) throw fail(403, 'The election is not published.');
  const snapshot = await election.snapshot({ fresh: true });
  return wallet.prepare(req, row, await ballotPositions(snapshot), snapshot.status);
}));
router.post('/wallet/broadcast', requireVoter, walletAction(wallet.broadcast));
router.get('/wallet/intents/:id', requireVoter, walletAction(req => wallet.status(req, req.params.id)));
// Previously signed wallet intents may finish; new votes are signed and funded
// by the configured school relayer, after the same verified voter session.
router.post('/submit', requireVoter, registration.csrf, async (req,res,next)=>{
  if(req.body?.intentId)return walletAction(wallet.confirm)(req,res,next);
  const sponsored=require('../sponsored-voting');
  try{
    sessionElection(req);
    registration.rateLimit(`sponsored-submit:${req.voterElectionId}:${req.tokenId}`,15,60000);
    if(!registration.modern())throw fail(409,'This election does not support school-funded voting.','VOTE_PROTOCOL');
    if(!req.body || typeof req.body!=='object' || Array.isArray(req.body) || !req.body.selections || typeof req.body.selections!=='object' || Array.isArray(req.body.selections) || Object.keys(req.body).some(key=>key!=='selections'))
      throw fail(400,'Submit a completed ballot.','VOTE_BALLOT');
    const snapshot=await election.snapshot({fresh:true});
    res.json(await sponsored.submit(req,await ballotPositions(snapshot),snapshot.status));
  }catch(error){next(sponsored.safe(error));}
});
router.get('/submission',requireVoter,async(req,res,next)=>{
  const sponsored=require('../sponsored-voting');
  try{sessionElection(req);registration.rateLimit(`sponsored-status:${req.voterElectionId}:${req.tokenId}`,90,60000);res.json(await sponsored.status(req));}
  catch(error){next(sponsored.safe(error));}
});
// This constrained read proxy keeps dedicated RPC credentials on the server.
// Signed transactions use /wallet/broadcast, which checks the exact intent.
router.post('/wallet/rpc', requireVoter, async (req, res, next) => {
  try {
    registration.rateLimit('wallet-rpc:' + req.tokenId, 90, 60000);
    const body = req.body;
    const methods = ['getVersion','getGenesisHash','getSlot','getBalance','getBlockHeight','getLatestBlockhash','getSignatureStatuses','getFeeForMessage','isBlockhashValid'];
    if (!body || body.jsonrpc !== '2.0' || !methods.includes(body.method) || !Array.isArray(body.params || []) || JSON.stringify(body).length > 4096)
      throw fail(400, 'Unsupported wallet RPC request.');
    const network = require('../solana-network');
    const rpc = await require('../rpc-fetch').createRpcFetch()(network.config().endpoint, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    });
    if (!rpc.ok) throw fail(503, 'Solana RPC is unavailable.');
    const result = await rpc.json();
    if (result.error) return res.json({ jsonrpc: '2.0', id: body.id, error: { code: -32603, message: 'Solana RPC rejected the request.' } });
    if (!Object.hasOwn(result,'result')) throw fail(503,'Solana RPC returned an invalid response.');
    res.json({ jsonrpc: '2.0', id: body.id, result: result.result });
  } catch (error) { next(wallet.safe(error)); }
});
module.exports = router;
