const db = require("./db");
function transactions(receipt) {
  return db.prepare("SELECT signature FROM receipt_transactions WHERE receipt_id = ? ORDER BY batch_index, signature").all(receipt.id).map((t) => t.signature);
}
function voterReceipt(receipt) {
  const signatures = transactions(receipt);
  const payment = receipt.kind === 'wallet-sol' ? db.prepare("SELECT wallet,treasury,amount_lamports,fee_lamports,balance_before,balance_after,cluster,genesis_hash,slot FROM wallet_vote_intents WHERE signature=? AND state='confirmed'").get(receipt.solana_signature) : null;
  return { receiptCode: receipt.receipt_code, electionId: receipt.election_id, signatures,
    explorers: signatures.map(signature => receipt.kind === 'wallet-sol' ? require('./solana-network').explorer(signature, payment?.cluster) || require('./chain').explorerTx(signature) : require('./chain').explorerTx(signature)),
    kind: receipt.kind, ...(payment ? { payment } : {}) };
}
function publicReceipt(receipt) {
  if (!receipt) return { valid: false, signature: null, explorer: null, createdAt: null };
  const signatures = transactions(receipt);
  const own = voterReceipt(receipt);
  const explorers = own.explorers;
  return { valid: true, signature: signatures[0] ?? null, explorer: explorers[0] ?? null,
    createdAt: receipt.created_at, signatures, explorers, kind: receipt.kind, ...(own.payment ? { payment: own.payment } : {}) };
}
module.exports = { transactions, voterReceipt, publicReceipt };
