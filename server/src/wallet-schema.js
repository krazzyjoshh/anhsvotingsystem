module.exports = db => db.exec(`
  CREATE TABLE IF NOT EXISTS wallet_vote_intents (
    id TEXT PRIMARY KEY, election_id INTEGER NOT NULL, nullifier TEXT NOT NULL,
    wallet TEXT NOT NULL, treasury TEXT NOT NULL, amount_lamports INTEGER NOT NULL CHECK(amount_lamports > 0),
    genesis_hash TEXT NOT NULL, cluster TEXT NOT NULL, ballot_digest TEXT NOT NULL,
    transaction_base64 TEXT NOT NULL, message_base64 TEXT NOT NULL,
    last_valid_block_height INTEGER NOT NULL, signature TEXT UNIQUE,
    state TEXT NOT NULL CHECK(state IN ('prepared','submitted','confirmed','failed','expired')),
    fee_lamports INTEGER NOT NULL, balance_before INTEGER, balance_after INTEGER, slot INTEGER,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE UNIQUE INDEX IF NOT EXISTS one_live_wallet_ballot ON wallet_vote_intents(election_id,nullifier)
    WHERE state IN ('prepared','submitted','confirmed');
  CREATE INDEX IF NOT EXISTS wallet_receipt_lookup ON wallet_vote_intents(signature,state);
`);
