const express = require("express");
const db = require("../db");
const settings = require("../settings");
const models = require("../models");
const election = require("../election");
const { safeMessage, diagnosticCode } = require("../errors");
const registration = require('../registration-security');

const router = express.Router();

let job = { running: false, step: "", done: 0, total: 0, error: "" };

function fail(res, status, error) {
  return res.status(status).json({ error });
}

function cleanError(error) {
  return safeMessage(error);
}

function loadChain() {
  try {
    return require("../chain");
  } catch (error) {
    const err = new Error(cleanError(error));
    err.status = 503;
    throw err;
  }
}

function asyncRoute(handler) {
  return (req, res, next) => Promise.resolve(handler(req, res, next)).catch(next);
}

function isPublished() {
  const status = settings.get("status", "pending");
  return Boolean(settings.get("election_address")) || ["published", "open", "closed"].includes(status);
}

const publishingIncomplete = () => settings.get("publishing") === "1";
function publishingJob() {
  if (job.running || !publishingIncomplete()) return job;
  let failure = {};
  try { failure = JSON.parse(settings.get("publishing_failure") || "{}"); } catch { /* Older interrupted jobs have no diagnostic record. */ }
  return { ...job, ...failure, running: false,
    error: settings.get("publishing_error") || "Publishing was interrupted. Resume publishing to check Solana and complete the remaining steps." };
}

// Progress polling must not perform a balance RPC or reload the whole election.
router.get("/blockchain/job", (_req, res) => {
  res.set("Cache-Control", "no-store").json({ job: publishingJob(), publishingIncomplete: publishingIncomplete() });
});

function electionId() {
  const existing = Number(settings.get("election_id"));
  if (Number.isSafeInteger(existing) && existing > 0) return existing;
  const next = Date.now();
  settings.set("election_id", next);
  return next;
}

function localChainStatus() {
  const status = settings.get("status", "pending");
  if (status === "open") return 1;
  if (status === "closed") return 2;
  return 0;
}

function statusName(value) {
  return ["published", "open", "closed"][value] ?? "published";
}

function localPositions() {
  const positions = db.prepare("SELECT id, name FROM positions ORDER BY sort_order, id").all();
  const candidates = db
    .prepare("SELECT id, full_name, position_id FROM candidates ORDER BY full_name COLLATE NOCASE")
    .all();

  return positions.map((position) => ({
    ...position,
    candidates: candidates
      .filter((candidate) => candidate.position_id === position.id)
      .map((candidate) => candidate.full_name),
  }));
}

function unusedTokenRows() {
  return db
    .prepare(
      `SELECT t.id, t.code
       FROM voting_tokens t
       JOIN students s ON s.id = t.student_id AND s.active = 1
       WHERE t.used = 0
       ORDER BY t.id`
    )
    .all();
}

const unusedTokens = () => unusedTokenRows().map((row) => row.code);

function tokenCount() {
  return db
    .prepare("SELECT COUNT(*) AS count FROM voting_tokens t JOIN students s ON s.id = t.student_id AND s.active = 1")
    .get().count;
}

function expectedTokenCount() {
  const saved = settings.get("expected_token_count");
  const count = Number(saved);
  return saved !== null && saved !== "" && Number.isSafeInteger(count) && count >= 0 ? count : tokenCount();
}

function archivedElections() {
  return db
    .prepare("SELECT * FROM election_archive ORDER BY election_id DESC")
    .all()
    .map((row) => ({
      electionId: row.election_id,
      title: row.title,
      schoolYear: row.school_year,
      periodStart: row.period_start,
      periodEnd: row.period_end,
      announcement: row.announcement,
      electionAddress: row.election_address,
      archivedAt: row.archived_at,
      ...JSON.parse(row.results_json),
    }));
}

function buildFallback(setupError = "") {
  const positions = localPositions();
  const tokens = unusedTokens();
  const published = isPublished();

  return {
    protocol: settings.get('voting_protocol', 'legacy'),
    wallet: "",
    programId: "",
    balance: null,
    balanceLamports: null,
    balanceError: setupError,
    chainError: setupError,
    cluster: process.env.SOLANA_CLUSTER || 'devnet',
    estimate: { publish: null, perVoter: null, allVoters: null },
    positions: positions.length,
    tokens: tokens.length,
    totalTokens: expectedTokenCount(),
    tokensRegistered: null,
    published,
    publishingIncomplete: publishingIncomplete(),
    chainStatus: null,
    electionAddress: settings.get("election_address", ""),
    job: setupError ? { ...publishingJob(), error: setupError } : publishingJob(),
  };
}

