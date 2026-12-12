const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const anchor = require("@anchor-lang/core");
const { createRpcFetch } = require("./rpc-fetch");

let context;

function loadContext() {
  if (context) return context;

  const { RPC_URL, WALLET_PATH, TOKEN_PEPPER, AUTHORITY_SECRET_KEY } = process.env;
  if (!process.env.SOLANA_RPC_URL && !RPC_URL) throw Object.assign(new Error('SOLANA_RPC_URL is required.'), { status: 503 });
  if (!TOKEN_PEPPER || (!WALLET_PATH && !AUTHORITY_SECRET_KEY)) {
    throw Object.assign(new Error("WALLET_PATH or TOKEN_PEPPER is missing from .env"), { status: 503 });
  }
  const walletPath = WALLET_PATH ? (path.isAbsolute(WALLET_PATH) ? WALLET_PATH : path.resolve(__dirname, "..", WALLET_PATH)) : null;
  if (!AUTHORITY_SECRET_KEY && typeof fs.existsSync === "function" && !fs.existsSync(walletPath)) {
    throw Object.assign(new Error(`Wallet file not found: ${walletPath}`), { status: 503 });
  }

  const keypair = anchor.web3.Keypair.fromSecretKey(
    Uint8Array.from(JSON.parse(AUTHORITY_SECRET_KEY || fs.readFileSync(walletPath, "utf8")))
  );
  const connection = new anchor.web3.Connection(process.env.SOLANA_RPC_URL || RPC_URL, {
    commitment: "confirmed",
    disableRetryOnRateLimit: true,
    fetch: createRpcFetch(),
  });
  const provider = new anchor.AnchorProvider(connection, new anchor.Wallet(keypair), {
    commitment: "confirmed",
  });
  anchor.setProvider(provider);

  const idl = JSON.parse(
    fs.readFileSync(path.join(__dirname, "..", "..", "chain", "target", "idl", "voting_system.json"), "utf8")
  );
  if (process.env.SOLANA_PROGRAM_ID) idl.address = process.env.SOLANA_PROGRAM_ID;
  const program = new anchor.Program(idl, provider);

  context = {
    authority: keypair.publicKey,
    connection,
    keypair,
    program,
    provider,
    sys: anchor.web3.SystemProgram.programId,
    tokenPepper: TOKEN_PEPPER,
  };

  return context;
}

function receiptContext() {
  const c = loadContext();
  if (!c.feeKeypair) {
    const raw = process.env.FEE_PAYER_SECRET_KEY;
    if (!raw) throw Object.assign(new Error('FEE_PAYER_SECRET_KEY is required for receipt voting.'), { status: 503 });
    let feeKeypair;
    try { feeKeypair = anchor.web3.Keypair.fromSecretKey(Uint8Array.from(JSON.parse(raw))); }
    catch { throw Object.assign(new Error('Invalid fee payer configuration.'), { status: 503 }); }
    if (feeKeypair.publicKey.equals(c.authority)) {
      throw Object.assign(new Error('The fee payer and election authority must use different keypairs.'), { status: 503 });
    }
    const receiptProgram = new anchor.Program(require('./receipt-idl')(c.program.idl), c.provider);
    c.feeKeypair = feeKeypair;
    c.receiptProgram = receiptProgram;
  }
  return c;
}

// ---------- helpers ----------
const hashToken = (t) =>
  Array.from(
    crypto.createHmac("sha256", loadContext().tokenPepper).update(String(t).trim().toUpperCase()).digest()
  );
const u64 = (n) => new anchor.BN(n).toArrayLike(Buffer, "le", 8);
const find = (seeds) => anchor.web3.PublicKey.findProgramAddressSync(seeds, loadContext().program.programId)[0];

