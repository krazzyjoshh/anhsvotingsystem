const { parseArgs } = require('node:util');
const path = require('node:path');
function options(args) {
  const { values } = parseArgs({ args, options: { check: { type: 'boolean' }, apply: { type: 'boolean' },
    election: { type: 'string' }, program: { type: 'string' } } });
  if (values.check && values.apply) throw new Error('Choose --check or --apply.');
  if (values.apply && (!values.election || !values.program)) throw new Error('--apply requires the exact --election and --program addresses printed by --check.');
  return values;
}
function verifyState({ protocol, result, authority, localReceipts, pendingSubmissions, localPositions, publishing }) {
  if (protocol !== 'receipt-v2') throw new Error('The saved election does not use receipt-v2.');
  if (publishing) throw new Error('Finish or resume the existing publishing job first.');
  if (result.status !== 0 || result.tokensRegistered !== 0 || localReceipts || pendingSubmissions ||
      result.positions.some(p => p.candidates.some(c => c.votes !== 0)))
    throw new Error('Relay setup requires the original pending election with no votes, receipts, pending submissions or registered legacy tokens.');
  if (result.authority !== authority) throw new Error('The configured authority does not own this election.');
  if (localPositions.length !== result.positions.length || localPositions.some((p, i) => p.name !== result.positions[i].name ||
      p.candidates.length !== result.positions[i].candidates.length || p.candidates.some((c, j) => c.name !== result.positions[i].candidates[j].name)))
    throw new Error('The local ballot does not match the saved blockchain ballot.');
}
async function main(args) {
  const selected = options(args);
  require('dotenv').config({ path: process.env.ANHS_ENV_FILE || path.join(__dirname, '../.env'), quiet: true });
  const db = require('../src/db'), settings = require('../src/settings'), chain = require('../src/chain');
  try {
    const relay = require('../src/receipt-chain'), anchor = require('@anchor-lang/core');
    const id = Number(settings.get('election_id')), address = settings.get('election_address');
    if (!Number.isSafeInteger(id) || id <= 0 || !address) throw new Error('An existing saved election ID and address are required.');
    const programAddress = chain.programId.toBase58();
    if (selected.election && selected.election !== address || selected.program && selected.program !== programAddress)
      throw new Error('The supplied addresses do not match the current saved election and program.');
    const result = await chain.results(id);
    verifyState({ protocol: settings.get('voting_protocol'), result, authority: chain.authority.toBase58(),
      publishing: !!selected.apply && settings.get('publishing') === '1', localPositions: require('../src/models').localMap(),
      localReceipts: db.prepare('SELECT COUNT(*) AS n FROM receipts WHERE election_id = ?').get(id).n,
      pendingSubmissions: db.prepare('SELECT COUNT(*) AS n FROM private_vote_submissions WHERE election_id = ?').get(id).n });
    const ready = await relay.readiness(id);
    console.log(JSON.stringify({ election: address, program: programAddress, relay: ready.relayAddress, ready: ready.ready,
      publishingIncomplete: settings.get('publishing') === '1',
      feePayerSol: ready.feePayerSol, blockers: ready.blockers }));
    if (ready.ready) { console.log('Relay setup is already complete. No transaction was sent.'); return; }
    if (ready.blockers.some(item => item.code !== 'RELAY_MISSING')) throw new Error('Resolve the reported readiness blockers before setting up the relay.');
    const c = chain.receiptContext();
    const ix = await c.receiptProgram.methods.configureRelay(c.feeKeypair.publicKey).accountsPartial({
      election: chain.electionPda(id), relayConfig: new anchor.web3.PublicKey(ready.relayAddress),
      authority: c.authority, systemProgram: c.sys }).instruction();
    const lifetime = await c.connection.getLatestBlockhash('confirmed');
    const transaction = new anchor.web3.Transaction({ feePayer: c.feeKeypair.publicKey, ...lifetime }).add(ix);
    transaction.sign(c.keypair, c.feeKeypair);
    const simulation = await c.connection.simulateTransaction(transaction);
    if (simulation.value.err) {
      const custom = simulation.value.err?.InstructionError?.[1]?.Custom;
      const unsupported = simulation.value.logs?.some(line => /InstructionFallbackNotFound|InstructionMissing|Fallback functions are not supported/.test(line));
      console.log(JSON.stringify({ simulationPassed: false, ...(Number.isSafeInteger(custom) ? { programErrorCode: custom } : {}),
        reason: unsupported ? 'DEPLOYED_INSTRUCTION_UNAVAILABLE' : 'SIMULATION_FAILED' }));
      throw new Error('Relay setup simulation failed. Verify deployed receipt-protocol support and wallet funding before proceeding. No transaction was sent.');
    }
    console.log('Relay setup simulation passed. Existing ballot and vote records are preserved.');
    if (!selected.apply) { console.log('Check only: no transaction was sent. Use --apply with the exact --election and --program addresses only when ready.'); return; }
    // The contract enforces pending status and zero legacy tokens again at execution.
    await relay.configure(id);
    await relay.assertReady(id);
    const after = await chain.results(id);
    if (after.status !== result.status || JSON.stringify(after.positions) !== JSON.stringify(result.positions))
      throw new Error('Setup completed but election state changed concurrently. Keep voting closed and inspect the election.');
    console.log('Relay initialized and verified. Voting remains pending; no ballot, receipt or vote was replaced.');
  } finally { db.close(); }
}
if (require.main === module) main(process.argv.slice(2)).catch(error => {
  // Provider payloads can include credentials; only show our own fixed validation messages.
  const message = error.status ? 'The blockchain request failed. Run diagnose and check the configured network.' :
    /^(Choose|--apply|The supplied|The saved|Finish or|Relay setup|The configured|The local|An existing|Resolve|Setup completed)/.test(error.message)
      ? error.message : 'Relay setup could not be checked. Verify the private server configuration and network connection.';
  console.error(message); process.exitCode = 1;
});
module.exports = { options, verifyState };