router.get(
  "/blockchain",
  asyncRoute(async (_req, res) => {
    let chain;
    try {
      chain = loadChain();
    } catch (error) {
      return res.json(buildFallback(error.message));
    }

    const positions = localPositions();
    const tokens = unusedTokens();
    const published = isPublished();
    let estimate;
    try { estimate = await chain.estimate(positions.length, registration.modern() ? db.prepare('SELECT COUNT(*) AS n FROM students WHERE active = 1').get().n : tokens.length); }
    catch { estimate = { publish: null, perVoter: null, allVoters: null }; }
    const rounded = value => Number.isFinite(value) ? Number(value.toFixed(6)) : null;
    let balance;
    let connectionError = "";
    try { balance = await chain.balance(); }
    catch (error) { connectionError = cleanError(error); }

    const data = {
      cluster: process.env.SOLANA_CLUSTER || 'devnet',
      protocol: settings.get('voting_protocol', 'legacy'),
      wallet: chain.authority.toBase58(),
      programId: chain.programId.toBase58(),
      balance: balance === undefined ? null : Number((balance / 1e9).toFixed(9)),
      balanceLamports: balance ?? null,
      balanceError: connectionError,
      chainError: "",
      estimate: {
        publish: rounded(estimate.publish),
        perVoter: rounded(estimate.perVoter),
        allVoters: rounded(estimate.allVoters),
      },
      positions: positions.length,
      tokens: tokens.length,
      totalTokens: expectedTokenCount(),
      tokensRegistered: null,
      published,
      publishingIncomplete: publishingIncomplete(),
      chainStatus: localChainStatus(),
      electionAddress: settings.get("election_address", ""),
      job: publishingJob(),
    };
    data.explorerLinks = { wallet: chain.explorerTx(chain.authority.toBase58()).replace('/tx/', '/address/'),
      program: chain.explorerTx(chain.programId.toBase58()).replace('/tx/', '/address/'),
      election: data.electionAddress ? chain.explorerTx(data.electionAddress).replace('/tx/', '/address/') : null };
    if (registration.modern()) {
      try {
        const c = chain.receiptContext();
        const balance = await c.connection.getBalance(c.feeKeypair.publicKey);
        data.feePayer = { address: c.feeKeypair.publicKey.toBase58(), balance: balance / 1e9,
          lowBalance: balance / 1e9 < Number(process.env.FEE_PAYER_LOW_SOL || 0.1) };
      } catch { data.feePayer = { balance: null, error: 'Fee payer configuration or RPC is unavailable.' }; }
      try {
        const c = chain.receiptContext();
        const account = await c.connection.getAccountInfo(c.program.programId, 'confirmed');
        data.programExecutable = !!account?.executable;
        data.programError = data.programExecutable ? '' : 'The configured voting program is not deployed or executable on this network. Deploy the matching program before publishing.';
      } catch { data.programExecutable = null; data.programError = 'The voting program could not be checked. Verify the RPC connection and configured program ID.'; }
    }

    if (published) {
      try {
        const result = await election.snapshot();
        data.chainStatus = result.status;
        data.tokensRegistered = result.tokensRegistered;
        data.totalTokens = expectedTokenCount();
        data.electionAddress = result.electionAddress;
        data.electionAuthority = result.authority || "";
        settings.set("status", statusName(result.status));
        settings.set("election_address", result.electionAddress);
        if (result.authority && result.authority !== chain.authority.toBase58()) {
          data.chainError = "The configured wallet can read this election, but it is not the authority wallet that published it. Use the original wallet or start a new election with this wallet before sending blockchain transactions.";
        }
      } catch (error) {
        data.chainError = cleanError(error);
      }
      if (registration.modern()) {
        try { data.receiptReadiness = await require('../receipt-chain').readiness(electionId()); }
        catch { data.receiptReadiness = { ready: false, blockers: [{ code: 'READINESS_UNAVAILABLE', message: 'Receipt readiness could not be verified. Check the RPC connection and server configuration.' }] }; }
      }
    }

    res.json(data);
  })
);