const derivedElectionPda = (id) => find([Buffer.from("election"), u64(id)]);
const electionPda = (id) => {
  // A transferred database may retain a local ID different from the original
  // publishing ID. Use the persisted address for this election's accounts.
  const settings = require("./settings");
  const address = Number(settings.get("election_id")) === Number(id) ? settings.get("election_address") : null;
  return address ? new anchor.web3.PublicKey(address) : derivedElectionPda(id);
};
const positionPda = (el, i) => find([Buffer.from("position"), el.toBuffer(), Buffer.from([i])]);
const tokenPda = (el, h) => find([Buffer.from("token"), el.toBuffer(), Buffer.from(h)]);
const votePda = (pos, h) => find([Buffer.from("vote"), pos.toBuffer(), Buffer.from(h)]);

const send = async (ixs) => {
  const c = loadContext();
  if (require('./settings').get('voting_protocol') !== 'receipt-v2') return c.provider.sendAndConfirm(new anchor.web3.Transaction().add(...ixs));
  const { feeKeypair } = receiptContext();
  const tx = new anchor.web3.Transaction().add(...ixs); tx.feePayer = feeKeypair.publicKey;
  return c.provider.sendAndConfirm(tx, [feeKeypair], { commitment: require('./receipt-chain').commitment() });
};
const sendAdminMethod = async (method) => require('./settings').get('voting_protocol') === 'receipt-v2'
  ? send([await method.instruction()]) : method.rpc();
const explorerTx = (sig) => {
  const cluster = process.env.SOLANA_CLUSTER || 'devnet';
  const query = cluster === 'mainnet-beta' ? '' : cluster === 'localnet' ? `?cluster=custom&customUrl=${encodeURIComponent(process.env.SOLANA_RPC_URL || process.env.RPC_URL || 'http://127.0.0.1:8899')}` : `?cluster=${encodeURIComponent(cluster)}`;
  return `https://explorer.solana.com/tx/${encodeURIComponent(sig)}${query}`;
};

// Ginagawang malinaw na error ang mga error ng blockchain
function wrap(e) {
  if (["PUBLICATION_MISMATCH", "PUBLICATION_NOT_PENDING", "CHAIN_DATA_MISMATCH"].includes(e?.code)) return e;
  const text = [e?.message, e?.error?.errorCode?.code, ...(e?.logs ?? [])].join(" ");
  const err = (status, message) => Object.assign(new Error(message), { status });
  if (/\b429\b|Too Many Requests/i.test(text)) return Object.assign(err(429, "Solana RPC rate limit reached."), { code: "RPC_RATE_LIMITED" });
  if (text.includes("already in use")) return err(409, "This token has already been used.");
  if (text.includes("AccountNotInitialized")) return err(403, "The token is not registered.");
  if (text.includes("ElectionNotOpen")) return err(403, "The election is not open.");
  if (text.includes("InvalidOption")) return err(400, "Invalid candidate.");
  if (/ConstraintHasOne|has one constraint|unauthorized|signature verification failed/i.test(text))
    return err(403, "The configured wallet is not the authority for this election.");
  if (/insufficient (funds|lamports)|no record of a prior credit/i.test(text))
    return err(402, "The wallet has insufficient SOL.");
  if (/Account does not exist or has no data/i.test(text))
    return err(503, "The election account could not be found on the configured Solana network. Check the saved election address and RPC network.");
  return err(502, "Unable to get a response from the blockchain.");
}

