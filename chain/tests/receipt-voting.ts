import * as anchor from '@anchor-lang/core';
import { assert } from 'chai';
import { createHmac } from 'crypto';

describe('receipt voting (additive protocol)', () => {
  const configured = anchor.AnchorProvider.env();
  const provider = new anchor.AnchorProvider(configured.connection, configured.wallet,
    { commitment: 'confirmed', preflightCommitment: 'confirmed' });
  anchor.setProvider(provider);
  const program: any = anchor.workspace.votingSystem;
  const authority = provider.wallet.publicKey;
  const relayer = anchor.web3.Keypair.generate();
  const stranger = anchor.web3.Keypair.generate();
  const sys = anchor.web3.SystemProgram.programId;
  const id = new anchor.BN(Date.now() + 1000);
  const find = (seeds: Buffer[]) => anchor.web3.PublicKey.findProgramAddressSync(seeds, program.programId)[0];
  const election = find([Buffer.from('election'), id.toArrayLike(Buffer, 'le', 8)]);
  const config = find([Buffer.from('relay'), election.toBuffer()]);
  const pos = (i: number) => find([Buffer.from('position'), election.toBuffer(), Buffer.from([i])]);
  const nullifier = (token: string) => createHmac('sha256', 'test-server-secret').update(token + id.toString()).digest();
  const receipt = (hash: Buffer) => find([Buffer.from('receipt'), election.toBuffer(), hash]);
  const hash = nullifier('TEST-TOKEN-128-BITS-OR-LONGER');
  async function rejected(fn: () => Promise<any>, pattern: RegExp) {
    try { await fn(); } catch (e: any) {
      let logs = e.logs || [];
      const signature = e.signature || e.message?.match(/^Transaction ([1-9A-HJ-NP-Za-km-z]+) resulted/)?.[1];
      if (!logs.length && signature) {
        const failed = await provider.connection.getTransaction(signature, { commitment: 'confirmed', maxSupportedTransactionVersion: 0 });
        logs = failed?.meta?.logMessages || [];
      }
      assert.match([e.message, ...logs].join(' '), pattern); return;
    }
    assert.fail('Expected transaction rejection');
  }
  async function vote(h: Buffer, choices: number[], signer = relayer, accounts = [pos(0), pos(1)]) {
    const ix = await program.methods.castBallot([...h], Buffer.from(choices)).accountsPartial({ election, relayConfig: config,
      voteReceipt: receipt(h), relayer: signer.publicKey, systemProgram: sys })
      .remainingAccounts(accounts.map((pubkey) => ({ pubkey, isWritable: true, isSigner: false }))).instruction();
    // Authority is intentionally absent from this transaction's signer list.
    return anchor.web3.sendAndConfirmTransaction(provider.connection, new anchor.web3.Transaction().add(ix), [signer], { commitment: 'confirmed' });
  }
  it('creates an election with no registered tokens and a separate relayer', async () => {
    await provider.sendAndConfirm(new anchor.web3.Transaction().add(...[relayer, stranger].map((k) =>
      anchor.web3.SystemProgram.transfer({ fromPubkey: authority, toPubkey: k.publicKey, lamports: 100000000 }))));
    await program.methods.createElection(id, 'Receipt test').accountsPartial({ election, authority, systemProgram: sys }).rpc();
    for (let i = 0; i < 2; i++) await program.methods.addPosition(`Office ${i}`, ['A', 'B'])
      .accountsPartial({ election, position: pos(i), authority, systemProgram: sys }).rpc();
    await program.methods.configureRelay(relayer.publicKey).accountsPartial({ election, relayConfig: config, authority, systemProgram: sys }).rpc();
    assert.equal((await program.account.election.fetch(election)).tokenCount, 0);
    const c = await program.account.relayConfig.fetch(config);
    assert.equal(c.relayer.toBase58(), relayer.publicKey.toBase58());
  });
  it('seals positions and legacy token registration as soon as the relay is configured', async () => {
    await rejected(() => program.methods.addPosition('Another office', ['C'])
      .accountsPartial({ election, position: pos(2), authority, systemProgram: sys }).rpc(), /ElectionLocked/);
    const tokenHash = Buffer.alloc(32, 7);
    const tokenRecord = find([Buffer.from('token'), election.toBuffer(), tokenHash]);
    await rejected(() => program.methods.registerToken([...tokenHash])
      .accountsPartial({ election, tokenRecord, authority, systemProgram: sys }).rpc(), /ElectionLocked/);
    assert.isNull(await provider.connection.getAccountInfo(pos(2)));
    assert.isNull(await provider.connection.getAccountInfo(tokenRecord));
    assert.equal((await program.account.election.fetch(election)).positionCount, 2);
  });
  it('rejects before opening and rolls back receipt initialization', async () => {
    await rejected(() => vote(hash, [0, 1]), /ElectionNotOpen/);
    assert.isNull(await provider.connection.getAccountInfo(receipt(hash)));
    await program.methods.setStatus(1).accountsPartial({ election, authority }).rpc();
  });
  it('rejects unauthorized relayers and invalid or reordered ballots', async () => {
    await rejected(() => vote(hash, [0, 1], stranger), /ConstraintHasOne|has one/);
    await rejected(() => vote(hash, [0]), /InvalidBallot/);
    await rejected(() => vote(hash, [0, 9]), /InvalidOption/);
    await rejected(() => vote(hash, [0, 1], relayer, [pos(1), pos(0)]), /InvalidBallot/);
    assert.isNull(await provider.connection.getAccountInfo(receipt(hash)));
    assert.equal((await program.account.position.fetch(pos(0))).votes[0].toNumber(), 0);
  });
  it('atomically counts a whole ballot with an unregistered nullifier', async () => {
    await vote(hash, [0, 1]);
    assert.isNotNull(await provider.connection.getAccountInfo(receipt(hash)));
    assert.equal((await program.account.position.fetch(pos(0))).votes[0].toNumber(), 1);
    assert.equal((await program.account.position.fetch(pos(1))).votes[1].toNumber(), 1);
  });
  it('init receipt PDA rejects a double vote without changing any tally', async () => {
    await rejected(() => vote(hash, [1, 0]), /already in use|already been processed/);
    assert.equal((await program.account.position.fetch(pos(0))).votes[0].toNumber(), 1);
    assert.equal((await program.account.position.fetch(pos(0))).votes[1].toNumber(), 0);
  });
  it('all-abstain ballots also consume one receipt and cannot be replayed', async () => {
    const h = nullifier('ANOTHER-TEST-TOKEN');
    await vote(h, [255, 255]);
    assert.isNotNull(await provider.connection.getAccountInfo(receipt(h)));
    await rejected(() => vote(h, [0, 0]), /already in use|already been processed/);
    assert.equal((await program.account.position.fetch(pos(0))).votes[0].toNumber(), 1);
  });
  it('rejects after closing and leaves the unused receipt absent', async () => {
    await program.methods.setStatus(2).accountsPartial({ election, authority }).rpc();
    const h = nullifier('AFTER-CLOSED');
    await rejected(() => vote(h, [0, 0]), /ElectionNotOpen/);
    assert.isNull(await provider.connection.getAccountInfo(receipt(h)));
  });
});