router.post("/blockchain/publish", (req, res, next) => {
  if (job.running) return fail(res, 409, "A publishing job is already running.");
  const resume = publishingIncomplete();
  if ((isPublished() && !resume) || ["open", "closed"].includes(settings.get("status"))) {
    return fail(res, 409, "The election is already published. Refresh the page to manage its status.");
  }

  let chain;
  try {
    chain = loadChain();
  } catch (error) {
    return next(error);
  }

  const positions = localPositions();
  const tokenRows = unusedTokenRows();
  const tokens = tokenRows.map((row) => row.code);
  if (!positions.length) return fail(res, 400, "Add a position first.");
  if (positions.some((position) => position.candidates.length === 0)) {
    return fail(res, 400, "Each position requires at least one candidate.");
  }
  if (positions.some((position) => position.candidates.length > 10 || Buffer.byteLength(position.name, 'utf8') > 32 ||
      position.candidates.some((name) => Buffer.byteLength(name, 'utf8') > 40))) {
    return fail(res, 400, 'The ballot exceeds contract limits: at most 10 candidates per position, 32 UTF-8 bytes per position name and 40 per candidate name.');
  }
  if (Buffer.byteLength(settings.get('title', 'SSLG Election 2026'), 'utf8') > 64) return fail(res, 400, 'Election title must not exceed 64 UTF-8 bytes.');
  if (!registration.modern() && !tokens.length) return fail(res, 400, "Generate unused voting tokens first.");
  const modern = registration.modern();
  if (modern) {
    try { chain.receiptContext(); } catch (error) { return next(error); }
    if (positions.length > 20) return fail(res, 400, 'Receipt voting supports at most 20 positions per ballot.');
  }

  // A recovery must keep the original ID, ballot order and token roster. Never
  // clear the lock or generate another ID to get around an uncertain RPC result.
  if (resume && (!Number.isSafeInteger(Number(settings.get("election_id"))) || Number(settings.get("election_id")) <= 0)) {
    return fail(res, 409, "The interrupted election ID is missing. Contact COMELEC; do not reset the election.");
  }
  const id = electionId();
  const title = settings.get("title", "SSLG Election 2026");
  const plan = { electionId: id, title, positions, tokenIds: tokenRows.map((row) => row.id) };
  if (resume) {
    const savedPlan = settings.get("publishing_plan");
    const savedMap = models.chainMap();
      if ((!modern && expectedTokenCount() !== tokens.length) || !savedMap ||
        JSON.stringify(savedMap) !== JSON.stringify(models.localMap()) ||
        (savedPlan && savedPlan !== JSON.stringify(plan))) {
      return fail(res, 409, "The ballot or eligible token roster changed after publishing started. Contact COMELEC to reconcile the original setup.");
    }
  }
  db.transaction(() => {
    if (!resume) models.saveChainMap();
    settings.set("publishing", "1");
    settings.set("publishing_plan", JSON.stringify(plan));
    settings.set("publishing_error", "");
    settings.set("publishing_failure", "");
    settings.set("expected_token_count", tokens.length);
  })();
  job = { running: true, step: resume ? "Checking existing election" : "Creating election", done: 0, total: tokens.length, error: "" };
  res.status(202).json({ ok: true, job });

  setImmediate(async () => {
    try {
      const electionAddress = await chain.createElection(id, title, positions);
      settings.set("election_address", electionAddress);

      job = { ...job, step: modern ? 'Configuring relayer' : 'Registering tokens' };
      const done = modern ? (await require('../receipt-chain').configure(id), 0) : await chain.registerTokens(id, tokens, (count) => {
        job = { ...job, done: count };
      });
      if (modern) await require('../receipt-chain').assertReady(id);

      job = { ...job, step: "Verifying election" };
      const result = await chain.results(id);
      const verified = modern ? null : await chain.verifyTokens(id, tokens);
      if (result.status !== 0 || result.authority !== chain.authority.toBase58() ||
          result.title !== title || result.tokensRegistered !== (modern ? 0 : tokens.length) || (!modern && !verified.complete)) {
        throw Object.assign(new Error("Publication verification failed."), { status: 409, code: "PUBLICATION_MISMATCH" });
      }
      await models.verifiedChainMap(result);
      db.transaction(() => {
        settings.set("status", "published");
        settings.set("publishing", "0");
        settings.set("publishing_error", "");
        settings.set("publishing_failure", "");
      })();
      election.invalidate();
      job = { running: false, step: "Done", done, total: tokens.length, error: "" };
    } catch (error) {
      const message = cleanError(error);
      const failure = { step: job.step, done: job.done, total: job.total, errorCode: diagnosticCode(error) };
      job = { ...job, ...failure, running: false, error: message };
      // A database failure must not throw again from this async catch and
      // terminate the process. The in-memory failure remains available.
      try {
        settings.set("publishing_error", message);
        settings.set("publishing_failure", JSON.stringify(failure));
      } catch { /* Preserve the original failure, without printing raw database errors. */ }
      console.error(JSON.stringify({ event: "publication_failed", status: error?.status || 500, ...failure }));
    }
  });
});