// RPC-derived planning estimate. Wallet preparation quotes its exact message;
// confirmed transaction metadata is the final fee authority.
async function estimate(positions, tokens) {
  const c = loadContext(), modern = require('./settings').get('voting_protocol') === 'receipt-v2';
  const feePayer = modern ? receiptContext().feeKeypair.publicKey : c.authority;
  const lifetime = await c.connection.getLatestBlockhash('confirmed');
  const message = new anchor.web3.Transaction({ feePayer, ...lifetime }).add(anchor.web3.SystemProgram.transfer({
    fromPubkey: c.authority, toPubkey: anchor.web3.SystemProgram.programId, lamports: 0 })).compileMessage();
  const [electionRent, positionRent, relayRent, receiptRent, fee] = await Promise.all([
    ...[114, 605, 72, 9].map(size => c.connection.getMinimumBalanceForRentExemption(size)),
    c.connection.getFeeForMessage(message, 'confirmed'),
  ]);
  if (!Number.isSafeInteger(fee.value)) throw Object.assign(new Error('RPC fee quote unavailable.'), { status: 503 });
  if (modern) {
    const publish = electionRent + positions * positionRent + relayRent + (positions + 2) * fee.value;
    const perVoter = (receiptRent + fee.value) / 1e9;
    return { publish: publish / 1e9, perVoter, allVoters: perVoter * tokens };
  }
  const txs = 1 + positions + Math.ceil(tokens / 6);
  const publish = electionRent + positions * positionRent + tokens * receiptRent + txs * fee.value;
  const perVoter = positions * receiptRent + Math.ceil(positions / 6) * fee.value;
  return { publish: publish / 1e9, perVoter: perVoter / 1e9, allVoters: (perVoter * tokens) / 1e9 };
}

const balance = async () => {
  try {
    const { connection, authority } = loadContext();
    return await connection.getBalance(authority);
  } catch (error) { throw wrap(error); }
};

// ---------- mga operasyon ----------
const publicationMismatch = () => Object.assign(new Error("Election setup does not match Solana."), {
  status: 409, code: "PUBLICATION_MISMATCH",
});

async function createElection(electionId, title, positions) {
  try {
    const { program, authority, sys } = loadContext();
    const el = electionPda(electionId);
    // Only a successful null read proves absence. An RPC failure must not start
    // a replacement election. Deterministic PDAs also protect uncertain retries.
    const existing = await program.account.election.fetchNullable(el, "confirmed");
    if (existing) {
      if (!existing.authority.equals(authority) || existing.title !== title || existing.positionCount > positions.length) {
        throw publicationMismatch();
      }
      if (existing.status !== 0) throw Object.assign(new Error("Election is no longer pending."), {
        status: 409, code: "PUBLICATION_NOT_PENDING",
      });
      // Validate every existing position before submitting any new instruction.
      for (let i = 0; i < existing.positionCount; i++) {
        const saved = await program.account.position.fetch(positionPda(el, i), "confirmed");
        const expected = positions[i];
        if (!saved.election.equals(el) || saved.index !== i || saved.name !== expected.name ||
            saved.candidates.length !== expected.candidates.length ||
            saved.candidates.some((name, k) => name !== expected.candidates[k])) throw publicationMismatch();
      }
    } else {
      if (!el.equals(derivedElectionPda(electionId))) throw publicationMismatch();
      await sendAdminMethod(program.methods
        .createElection(new anchor.BN(electionId), title)
        .accountsPartial({ election: el, authority, systemProgram: sys }));
    }
    for (let i = existing?.positionCount ?? 0; i < positions.length; i++) {
      await sendAdminMethod(program.methods
        .addPosition(positions[i].name, positions[i].candidates)
        .accountsPartial({ election: el, position: positionPda(el, i), authority, systemProgram: sys }));
    }
    return el.toBase58();
  } catch (e) {
    throw wrap(e);
  }
}

