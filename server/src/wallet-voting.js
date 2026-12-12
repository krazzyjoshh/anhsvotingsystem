const crypto = require('node:crypto');
const { web3, utils } = require('@anchor-lang/core');
const db = require('./db');
const network = require('./solana-network');
const walletConfig = require('./wallet-config');
const chain = require('./chain');
const relay = require('./receipt-chain');
const election = require('./election');
const security = require('./registration-security');
const { voterReceipt } = require('./receipts');
const fail = (status, message, code) => Object.assign(new Error(message), { status, code });
const receipt = (id, nullifier) => db.prepare('SELECT * FROM receipts WHERE election_id=? AND token_hash=?').get(id, nullifier);
const live = (id, nullifier) => db.prepare("SELECT * FROM wallet_vote_intents WHERE election_id=? AND nullifier=? AND state IN ('prepared','submitted','confirmed')").get(id, nullifier);
const locks = new Set();
async function exclusive(req, fn) {
  const key = `${req.voterElectionId}:${req.voterNullifier}`;
  if (locks.has(key)) throw fail(423, 'This wallet ballot is being processed. Retry shortly.', 'WALLET_BUSY');
  locks.add(key);
  try { return await fn(); } finally { locks.delete(key); }
}
function identity(req) {
  if (!security.modern()) throw fail(409, 'This legacy election is read-only. Wallet payments require an unpublished receipt-protocol election.', 'WALLET_PROTOCOL');
  if (election.electionId() !== req.voterElectionId || !/^[a-f0-9]{64}$/.test(req.voterNullifier || ''))
    throw fail(401, 'Log in again with your private voting token.');
  const row = db.prepare(`SELECT t.*,s.active AS student_active FROM voting_tokens t
    JOIN students s ON s.id=t.student_id WHERE t.id=?`).get(req.tokenId);
  if (!row || row.state === 'REVOKED') throw fail(401, 'This token is no longer active.');
  return row;
}
function intentFor(req, id) {
  identity(req);
  if (typeof id !== 'string' || id.length > 64) throw fail(400, 'A valid wallet intent ID is required.', 'WALLET_INTENT');
  const intent = db.prepare('SELECT * FROM wallet_vote_intents WHERE id=? AND election_id=? AND nullifier=?')
    .get(id, req.voterElectionId, req.voterNullifier);
  if (!intent) throw fail(404, 'Wallet ballot not found.', 'WALLET_INTENT');
  return intent;
}
function safe(error) {
  if (error.status) return error;
  const text = String(error.message || '');
  if (/insufficient (funds|lamports)|no record of a prior credit/i.test(text))
    return fail(402, 'Insufficient SOL for the treasury amount and network fee. Fund your wallet, then retry the same transaction.', 'WALLET_FUNDS');
  if (/blockhash not found|block height exceeded|expired/i.test(text))
    return fail(409, 'The blockhash expired. Check this intent before requesting a new transaction.', 'WALLET_EXPIRED');
  if (/429|too many requests/i.test(text)) return fail(429, 'Solana RPC is rate-limited. Retry confirmation; do not pay again.', 'WALLET_RPC_LIMIT');
  if (/simulation failed|transaction failed|custom program error/i.test(text))
    return fail(409, 'RPC rejected this send attempt. Check the existing transaction before retrying; do not create another payment.', 'WALLET_REJECTED');
  return fail(503, 'RPC confirmation is unavailable. Keep this intent and retry verification; do not create another payment.', 'WALLET_RPC');
}
async function health() {
  // Revalidate genesis before every money-sensitive operation, including after
  // provider failover. The public RPC URL is never exposed to the browser.
  return network.check();
}
function response(intent) {
  return { intentId: intent.id, transaction: intent.transaction_base64, signature: intent.signature,
    state: intent.state, wallet: intent.wallet, treasury: intent.treasury, amountLamports: intent.amount_lamports,
    feeLamports: intent.fee_lamports, balanceBeforeLamports: intent.balance_before,
    balanceAfterLamports: intent.balance_after, lastValidBlockHeight: intent.last_valid_block_height,
    cluster: intent.cluster, genesisHash: intent.genesis_hash,
    solscan: intent.signature ? network.explorer(intent.signature, intent.cluster) : null };
}
async function info(wallet) {
  const c = walletConfig.config(), h = await health();
  let address;
  try { address = new web3.PublicKey(wallet); } catch { throw fail(400, 'Connect a valid Solana wallet.', 'WALLET_ADDRESS'); }
  const lamports = await network.connection().getBalance(address, c.commitment);
  return { address: address.toBase58(), balanceLamports: lamports, cluster: h.cluster, genesisHash: h.genesisHash,
    treasury: c.treasury.toBase58(), amountLamports: c.amount };
}
function validateProof(intent, transaction) {
  if (!transaction?.meta || transaction.meta.err) throw fail(409, 'The transaction failed or has no execution metadata.', 'WALLET_CHAIN_FAILURE');
  const expected = web3.Transaction.from(Buffer.from(intent.transaction_base64, 'base64'));
  const message = transaction.transaction.message;
  if (!Buffer.from(message.serialize()).equals(Buffer.from(intent.message_base64, 'base64')))
    throw fail(409, 'The on-chain transaction does not match this wallet, ballot, treasury or amount.', 'WALLET_PROOF');
  if (transaction.transaction.signatures[0] !== intent.signature || message.accountKeys[0].toBase58() !== intent.wallet ||
      message.header.numRequiredSignatures !== 2 || !expected.feePayer.equals(new web3.PublicKey(intent.wallet)))
    throw fail(409, 'The transaction sender or signatures do not match this intent.', 'WALLET_PROOF');
  const transfer = web3.SystemInstruction.decodeTransfer(expected.instructions[0]);
  if (transfer.fromPubkey.toBase58() !== intent.wallet || transfer.toPubkey.toBase58() !== intent.treasury ||
      BigInt(transfer.lamports) !== BigInt(intent.amount_lamports)) throw fail(409, 'Invalid treasury transfer.', 'WALLET_PROOF');
  const treasuryIndex = message.accountKeys.findIndex(key => key.toBase58() === intent.treasury);
  const fee = transaction.meta.fee;
  if (!Number.isSafeInteger(fee) || treasuryIndex < 0 ||
      transaction.meta.postBalances[treasuryIndex] - transaction.meta.preBalances[treasuryIndex] !== intent.amount_lamports ||
      transaction.meta.preBalances[0] - transaction.meta.postBalances[0] !== intent.amount_lamports + fee)
    throw fail(409, 'The actual wallet debit or treasury credit does not match the payment.', 'WALLET_PROOF');
  return { fee, before: transaction.meta.preBalances[0], after: transaction.meta.postBalances[0], slot: transaction.slot };
}
async function verify(req, intent) {
  const row = identity(req), h = await health(), c = walletConfig.config();
  if (h.genesisHash !== intent.genesis_hash || c.cluster !== intent.cluster) throw fail(409, 'The intent belongs to a different network.', 'WALLET_NETWORK');
  if (c.treasury.toBase58() !== intent.treasury || c.amount !== intent.amount_lamports)
    throw fail(409, 'Restore this intent\'s treasury and price configuration before reconciliation. Never replace a pending payment.', 'WALLET_CONFIGURATION');
  const previous = receipt(intent.election_id, intent.nullifier);
  if (previous) {
    if (intent.signature !== previous.solana_signature) throw fail(409, 'This token already has a different confirmed transaction.', 'WALLET_REPLAY');
    return { ...response(intent), receipt: voterReceipt(previous) };
  }
  if (!intent.signature) return response(intent);
  const rpc = network.connection();
  const { value: [status] } = await rpc.getSignatureStatuses([intent.signature], { searchTransactionHistory: true });
  const settled = status && (status.confirmationStatus === 'finalized' || c.commitment === 'confirmed' && status.confirmationStatus === 'confirmed');
  if (status?.err && settled) {
    db.transaction(() => {
      db.prepare("UPDATE wallet_vote_intents SET state='failed' WHERE id=?").run(intent.id);
      db.prepare("UPDATE voting_tokens SET state='ACTIVE',lock_owner=NULL,lock_until=0 WHERE id=? AND used=0").run(row.id);
    })();
    throw fail(409, 'The on-chain transaction failed. No vote or receipt was recorded. A failed transaction can still incur a network fee.', 'WALLET_CHAIN_FAILURE');
  }
  if (!relay.sufficient(status)) return { ...response(intent), state: 'submitted' };
  const tx = await rpc.getTransaction(intent.signature, { commitment: c.commitment, maxSupportedTransactionVersion: 0 });
  if (!tx) return { ...response(intent), state: 'submitted' };
  const proof = validateProof(intent, tx);
  if (!await relay.hasReceipt(intent.election_id, intent.nullifier)) throw fail(503, 'The ballot receipt is not yet readable. Retry verification.', 'WALLET_PENDING');
  const result = db.transaction(() => {
    if (election.electionId() !== intent.election_id) throw fail(409, 'The election changed. Contact COMELEC.');
    const existing = receipt(intent.election_id, intent.nullifier);
    if (existing) {
      if (existing.solana_signature !== intent.signature) throw fail(409, 'A different signature already completed this vote.', 'WALLET_REPLAY');
      return existing;
    }
    const changed = db.prepare("UPDATE voting_tokens SET used=1,state='USED',lock_owner=NULL,lock_until=0 WHERE id=? AND used=0 AND state!='REVOKED'").run(row.id);
    if (!changed.changes) throw fail(409, 'This voting token is already used.', 'WALLET_REPLAY');
    const participant = db.prepare("UPDATE students SET has_voted=1,registration_status='VOTED' WHERE id=? AND has_voted=0").run(row.student_id);
    if (!participant.changes) throw fail(409,'This student has already voted.','WALLET_REPLAY');
    db.prepare("UPDATE wallet_vote_intents SET state='confirmed',fee_lamports=?,balance_before=?,balance_after=?,slot=? WHERE id=?")
      .run(proof.fee, proof.before, proof.after, proof.slot, intent.id);
    const added = db.prepare("INSERT INTO receipts(receipt_code,token_hash,solana_signature,election_id,kind) VALUES (?,?,?,?,'wallet-sol')")
      .run(crypto.randomBytes(9).toString('hex').toUpperCase(), intent.nullifier, intent.signature, intent.election_id);
    db.prepare('INSERT INTO receipt_transactions(receipt_id,signature,batch_index) VALUES (?,?,0)').run(added.lastInsertRowid, intent.signature);
    return receipt(intent.election_id, intent.nullifier);
  })();
  election.invalidate();
  return { ...response({ ...intent, state: 'confirmed', fee_lamports: proof.fee, balance_before: proof.before, balance_after: proof.after }), receipt: voterReceipt(result) };
}
async function reconcile(req, intent) {
  if (['failed','expired'].includes(intent.state)) return response(intent);
  const rpc = network.connection();
  if (!intent.signature && await relay.hasReceipt(intent.election_id, intent.nullifier)) {
    const signatures = await rpc.getSignaturesForAddress(relay.receiptPda(intent.election_id, intent.nullifier), { limit: 10 }, 'confirmed');
    for (const entry of signatures) {
      if (entry.err) continue;
      const tx = await rpc.getTransaction(entry.signature, { commitment: 'confirmed', maxSupportedTransactionVersion: 0 });
      if (tx && Buffer.from(tx.transaction.message.serialize()).toString('base64') === intent.message_base64) {
        db.prepare("UPDATE wallet_vote_intents SET signature=?,state='submitted' WHERE id=? AND signature IS NULL").run(entry.signature, intent.id);
        intent = { ...intent, signature: entry.signature, state: 'submitted' }; break;
      }
    }
    if (!intent.signature) throw fail(503, 'A ballot exists on-chain but its matching signature is unavailable. Contact COMELEC; do not pay again.', 'WALLET_PENDING');
  }
  const result = await verify(req, intent);
  if (result.receipt || intent.state === 'confirmed') return result;
  // Finalized block height prevents replacing a transaction that can still land.
  if (await rpc.getBlockHeight('finalized') > intent.last_valid_block_height && !await relay.hasReceipt(intent.election_id, intent.nullifier)) {
    const [status] = intent.signature ? (await rpc.getSignatureStatuses([intent.signature], { searchTransactionHistory: true })).value : [null];
    if (!status) {
      db.transaction(() => {
        db.prepare("UPDATE wallet_vote_intents SET state='expired' WHERE id=? AND state IN ('prepared','submitted')").run(intent.id);
        db.prepare("UPDATE voting_tokens SET state='ACTIVE',lock_owner=NULL,lock_until=0 WHERE id=? AND used=0").run(req.tokenId);
      })();
      return { ...result, state: 'expired' };
    }
  }
  return result;
}
async function prepare(req, row, positions, status) {
  identity(req);
  if (!row.student_active || row.used || db.prepare('SELECT has_voted FROM students WHERE id=?').get(row.student_id)?.has_voted) throw fail(409, 'This student cannot start a new ballot.', 'WALLET_TOKEN');
  const c = walletConfig.config(), h = await health();
  let wallet;
  try { wallet = new web3.PublicKey(req.body?.wallet); } catch { throw fail(400, 'Connect your Solana wallet.', 'WALLET_ADDRESS'); }
  const service = chain.receiptContext();
  if (!web3.PublicKey.isOnCurve(wallet.toBytes()) || wallet.equals(c.treasury) || wallet.equals(service.feeKeypair.publicKey) ||
      wallet.equals(service.authority) || c.treasury.equals(service.feeKeypair.publicKey))
    throw fail(400, 'The voter, treasury and relayer must use separate wallets.', 'WALLET_ADDRESS');
  const selections = req.body?.selections;
  if (!selections || Array.isArray(selections) || typeof selections !== 'object' || !positions.length || Object.keys(selections).length !== positions.length)
    throw fail(400, 'Complete every position on the ballot.');
  const choices = positions.map(p => {
    if (!Object.hasOwn(selections, String(p.id))) throw fail(400, 'Complete every position on the ballot.');
    if (selections[p.id] === null) return 255;
    const index = p.candidates.findIndex(candidate => candidate.id === selections[p.id]);
    if (index < 0) throw fail(400, 'Invalid candidate.');
    return index;
  });
  const digest = relay.digest(choices), pending = live(req.voterElectionId, req.voterNullifier);
  if (pending) {
    const found = await reconcile(req, pending);
    if (found.receipt) return found;
    if (found.state !== 'expired') {
      if (pending.wallet !== wallet.toBase58() || pending.ballot_digest !== digest)
        throw fail(409, 'A ballot is already prepared. Keep its original wallet and selections until it is confirmed or safely expired.', 'BALLOT_LOCKED');
      return found;
    }
  }
  if (status !== 1) throw fail(403, 'Voting is closed.');
  await relay.assertReady(req.voterElectionId);
  const rpc = network.connection(), lifetime = await rpc.getLatestBlockhash(c.commitment);
  const [treasuryBalance, emptyAccountRent] = await Promise.all([rpc.getBalance(c.treasury, c.commitment), rpc.getMinimumBalanceForRentExemption(0)]);
  if (treasuryBalance === 0 && c.amount < emptyAccountRent)
    throw fail(503, 'Fund the treasury wallet minimum account balance before accepting small SOL transfers.', 'WALLET_TREASURY_FUNDS');
  const tx = new web3.Transaction({ feePayer: wallet, ...lifetime }).add(
    web3.SystemProgram.transfer({ fromPubkey: wallet, toPubkey: c.treasury, lamports: c.amount }),
    await relay.ballotInstruction(req.voterElectionId, req.voterNullifier, choices));
  const message = tx.compileMessage();
  const [quoted, before, relayerBalance, receiptRent] = await Promise.all([
    rpc.getFeeForMessage(message, c.commitment), rpc.getBalance(wallet, c.commitment),
    rpc.getBalance(service.feeKeypair.publicKey, c.commitment), rpc.getMinimumBalanceForRentExemption(9),
  ]);
  if (!Number.isSafeInteger(quoted.value)) throw fail(503, 'Solana could not quote the network fee. Retry.', 'WALLET_FEE');
  if (before < c.amount + quoted.value) throw fail(402, 'Your wallet needs the treasury amount plus the quoted network fee.', 'WALLET_FUNDS');
  if (relayerBalance < receiptRent) throw fail(503, 'The service relayer needs SOL for the on-chain receipt account.', 'WALLET_RELAYER_FUNDS');
  tx.partialSign(service.feeKeypair);
  const serialized = tx.serialize({ requireAllSignatures: false }).toString('base64');
  const id = crypto.randomUUID();
  db.transaction(() => {
    const locked = db.prepare("UPDATE voting_tokens SET state='VOTING',lock_owner=?,lock_until=0 WHERE id=? AND used=0 AND state IN ('ACTIVE','VOTING')").run(id,row.id);
    if (!locked.changes) throw fail(409, 'The token is no longer available.');
    db.prepare(`INSERT INTO wallet_vote_intents(id,election_id,nullifier,wallet,treasury,amount_lamports,genesis_hash,cluster,
      ballot_digest,transaction_base64,message_base64,last_valid_block_height,state,fee_lamports,balance_before)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?, 'prepared',?,?)`).run(id,req.voterElectionId,req.voterNullifier,wallet.toBase58(),c.treasury.toBase58(),
        c.amount,h.genesisHash,c.cluster,digest,serialized,message.serialize().toString('base64'),lifetime.lastValidBlockHeight,quoted.value,before);
  })();
  return response(intentFor(req, id));
}
async function broadcast(req) {
  const intent = intentFor(req, req.body?.intentId);
  if (['failed','expired'].includes(intent.state)) throw fail(409, 'This intent is no longer sendable. Prepare a new ballot.', 'WALLET_EXPIRED');
  const h = await health();
  if (h.genesisHash !== intent.genesis_hash) throw fail(409, 'The wallet intent belongs to a different network.', 'WALLET_NETWORK');
  let tx;
  const raw = req.body?.signedTransaction;
  try {
    if (typeof raw !== 'string' || raw.length > 1700 || !/^[A-Za-z0-9+/]+={0,2}$/.test(raw)) throw Error();
    tx = web3.Transaction.from(Buffer.from(raw, 'base64'));
    if (!tx.serializeMessage().equals(Buffer.from(intent.message_base64, 'base64')) || !tx.verifySignatures()) throw Error();
  } catch { throw fail(400, 'The signed transaction was changed or does not contain all required wallet signatures.', 'WALLET_SIGNATURE'); }
  const signature = utils.bytes.bs58.encode(tx.signature);
  if (intent.signature && intent.signature !== signature) throw fail(409, 'A different signature is already bound to this intent.', 'WALLET_REPLAY');
  const duplicate = db.prepare('SELECT id FROM wallet_vote_intents WHERE signature=? AND id!=?').get(signature, intent.id);
  if (duplicate) throw fail(409, 'This signature has already been used.', 'WALLET_REPLAY');
  // Persist the actual client signature BEFORE broadcast. Timeouts never mean a
  // failed payment, and cannot cause another debit with a new blockhash.
  db.prepare("UPDATE wallet_vote_intents SET signature=?,state=CASE WHEN state='confirmed' THEN state ELSE 'submitted' END WHERE id=?").run(signature, intent.id);
  const bound = { ...intent, signature, state: intent.state === 'confirmed' ? 'confirmed' : 'submitted' };
  const existing = await verify(req, bound);
  if (existing.receipt) return existing;
  const rpc = network.connection();
  if (await rpc.getBlockHeight('confirmed') > intent.last_valid_block_height) return reconcile(req, bound);
  await rpc.sendRawTransaction(tx.serialize(), { maxRetries: 0, preflightCommitment: network.config().commitment });
  return { ...response(bound), state: 'submitted' };
}
async function confirm(req) {
  let intent = intentFor(req, req.body?.intentId);
  const signature = req.body?.signature;
  if (typeof signature !== 'string' || !/^[1-9A-HJ-NP-Za-km-z]{80,90}$/.test(signature) || intent.signature && signature !== intent.signature)
    throw fail(400, 'Provide the wallet signature for this intent.', 'WALLET_SIGNATURE');
  // A transaction ID is the fee payer's Ed25519 signature. Reassemble and
  // cryptographically verify the exact prepared message, even if the client's
  // broadcast request never reached us. This never obtains a private key.
  let signed;
  try {
    signed = web3.Transaction.from(Buffer.from(intent.transaction_base64, 'base64'));
    signed.addSignature(new web3.PublicKey(intent.wallet), Buffer.from(utils.bytes.bs58.decode(signature)));
    if (!signed.verifySignatures()) throw Error();
  } catch { throw fail(400, 'The wallet signature is invalid for this prepared transaction.', 'WALLET_SIGNATURE'); }
  const [known] = (await network.connection().getSignatureStatuses([signature], { searchTransactionHistory: true })).value;
  if (!known && ['prepared','submitted'].includes(intent.state)) {
    const sent = await broadcast({ ...req, body: { intentId: intent.id, signedTransaction: signed.serialize().toString('base64') } });
    if (sent.receipt) return sent;
    intent = intentFor(req, intent.id);
  } else if (!intent.signature) {
    db.prepare("UPDATE wallet_vote_intents SET signature=?,state='submitted' WHERE id=? AND signature IS NULL").run(signature, intent.id);
    intent = intentFor(req, intent.id);
  }
  return reconcile(req, intent);
}
async function status(req, id) { return reconcile(req, intentFor(req, id)); }
function startReconciliation() {
  let busy = false, stopped = false;
  const warned = new Set();
  async function run() {
    if (busy || stopped) return;
    busy = true;
    try {
      const pending = db.prepare(`SELECT i.*,t.id AS token_id FROM wallet_vote_intents i
        JOIN voting_tokens t ON t.lock_owner=i.id AND t.used=0
        WHERE i.state IN ('prepared','submitted') ORDER BY i.created_at LIMIT 10`).all();
      for (const intent of pending) {
        const req = { tokenId:intent.token_id, voterElectionId:intent.election_id, voterNullifier:intent.nullifier };
        try { await exclusive(req, () => reconcile(req,intent)); warned.delete(intent.id); }
        catch (error) {
          // Keep the durable intent pending. Log only a fixed diagnostic, never
          // provider payloads, signatures, wallets, tokens or ballot choices.
          if (!warned.has(intent.id)) {
            console.error(JSON.stringify({ event:'wallet_reconciliation_pending', code: /^WALLET_[A-Z_]+$/.test(error.code || '') ? error.code : 'WALLET_RPC' }));
            if (warned.size > 200) warned.clear();
            warned.add(intent.id);
          }
        }
      }
    } finally { busy = false; }
  }
  const timer = setInterval(() => { run().catch(() => {}); }, 5000);
  timer.unref();
  run().catch(() => {});
  return () => { stopped = true; clearInterval(timer); };
}
module.exports = { prepare, broadcast, confirm, status, info, exclusive, safe, validateProof, receipt, startReconciliation };