router.post(
  "/blockchain/new-election",
  asyncRoute(async (_req, res) => {
    if (job.running) return fail(res, 409, "A publishing job is already running.");
    if (!isPublished()) return fail(res, 409, "There is no published election to close and archive.");
    if (db.prepare("SELECT 1 FROM voting_tokens WHERE state = 'VOTING'").get()) return fail(res, 409, 'Reconcile processing votes before starting the next election.');

    const previousId = Number(settings.get("election_id"));
    if (!Number.isSafeInteger(previousId) || previousId <= 0) {
      return fail(res, 409, "The current election ID could not be found.");
    }

    const chain = loadChain();
    const result = await chain.results(previousId);
    if (result.status !== 2) {
      return fail(res, 409, "Close the current election on the blockchain first.");
    }

    const nextId = Math.max(Date.now(), previousId + 1);
    if (!Number.isSafeInteger(nextId)) return fail(res, 500, "Unable to create a new election ID.");

    const archiveResult = {
      status: result.status,
      tokensRegistered: result.tokensRegistered,
      positions: result.positions,
      explorerLinks: { election: chain.explorerTx(result.electionAddress).replace('/tx/', '/address/') },
    };
    db.transaction(() => {
      db.prepare(
        `INSERT OR IGNORE INTO election_archive
         (election_id, title, school_year, period_start, period_end, announcement, election_address, results_json)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        previousId,
        result.title,
        settings.get("school_year", ""),
        settings.get("period_start", ""),
        settings.get("period_end", ""),
        settings.get("announcement", ""),
        result.electionAddress,
        JSON.stringify(archiveResult)
      );
      db.prepare("UPDATE voting_tokens SET used = 0, used_at = NULL").run();
      db.prepare("UPDATE voting_tokens SET state = 'ACTIVE', retry_count = 0, lock_until = 0, lock_owner = NULL WHERE state = 'USED'").run();
      db.prepare("DELETE FROM voter_sessions").run();
      db.prepare("UPDATE students SET has_voted = 0, voted_at = NULL").run();
      db.prepare("UPDATE students SET registration_status = CASE WHEN EXISTS (SELECT 1 FROM voting_tokens t WHERE t.student_id = students.id AND t.state = 'ACTIVE') THEN 'VERIFIED' ELSE 'NOT_REGISTERED' END").run();
      db.prepare('UPDATE registration_challenges SET consumed = 1').run();
      settings.set('registration_open', '0');
      settings.set("election_id", nextId);
      settings.set("election_address", "");
      settings.set("status", "pending");
      settings.set("expected_token_count", "");
      settings.set("chain_map", "");
      settings.set("publishing", "0");
      settings.set("publishing_plan", "");
      settings.set("publishing_error", "");
      settings.set("publishing_failure", "");
    })();

    election.invalidate();
    res.json({
      ok: true,
      electionId: nextId,
      archivedElectionId: previousId,
      archivedResults: archiveResult,
    });
  })
);

router.post(
  "/status",
  asyncRoute(async (req, res) => {
    const status = String(req.body?.status ?? "");
    const nextStatus = { open: 1, closed: 2 }[status];
    if (!nextStatus) return fail(res, 400, "Invalid status.");
    if (job.running || (status === "open" && publishingIncomplete())) {
      return fail(res, 409, "Complete publishing before changing the election status.");
    }
    if (!isPublished()) return fail(res, 409, "The election has not been published yet.");

    const chain = loadChain();
    if (status === 'open' && registration.modern()) await require('../receipt-chain').assertReady(electionId());
    if (status === "open" && !registration.modern()) {
      const result = await chain.results(electionId());
      const expectedTokens = expectedTokenCount();
      const registeredTokens = await chain.verifyTokens(electionId(), unusedTokens());
      if (result.tokensRegistered !== expectedTokens || !registeredTokens.complete) {
        return fail(
          res,
          409,
          `Voting cannot be opened: ${registeredTokens.registered} of ${registeredTokens.total} eligible tokens are registered on the blockchain.`
        );
      }
    }
    await chain.setStatus(electionId(), nextStatus);
    settings.set("status", status);
    if (status === 'closed') settings.set('registration_open', '0');
    election.invalidate();
    res.json({ status, chainStatus: nextStatus });
  })
);

router.get(
  "/results",
  asyncRoute(async (_req, res) => {
    const archive = archivedElections();
    if (!isPublished()) return res.json({ published: false, positions: [], archivedElections: archive });

    const result = await election.snapshot();
    settings.set("status", statusName(result.status));
    settings.set("election_address", result.electionAddress);
    res.json({ published: true, ...result, archivedElections: archive,
      explorerLinks: { election: loadChain().explorerTx(result.electionAddress).replace('/tx/', '/address/') } });
  })
);

router.use((error, req, res, next) => {
  if (req.method !== "POST" || req.path !== "/blockchain/publish") return next(error);
  const code = diagnosticCode(error);
  console.error(JSON.stringify({ event: "publication_preparation_failed", status: error?.status || 500, code }));
  res.status(error?.status || 500).json({ error: `${safeMessage(error)} (Preparing publication; code: ${code})` });
});

module.exports = router;