async function registerTokens(electionId, tokens, onProgress = () => {}) {
  try {
    const { program, authority, sys, connection } = loadContext();
    const el = electionPda(electionId);
    const election = await program.account.election.fetch(el, "confirmed");
    if (!election.authority.equals(authority)) throw publicationMismatch();
    if (election.status !== 0) throw Object.assign(new Error("Election is no longer pending."), {
      status: 409, code: "PUBLICATION_NOT_PENDING",
    });
    const missing = [];
    let done = 0;
    // Reconcile the whole roster before writing. Counts alone cannot prove
    // that the correct tokens were registered by an earlier partial attempt.
    for (let i = 0; i < tokens.length; i += 100) {
      const chunk = tokens.slice(i, i + 100).map((token) => ({ hash: hashToken(token) }));
      const accounts = await connection.getMultipleAccountsInfo(chunk.map(({ hash }) => tokenPda(el, hash)), "confirmed");
      if (accounts.length !== chunk.length) throw publicationMismatch();
      accounts.forEach((account, index) => {
        if (!account) return missing.push(chunk[index].hash);
        if (!account.owner.equals(program.programId)) throw publicationMismatch();
        // Decode with the real discriminator; an arbitrary funded PDA is not a token.
        program.coder.accounts.decode("tokenRecord", account.data);
        done++;
      });
    }
    if (done !== election.tokenCount) throw publicationMismatch();
    onProgress(done);
    const CHUNK = 6;
    for (let i = 0; i < missing.length; i += CHUNK) {
      const ixs = [];
      for (const h of missing.slice(i, i + CHUNK)) {
        ixs.push(
          await program.methods
            .registerToken(h)
            .accountsPartial({ election: el, tokenRecord: tokenPda(el, h), authority, systemProgram: sys })
            .instruction()
        );
      }
      await send(ixs);
      done += ixs.length;
      onProgress(done);
    }
    return done;
  } catch (e) {
    throw wrap(e);
  }
}

async function verifyTokens(electionId, tokens) {
  const { connection } = loadContext();
  const el = electionPda(electionId);
  let registered = 0;
  const CHUNK = 100;
  for (let i = 0; i < tokens.length; i += CHUNK) {
    const addresses = tokens.slice(i, i + CHUNK).map((token) => {
      const hash = hashToken(token);
      return tokenPda(el, hash);
    });
    const accounts = await connection.getMultipleAccountsInfo(addresses, "confirmed");
    registered += accounts.filter(Boolean).length;
  }
  return { registered, total: tokens.length, complete: registered === tokens.length };
}

async function setStatus(electionId, status) {
  try {
    const { program, authority } = loadContext();
    await sendAdminMethod(program.methods
      .setStatus(status)
      .accountsPartial({ election: electionPda(electionId), authority }));
  } catch (e) {
    throw wrap(e);
  }
}

// Isang transaksyon, lahat o wala. Hanggang 6 na posisyon.
async function vote(electionId, token, selections, onPrepared = () => {}) {
  if (!selections?.length || selections.length > 6)
    throw Object.assign(new Error("A maximum of 6 positions is allowed per transaction."), { status: 400 });
  try {
    const { program, authority, connection, keypair, sys } = loadContext();
    const el = electionPda(electionId);
    const h = hashToken(token);
    const ixs = [];
    for (const s of selections) {
      const pos = positionPda(el, s.positionIndex);
      ixs.push(
        await program.methods
          .castVote(h, s.candidateIndex)
          .accountsPartial({
            election: el,
            position: pos,
            tokenRecord: tokenPda(el, h),
            voteRecord: votePda(pos, h),
            authority,
            systemProgram: sys,
          })
          .instruction()
      );
    }
    const lifetime = await connection.getLatestBlockhash("confirmed");
    const tx = new anchor.web3.Transaction({ feePayer: authority, ...lifetime }).add(...ixs);
    tx.sign(keypair);
    const signature = anchor.utils.bytes.bs58.encode(tx.signature);
    // Persist only signature/lifetime BEFORE broadcast, so a restart is recoverable.
    await onPrepared({ signature, lastValidBlockHeight: lifetime.lastValidBlockHeight });
    await connection.sendRawTransaction(tx.serialize());
    const confirmation = await connection.confirmTransaction({ signature, ...lifetime }, "confirmed");
    if (confirmation.value.err) throw Object.assign(new Error("Transaction failed."), { status: 502 });
    return { signature, explorer: explorerTx(signature) };
  } catch (e) {
    throw wrap(e);
  }
}

