// Separate signed submissions preserve the existing wallet-payment history.
module.exports = db => db.exec(`
  CREATE TABLE IF NOT EXISTS sponsored_vote_intents (
    id TEXT PRIMARY KEY, election_id INTEGER NOT NULL, nullifier TEXT NOT NULL,
    payer TEXT NOT NULL, program_id TEXT NOT NULL, genesis_hash TEXT NOT NULL,
    cluster TEXT NOT NULL, ballot_digest TEXT NOT NULL,
    transaction_base64 TEXT NOT NULL, message_base64 TEXT NOT NULL,
    signature TEXT NOT NULL UNIQUE, last_valid_block_height INTEGER NOT NULL,
    state TEXT NOT NULL CHECK(state IN ('prepared','submitted','confirmed','failed','expired')),
    fee_lamports INTEGER, rent_lamports INTEGER, balance_before INTEGER, balance_after INTEGER, slot INTEGER,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE UNIQUE INDEX IF NOT EXISTS one_live_sponsored_ballot ON sponsored_vote_intents(election_id,nullifier)
    WHERE state IN ('prepared','submitted','confirmed');
`);
