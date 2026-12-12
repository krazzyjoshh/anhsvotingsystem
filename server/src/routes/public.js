const express = require("express");
const db = require("../db");
const settings = require("../settings");
const election = require("../election");
const { publicReceipt } = require("../receipts");
const { safeMessage } = require("../errors");
const router = express.Router();
router.use((_req, res, next) => { res.set("Cache-Control", "no-store"); next(); });
router.get('/network', (_req, res) => {
  const network = require('../solana-network');
  try {
    const c = network.config();
    let payment;
    try { const w = require('../wallet-config').config(); payment = { configured: true, treasury: w.treasury.toBase58(), amountLamports: w.amount }; }
    catch (error) { payment = { configured: false, error: error.message }; }
    res.json({ cluster: c.cluster, genesisHash: network.health()?.genesisHash || null, commitment: c.commitment, programId: process.env.SOLANA_PROGRAM_ID || null, payment });
  } catch { res.status(503).json({ error: 'Solana network configuration is incomplete.' }); }
});

async function status() {
  const published = election.published();
  let result = null;
  let blockchainError = "";
  if (published) {
    try { result = await election.snapshot(); }
    catch (error) { blockchainError = safeMessage(error); }
  }
  const students = db.prepare("SELECT COUNT(*) AS n FROM students").get().n;
  const activeStudents = db.prepare("SELECT COUNT(*) AS n FROM students WHERE active = 1").get().n;
  const id = Number(settings.get("election_id"));
  const votesCast = db.prepare("SELECT COUNT(*) AS n FROM receipts WHERE election_id = ?").get(id).n;
  const tokensRegistered = result?.tokensRegistered ?? (published ? null : 0);
  const savedStatus = settings.get("status", "pending");
  return { title: result?.title ?? settings.get("title", "SSLG Election"),
    status: result ? election.statusName(result.status) : ["open", "closed"].includes(savedStatus) ? savedStatus : "pending",
    published, tokensRegistered, votesCast, blockchainError,
    students, activeStudents,
    turnoutPercent: activeStudents ? Math.round(votesCast / activeStudents * 10000) / 100 : 0,
    schoolYear: settings.get("school_year", ""), periodStart: settings.get("period_start", ""),
    periodEnd: settings.get("period_end", ""), announcement: settings.get("announcement", "") };
}
async function results() {
  if (!election.published()) return { published: false, status: "pending", positions: [], resultsVisible: false,
    electionAddress: "", programId: "" };
  const result = await election.snapshot();
  const chain = require('../chain');
  const resultsVisible = process.env.PUBLIC_LIVE_RESULTS !== "false" || result.status === 2;
  return { ...result, published: true, status: election.statusName(result.status), resultsVisible,
    programId: chain.programId.toBase58(),
    explorerLinks: { election: chain.explorerTx(result.electionAddress).replace('/tx/', '/address/'),
      program: chain.explorerTx(chain.programId.toBase58()).replace('/tx/', '/address/') },
    positions: result.positions.map((p) => ({ ...p,
      candidates: p.candidates.map((c) => resultsVisible ? { name: c.name, votes: c.votes } : { name: c.name }) })) };
}
router.get("/status", async (_req, res) => res.json(await status()));
router.get("/results", async (_req, res) => res.json(await results()));
// Compatibility endpoint shares the same cached RPC snapshot.
router.get("/election", async (_req, res) => res.json({ ...await status(), ...await results(),
  schoolYear: settings.get("school_year", ""), periodStart: settings.get("period_start", ""),
  periodEnd: settings.get("period_end", ""), announcement: settings.get("announcement", "") }));
router.get("/receipt/:code", (req, res) => {
  const code = String(req.params.code).trim().toUpperCase();
  const receipt = /^(?:[A-Z0-9]{12}|[A-F0-9]{18})$/.test(code)
    ? db.prepare("SELECT id, receipt_code, created_at, kind, solana_signature FROM receipts WHERE receipt_code = ?").get(code) : null;
  res.json(publicReceipt(receipt));
});
module.exports = router;