async function results(electionId) {
  try {
    const { program, connection } = loadContext();
    const el = electionPda(electionId);
    const e = await program.account.election.fetch(el);
    const positions = [];
    // One batch replaces a parallel RPC call for every office (13 in the
    // current ballot). Keep batches within Solana's 100-account limit.
    for (let start = 0; start < e.positionCount; start += 100) {
      const addresses = Array.from({ length: Math.min(100, e.positionCount - start) }, (_, i) => positionPda(el, start + i));
      const accounts = await connection.getMultipleAccountsInfo(addresses, "confirmed");
      if (accounts.length !== addresses.length) throw Object.assign(new Error("Incomplete position batch."), { status: 503, code: "CHAIN_DATA_MISMATCH" });
      accounts.forEach((account, offset) => {
        if (!account || !account.owner.equals(program.programId)) throw Object.assign(new Error("Invalid position account."), { status: 503, code: "CHAIN_DATA_MISMATCH" });
        const p = program.coder.accounts.decode("position", account.data);
        const index = start + offset;
        if (!p.election.equals(el) || p.index !== index) throw Object.assign(new Error("Position belongs to another election."), { status: 503, code: "CHAIN_DATA_MISMATCH" });
        positions.push({ index, name: p.name,
          candidates: p.candidates.map((name, k) => ({ name, votes: p.votes[k].toNumber() })) });
      });
    }
    return {
      title: e.title,
      status: e.status,
      authority: e.authority.toBase58(),
      tokensRegistered: e.tokenCount,
      positions,
      electionAddress: el.toBase58(),
    };
  } catch (e) {
    throw wrap(e);
  }
}

async function signatureStatuses(signatures) {
  const { connection } = loadContext();
  const statuses = [];
  for (let i = 0; i < signatures.length; i += 256) {
    const response = await connection.getSignatureStatuses(signatures.slice(i, i + 256), { searchTransactionHistory: true });
    statuses.push(...response.value);
  }
  return statuses;
}

// Decode confirmed batches in memory only. Never persist their instruction data.
async function matchesVoteTransaction(signature, electionId, token, selections) {
  const { connection, program, authority } = loadContext();
  const tx = await connection.getTransaction(signature, { commitment: "confirmed", maxSupportedTransactionVersion: 0 });
  if (!tx || tx.meta?.err) return false;
  const message = tx.transaction.message;
  const instructions = message.instructions;
  if (!instructions || instructions.length !== selections.length) return false;
  const el = electionPda(electionId);
  const h = hashToken(token);
  return instructions.every((ix, i) => {
    if (!message.accountKeys[ix.programIdIndex].equals(program.programId)) return false;
    const decoded = program.coder.instruction.decode(ix.data, "base58");
    const expected = selections[i];
    const accounts = ix.accounts.map((index) => message.accountKeys[index]);
    return decoded?.name === "castVote" && decoded.data.candidateIndex === expected.candidateIndex &&
      Buffer.from(decoded.data.tokenHash).equals(Buffer.from(h)) &&
      accounts[0]?.equals(el) && accounts[1]?.equals(positionPda(el, expected.positionIndex)) &&
      accounts[2]?.equals(tokenPda(el, h)) && accounts[4]?.equals(authority);
  });
}
const blockHeight = (commitment = 'confirmed') => loadContext().connection.getBlockHeight(commitment);
async function hasVoteRecords(electionId, token, start, count) {
  const { connection } = loadContext();
  const el = electionPda(electionId);
  const h = hashToken(token);
  const addresses = Array.from({ length: count }, (_, i) => votePda(positionPda(el, start + i), h));
  return (await connection.getMultipleAccountsInfo(addresses, "confirmed")).some(Boolean);
}

module.exports = {
  receiptContext,
  sendAdmin: send,
  sanitizeError: wrap,
  get authority() {
    return loadContext().authority;
  },
  get programId() {
    return loadContext().program.programId;
  },
  electionPda,
  balance,
  estimate,
  createElection,
  registerTokens,
  verifyTokens,
  setStatus,
  vote,
  results,
  explorerTx,
  signatureStatuses,
  matchesVoteTransaction,
  blockHeight,
  hasVoteRecords,
};
