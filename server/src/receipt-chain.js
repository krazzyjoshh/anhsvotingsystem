const crypto = require('node:crypto');
const anchor = require('@anchor-lang/core');
const { fail } = require('./registration-security');
const commitment = () => process.env.SOLANA_COMMITMENT === 'finalized' ? 'finalized' : 'confirmed';
const sufficient = (state) => state && !state.err && (state.confirmationStatus === 'finalized' || commitment() === 'confirmed' && state.confirmationStatus === 'confirmed');
const ctx = () => require('./chain').receiptContext();
const find = (seeds) => anchor.web3.PublicKey.findProgramAddressSync(seeds, ctx().program.programId)[0];
const el = (id) => require('./chain').electionPda(id);
const relayPda = (id) => find([Buffer.from('relay'), el(id).toBuffer()]);
const receiptPda = (id, nullifier) => find([Buffer.from('receipt'), el(id).toBuffer(), Buffer.from(nullifier, 'hex')]);
async function readiness(id) {
  const c = ctx(), address = relayPda(id);
  let account, executable, balance;
  try {
    [account, executable, balance] = await Promise.all([
      c.connection.getAccountInfo(address, commitment()),
      c.connection.getAccountInfo(c.program.programId, commitment()),
      c.connection.getBalance(c.feeKeypair.publicKey, commitment()),
    ]);
  } catch { throw fail(503, 'Receipt readiness could not be checked. Retry the RPC connection check.'); }
  const blockers = [];
  const add = (code, message) => blockers.push({ code, message });
  if (!executable?.executable) add('PROGRAM_UNAVAILABLE', 'The configured voting program is missing or not executable.');
  if (!account) add('RELAY_MISSING', 'The receipt relay has not been initialized for this election. Complete relay setup before opening voting.');
  else if (!account.owner.equals(c.program.programId)) add('RELAY_OWNER', 'The relay account belongs to a different program.');
  else {
    try {
      const name = c.receiptProgram.idl.accounts.find(a => a.name.replaceAll('_', '').toLowerCase() === 'relayconfig').name;
      const config = c.receiptProgram.coder.accounts.decode(name, account.data);
      if (!config.election.equals(el(id))) add('RELAY_ELECTION', 'The relay does not match this election.');
      if (!config.relayer.equals(c.feeKeypair.publicKey)) add('RELAY_FEE_PAYER', 'The configured fee payer does not match the saved relay.');
    } catch { add('RELAY_INVALID', 'The relay account cannot be decoded by the receipt protocol. Verify the deployed program.'); }
  }
  if (balance <= 0) add('FEE_PAYER_EMPTY', 'Fund the receipt fee payer before opening voting.');
  return { ready: blockers.length === 0, relayExists: !!account, relayAddress: address.toBase58(),
    feePayerAddress: c.feeKeypair.publicKey.toBase58(), feePayerSol: balance / 1e9, blockers };
}
async function assertReady(id) {
  const result = await readiness(id);
  if (!result.ready) throw fail(409, result.blockers.map(item => item.message).join(' '));
  return result;
}
async function configure(id) {
  const { receiptProgram: program, authority, feeKeypair, sys } = ctx();
  const address = relayPda(id);
  const existing = await program.account.relayConfig.fetchNullable(address, commitment());
  if (existing) {
    if (!existing.election.equals(el(id)) || !existing.relayer.equals(feeKeypair.publicKey)) throw fail(409, 'Relayer configuration does not match this election.');
    return;
  }
  const ix = await program.methods.configureRelay(feeKeypair.publicKey).accountsPartial({ election: el(id), relayConfig: address, authority, systemProgram: sys }).instruction();
  await require('./chain').sendAdmin([ix]);
}
async function ballotInstruction(id, nullifier, choices) {
  const { receiptProgram: program, feeKeypair, sys } = ctx();
  return program.methods.castBallot(Array.from(Buffer.from(nullifier, 'hex')), Buffer.from(choices)).accountsPartial({
    election: el(id), relayConfig: relayPda(id), voteReceipt: receiptPda(id, nullifier), relayer: feeKeypair.publicKey, systemProgram: sys,
  }).remainingAccounts(choices.map((_, i) => ({ pubkey: find([Buffer.from('position'), el(id).toBuffer(), Buffer.from([i])]), isSigner: false, isWritable: true }))).instruction();
}
async function vote(id, nullifier, choices, onPrepared) {
  try {
  const { connection, feeKeypair } = ctx();
  const ix = await ballotInstruction(id, nullifier, choices);
  const lifetime = await connection.getLatestBlockhash(commitment());
  const tx = new anchor.web3.Transaction({ feePayer: feeKeypair.publicKey, ...lifetime }).add(ix);
  tx.sign(feeKeypair);
  const signature = anchor.utils.bytes.bs58.encode(tx.signature);
  // Persist before broadcast. A timeout never authorizes an immediate new signature.
  await onPrepared({ signature, lastValidBlockHeight: lifetime.lastValidBlockHeight });
  await connection.sendRawTransaction(tx.serialize(), { maxRetries: 3, preflightCommitment: commitment() });
  const result = await connection.confirmTransaction({ signature, ...lifetime }, commitment());
  if (result.value.err) throw Object.assign(fail(502, 'The vote transaction failed. Please retry.'), { definitiveFailure: true });
  return { signature };
  } catch (error) {
    const safe = require('./chain').sanitizeError(error);
    // A transport timeout remains uncertain. A confirmed failure or an explicit
    // preflight insufficient-funds rejection cannot have incremented a tally.
    if (error.definitiveFailure || error instanceof anchor.web3.SendTransactionError && !error.signature &&
      /insufficient (funds|lamports)|no record of a prior credit/i.test(error.message)) safe.definitiveFailure = true;
    throw safe;
  }
}
async function hasReceipt(id, nullifier) {
  // A confirmed receipt already makes a resend/replacement unsafe, even when
  // the administrator elected to wait for finalized transaction confirmation.
  return !!await ctx().receiptProgram.account.voteReceipt.fetchNullable(receiptPda(id, nullifier), 'confirmed');
}
const digest = (choices) => crypto.createHash('sha256').update(JSON.stringify(choices)).digest('hex');
module.exports = { configure, vote, ballotInstruction, hasReceipt, receiptPda, sufficient, commitment, digest, readiness, assertReady };
