const crypto = require('node:crypto');
const db = require('./db');
const election = require('./election');
const chain = require('./chain');
const relay = require('./receipt-chain');
const { fail } = require('./registration-security');
const { voterReceipt } = require('./receipts');
const ownReceipt = (id, nullifier) => db.prepare('SELECT * FROM receipts WHERE election_id = ? AND token_hash = ?').get(id, nullifier);
async function submit(req, row, positions, chainStatus) {
  const id = req.voterElectionId, nullifier = req.voterNullifier;
  if (!/^[a-f0-9]{64}$/.test(nullifier || '')) throw fail(401, 'Log in again with your voting token.');
  const previous = ownReceipt(id, nullifier);
  if (previous) return voterReceipt(previous);
  if (row.used || row.state === 'USED') throw fail(409, 'This token has already been used.');
  const selections = req.body?.selections;
  if (!selections || typeof selections !== 'object' || Array.isArray(selections) || !positions.length) throw fail(400, 'Please complete the ballot.');
  const choices = positions.map((p) => {
    if (!Object.hasOwn(selections, String(p.id))) throw fail(400, 'Please complete the ballot.');
    if (selections[p.id] === null) return 255;
    const index = p.candidates.findIndex((c) => c.id === selections[p.id]);
    if (index < 0) throw fail(400, 'Invalid candidate.');
    return index;
  });
  const ballotDigest = relay.digest(choices), owner = crypto.randomUUID(), now = Date.now();
  const claimed = db.prepare(`UPDATE voting_tokens SET state = 'VOTING', lock_owner = ?, lock_until = ?
    WHERE id = ? AND used = 0 AND (state = 'ACTIVE' OR (state = 'VOTING' AND lock_until <= ?))
    AND EXISTS (SELECT 1 FROM students s WHERE s.id = voting_tokens.student_id AND s.active = 1 AND s.has_voted = 0)`)
    .run(owner, now + 120000, row.id, now);
  if (!claimed.changes) throw fail(423, 'Your vote is still being processed. Please wait.');
  let uncertain = false;
  try {
    let saved = db.prepare('SELECT * FROM private_vote_submissions WHERE election_id = ? AND nullifier = ?').get(id, nullifier);
    let signature;
    if (saved) {
      uncertain = true;
      if (saved.ballot_digest !== ballotDigest) throw fail(409, 'Keep your original selections while this submission is pending.');
      const [state] = await chain.signatureStatuses([saved.signature]);
      if (relay.sufficient(state)) signature = saved.signature;
      else if (saved.state === 'confirmed' || (state && !state.err) || (!state && await chain.blockHeight(relay.commitment()) <= saved.last_valid_block_height))
        throw fail(503, 'Waiting for blockchain confirmation. Retry with the same selections.');
      else {
        // A missing signature may still have landed. Never resend over a receipt.
        if (await relay.hasReceipt(id, nullifier)) throw fail(503, 'A blockchain receipt exists. Contact COMELEC to reconcile confirmation.');
        uncertain = false;
      }
    }
    if (!signature) {
      if (chainStatus !== 1) throw fail(403, 'Voting is closed.');
      const retries = db.prepare('SELECT retry_count FROM voting_tokens WHERE id = ?').get(row.id).retry_count;
      if (retries >= 5) throw fail(429, 'The transaction retry limit was reached. Contact COMELEC.');
      db.prepare('UPDATE voting_tokens SET retry_count = retry_count + 1 WHERE id = ?').run(row.id);
      const result = await relay.vote(id, nullifier, choices, ({ signature, lastValidBlockHeight }) => {
        db.prepare(`INSERT INTO private_vote_submissions(election_id, nullifier, signature, last_valid_block_height, ballot_digest)
          VALUES (?, ?, ?, ?, ?) ON CONFLICT(election_id, nullifier) DO UPDATE SET signature=excluded.signature,
          last_valid_block_height=excluded.last_valid_block_height, ballot_digest=excluded.ballot_digest, state='prepared'`)
          .run(id, nullifier, signature, lastValidBlockHeight, ballotDigest);
        uncertain = true;
      });
      signature = result.signature;
    }
    db.transaction(() => {
      if (election.electionId() !== id) throw fail(409, 'The election changed. Contact COMELEC.');
      const locked = db.prepare("UPDATE voting_tokens SET used = 1, state = 'USED', lock_owner = NULL, lock_until = 0 WHERE id = ? AND lock_owner = ?")
        .run(row.id, owner);
      if (!locked.changes) throw fail(423, 'Your vote is being reconciled. Retry shortly.');
      // No signature, nullifier, choices or voting timestamp on the student row.
      db.prepare("UPDATE students SET has_voted = 1, registration_status = 'VOTED' WHERE id = ?").run(row.student_id);
      db.prepare("UPDATE private_vote_submissions SET state = 'confirmed' WHERE election_id = ? AND nullifier = ?").run(id, nullifier);
      const receipt = db.prepare("INSERT INTO receipts(receipt_code, token_hash, solana_signature, election_id, kind) VALUES (?, ?, ?, ?, 'receipt-v2')")
        .run(crypto.randomBytes(9).toString('hex').toUpperCase(), nullifier, signature, id);
      db.prepare('INSERT INTO receipt_transactions(receipt_id, signature, batch_index) VALUES (?, ?, 0)').run(receipt.lastInsertRowid, signature);
    })();
    election.invalidate();
    return voterReceipt(ownReceipt(id, nullifier));
  } catch (error) {
    if (error.definitiveFailure) {
      db.prepare(`DELETE FROM private_vote_submissions WHERE election_id = ? AND nullifier = ? AND state = 'prepared'
        AND EXISTS (SELECT 1 FROM voting_tokens WHERE id = ? AND lock_owner = ?)`)
        .run(id, nullifier, row.id, owner);
      uncertain = false;
    }
    db.prepare("UPDATE voting_tokens SET state = ?, lock_until = 0, lock_owner = NULL WHERE id = ? AND lock_owner = ?")
      .run(uncertain ? 'VOTING' : 'ACTIVE', row.id, owner);
    // Never forward an RPC payload, transaction, credential, or ballot to a logger.
    throw error.status ? error : fail(503, 'Unable to confirm the vote. Retry with the same selections.');
  }
}
module.exports = { submit, ownReceipt };
