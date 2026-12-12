const { test } = require('node:test');
const assert = require('node:assert/strict');
const anchor = require('@anchor-lang/core');
const idl = require('../../chain/target/idl/voting_system.json');
const merged = require('../src/receipt-idl')(idl);
const authority = anchor.web3.Keypair.generate(), feeKeypair = anchor.web3.Keypair.generate();
const election = anchor.web3.Keypair.generate().publicKey;
let transaction, prepared, confirmedCommitment;
const connection = {
  getLatestBlockhash: async () => ({ blockhash: anchor.web3.SystemProgram.programId.toBase58(), lastValidBlockHeight: 500 }),
  sendRawTransaction: async (raw) => { assert.ok(prepared, 'Persist signature before sending'); transaction = anchor.web3.Transaction.from(raw); return prepared.signature; },
  confirmTransaction: async (_strategy, commitment) => { confirmedCommitment = commitment; return { value: { err: null } }; },
};
const provider = new anchor.AnchorProvider(connection, new anchor.Wallet(authority), {});
const program = new anchor.Program(merged, provider);
const context = { program, receiptProgram: program, authority: authority.publicKey, feeKeypair, connection, sys: anchor.web3.SystemProgram.programId };
const chainPath = require.resolve('../src/chain');
require.cache[chainPath] = { id: chainPath, filename: chainPath, loaded: true, exports: { receiptContext: () => context, electionPda: () => election,
  sanitizeError: (error) => Object.assign(new Error('Safe chain error'), { status: error.status || 502 }) } };
// receipt-chain only imports fail; avoid opening any real database for this unit test.
const securityPath = require.resolve('../src/registration-security');
require.cache[securityPath] = { id: securityPath, filename: securityPath, loaded: true, exports: { fail: (status, message) => Object.assign(new Error(message), { status }) } };
const relay = require('../src/receipt-chain');

test('receipt voting preserves the actual compiler IDL without synthesized definitions', () => {
  assert.equal(merged, idl);
  const coder = new anchor.BorshInstructionCoder(merged);
  const encoded = coder.encode('cast_ballot', { nullifier: Array(32).fill(1), choices: Buffer.from([255]) });
  assert.equal(encoded.length, 8 + 32 + 4 + 1);
});

test('receipt voting rejects an incomplete compiler interface instead of inventing account layouts', () => {
  const validate = require('../src/receipt-idl');
  for (const section of ['instructions', 'accounts', 'types']) {
    assert.throws(() => validate({ ...idl, [section]: [] }), error => error.status === 503 && /compiled program IDL/.test(error.message));
  }
});
test('installed Anchor client encodes receipt voting and signs with only the separate fee payer', async () => {
  process.env.SOLANA_COMMITMENT = 'finalized';
  const hash = 'ab'.repeat(32);
  const result = await relay.vote(101, hash, [0, 255, 1], (value) => { prepared = value; });
  assert.equal(result.signature, prepared.signature); assert.equal(confirmedCommitment, 'finalized');
  assert.equal(transaction.feePayer.toBase58(), feeKeypair.publicKey.toBase58());
  assert.equal(transaction.signatures.length, 1); assert.equal(transaction.verifySignatures(), true);
  assert.ok(!transaction.signatures.some((s) => s.publicKey.equals(authority.publicKey)));
  const ix = transaction.instructions[0], decoded = program.coder.instruction.decode(ix.data);
  assert.equal(decoded.name, 'castBallot'); assert.deepEqual(Array.from(decoded.data.choices), [0, 255, 1]);
  assert.equal(Buffer.from(decoded.data.nullifier).toString('hex'), hash);
  assert.equal(ix.keys[2].pubkey.toBase58(), relay.receiptPda(101, hash).toBase58());
  assert.equal(ix.keys.length, 8);
  assert.ok(!transaction.serialize().includes(Buffer.from('student')));
});

test('receipt readiness validates actual Anchor account data without sending transactions', async () => {
  const accountName = program.idl.accounts.find(a => a.name.toLowerCase() === 'relayconfig').name;
  let data = await program.coder.accounts.encode(accountName, { election, relayer: feeKeypair.publicKey });
  let owner = program.programId, present = true, balance = 1e9;
  connection.getBalance = async () => balance;
  connection.getAccountInfo = async address => address.equals(program.programId) ? { executable: true } : present ? { owner, data } : null;
  const before = transaction;
  assert.equal((await relay.assertReady(101)).ready, true);
  present = false;
  assert.equal((await relay.readiness(101)).blockers[0].code, 'RELAY_MISSING');
  await assert.rejects(relay.assertReady(101), { status: 409 });
  present = true; owner = authority.publicKey;
  assert.equal((await relay.readiness(101)).blockers[0].code, 'RELAY_OWNER');
  owner = program.programId;
  data = await program.coder.accounts.encode(accountName, { election, relayer: authority.publicKey });
  assert.equal((await relay.readiness(101)).blockers[0].code, 'RELAY_FEE_PAYER');
  data = Buffer.alloc(72); assert.equal((await relay.readiness(101)).blockers[0].code, 'RELAY_INVALID');
  present = false; balance = 0;
  assert.ok((await relay.readiness(101)).blockers.some(b => b.code === 'FEE_PAYER_EMPTY'));
  assert.equal(transaction, before, 'Readiness must never send or replace a transaction');
});

test('receipt readiness refuses RPC uncertainty without exposing provider payloads', async () => {
  connection.getAccountInfo = async () => { throw new Error('SECRET PROVIDER PAYLOAD'); };
  await assert.rejects(relay.readiness(101), error => error.status === 503 && !error.message.includes('SECRET'));
});
