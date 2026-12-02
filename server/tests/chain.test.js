const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const crypto = require("node:crypto");
const anchor = require("@anchor-lang/core");
const idl = JSON.parse(fs.readFileSync(path.join(__dirname, "../../chain/target/idl/voting_system.json"), "utf8"));
function fixture() {
  let calls = [], tx;
  const settings = new Map();
  const authority = new anchor.web3.PublicKey(Uint8Array.from({ length: 32 }, (_, i) => i + 1));
  const program = new anchor.Program(idl, new anchor.AnchorProvider(new anchor.web3.Connection("http://127.0.0.1:8899"), { publicKey: authority }, {}));
  const connection = {
    getSignatureStatuses: async (signatures, config) => { calls.push({ signatures, config }); return { value: signatures.map(() => ({ err: null, confirmationStatus: "finalized" })) }; },
    getTransaction: async () => tx,
    getMultipleAccountsInfo: async () => [],
    getBlockHeight: async () => 100,
  };
  const provider = { sendAndConfirm: async (tx) => { calls.push({ instructions: tx.instructions }); return "test-signature"; } };
  const fakeAnchor = { ...anchor, setProvider: () => {},
    web3: { ...anchor.web3, Connection: function () { return connection; }, Keypair: { fromSecretKey: () => ({ publicKey: authority }) } },
    AnchorProvider: function () { return provider; }, Wallet: function () {}, Program: function () { return program; } };
  const module = { exports: {} };
  const source = fs.readFileSync(path.join(__dirname, "../src/chain.js"), "utf8");
  vm.runInNewContext(source, { module, Buffer, Uint8Array, __dirname: path.join(__dirname, "../src"),
    process: { env: { TOKEN_PEPPER: "test-pepper", WALLET_PATH: "TEST_WALLET_PLACEHOLDER" } },
    require: (name) => name === "./rpc-fetch" ? require("../src/rpc-fetch") : name === "./settings" ? { get: (key) => settings.get(key) ?? null } : name === "@anchor-lang/core" ? fakeAnchor : name === "fs" ? {
      readFileSync: (file) => file === "TEST_WALLET_PLACEHOLDER" ? "[]" : JSON.stringify(idl),
    } : require(name),
  });
  const chain = module.exports;
  function transaction(batch, { candidateOverride, electionOverride, hashOverride } = {}) {
    const tokenHash = hashOverride ? [...Buffer.from(hashOverride, "hex")] : [...crypto.createHmac("sha256", "test-pepper").update("ABCDEF01").digest()];
    const el = chain.electionPda(electionOverride ?? 101);
    const pda = (seeds) => anchor.web3.PublicKey.findProgramAddressSync(seeds, program.programId)[0];
    const token = pda([Buffer.from("token"), el.toBuffer(), Buffer.from(tokenHash)]);
    const instructions = batch.map((b) => {
      const pos = pda([Buffer.from("position"), el.toBuffer(), Buffer.from([b.positionIndex])]);
      return new anchor.web3.TransactionInstruction({ programId: program.programId,
        keys: [el, pos, token, pda([Buffer.from("vote"), pos.toBuffer(), Buffer.from(tokenHash)]), authority, anchor.web3.SystemProgram.programId]
          .map((pubkey, i) => ({ pubkey, isSigner: i === 4, isWritable: [1, 2, 3, 4].includes(i) })),
        data: program.coder.instruction.encode("castVote", { tokenHash, candidateIndex: candidateOverride ?? b.candidateIndex }) });
    });
    const unsigned = new anchor.web3.Transaction({ feePayer: authority, recentBlockhash: anchor.web3.SystemProgram.programId.toBase58() }).add(...instructions);
    tx = { transaction: { message: unsigned.compileMessage() }, meta: { err: null } };
  }
  return { chain, calls, transaction, settings, program, connection, provider, authority };
}

function publishingFixture() {
  const f = fixture();
  const state = { election: null, positions: [], tokens: new Map(), created: 0, added: 0, sent: [], loseResponse: "" };
  const ballot = [{ name: "President", candidates: ["Ana", "Zed"] }, { name: "Secretary", candidates: ["Bea"] }];
  const el = f.chain.electionPda(101);
  f.program.account.election.fetchNullable = async () => state.election;
  f.program.account.election.fetch = async () => state.election;
  f.program.account.position.fetch = async (address) => {
    const index = state.positions.findIndex((_, i) => anchor.web3.PublicKey.findProgramAddressSync([
      Buffer.from("position"), el.toBuffer(), Buffer.from([i]),
    ], f.program.programId)[0].equals(address));
    return state.positions[index];
  };
  const lose = (step) => {
    if (state.loseResponse === step) { state.loseResponse = ""; throw new Error("Lost RPC response"); }
  };
  f.program.methods.createElection = (_id, title) => ({ accountsPartial: () => ({ rpc: async () => {
    state.created++;
    state.election = { authority: f.authority, title, status: 0, positionCount: 0, tokenCount: 0 };
    lose("election");
  } }) });
  f.program.methods.addPosition = (name, candidates) => ({ accountsPartial: () => ({ rpc: async () => {
    state.added++;
    state.positions.push({ election: el, index: state.election.positionCount++, name, candidates: [...candidates] });
    lose("position");
  } }) });
  f.program.methods.registerToken = (hash) => ({ accountsPartial: (accounts) => ({ instruction: async () =>
    new anchor.web3.TransactionInstruction({ programId: f.program.programId, data: Buffer.from(hash),
      keys: [{ pubkey: accounts.tokenRecord, isSigner: false, isWritable: true }] }),
  }) });
  f.connection.getMultipleAccountsInfo = async (addresses) => addresses.map((a) => state.tokens.get(a.toBase58()) ?? null);
  const tokenData = () => Buffer.concat([Buffer.from(idl.accounts.find((a) => a.name === "TokenRecord").discriminator), Buffer.from([0])]);
  const account = () => ({ owner: f.program.programId, data: tokenData() });
  f.provider.sendAndConfirm = async (tx) => {
    state.sent.push(tx.instructions.length);
    for (const ix of tx.instructions) {
      const key = ix.keys[0].pubkey.toBase58();
      assert.equal(state.tokens.has(key), false, "an existing token must never be sent again");
      state.tokens.set(key, account()); state.election.tokenCount++;
    }
    lose("tokens");
    return "test-signature";
  };
  return { ...f, state, ballot, el, account };
}

test("publishing resumes after lost election, position and token responses without duplicate accounts", async () => {
  for (const failedStep of ["election", "position", "tokens"]) {
    const { chain, state, ballot } = publishingFixture();
    state.loseResponse = failedStep;
    const tokens = Array.from({ length: 13 }, (_, i) => `RECOVERY-${i}`);
    const publish = async () => { await chain.createElection(101, "Recovery", ballot); await chain.registerTokens(101, tokens); };
    await assert.rejects(publish(), { status: 502 });
    await publish();
    assert.equal(state.created, 1); assert.equal(state.added, 2);
    assert.equal(state.tokens.size, 13); assert.deepEqual(state.sent, [6, 6, 1]);
    await publish();
    assert.deepEqual(state.sent, [6, 6, 1]);
  }
});

test("publishing rejects mismatched ballots, authority, closed elections and unknown token rosters before writes", async () => {
  for (const change of ["title", "authority", "candidate", "positionCount", "status", "tokens"]) {
    const { chain, state, ballot } = publishingFixture();
    await chain.createElection(101, "Recovery", ballot);
    if (change === "title") state.election.title = "Different";
    if (change === "authority") state.election.authority = anchor.web3.SystemProgram.programId;
    if (change === "candidate") state.positions[0].candidates.reverse();
    if (change === "positionCount") state.election.positionCount++;
    if (change === "status") state.election.status = 1;
    if (change === "tokens") state.election.tokenCount = 1;
    await assert.rejects(async () => {
      await chain.createElection(101, "Recovery", ballot);
      await chain.registerTokens(101, ["NEW-TOKEN"]);
    }, { status: 409 });
    assert.equal(state.created, 1); assert.equal(state.added, 2); assert.deepEqual(state.sent, []);
  }
});

test("RPC uncertainty never counts as a missing election or missing token", async () => {
  const { chain, program, connection, state, ballot } = publishingFixture();
  program.account.election.fetchNullable = async () => { throw new Error("RPC unavailable"); };
  await assert.rejects(chain.createElection(101, "Recovery", ballot), { status: 502 });
  assert.equal(state.created, 0);
  state.election = { authority: chain.authority, status: 0, tokenCount: 0 };
  connection.getMultipleAccountsInfo = async () => { throw new Error("RPC unavailable"); };
  await assert.rejects(chain.registerTokens(101, ["TOKEN"]), { status: 502 });
  assert.deepEqual(state.sent, []);
});

test("token recovery checks account ownership and discriminator and reconciles over 100 tokens", async () => {
  const { chain, state, ballot, account } = publishingFixture();
  await chain.createElection(101, "Recovery", ballot);
  const tokens = Array.from({ length: 107 }, (_, i) => `TOKEN-${i}`);
  await chain.registerTokens(101, tokens);
  assert.equal(state.tokens.size, 107);
  const sends = state.sent.length;
  const first = state.tokens.keys().next().value;
  state.tokens.set(first, { ...account(), owner: anchor.web3.SystemProgram.programId });
  await assert.rejects(chain.registerTokens(101, tokens), { status: 409 });
  state.tokens.set(first, { ...account(), data: Buffer.alloc(9) });
  await assert.rejects(chain.registerTokens(101, tokens), { status: 502 });
  state.tokens.set(first, account());
  const progress = [];
  await chain.registerTokens(101, tokens, (done) => progress.push(done));
  assert.deepEqual(progress, [107]); assert.equal(state.sent.length, sends);
});
test("saved election address resolves transferred IDs consistently without affecting other elections", () => {
  const { chain, settings } = fixture();
  const original = chain.electionPda(101).toBase58();
  const other = chain.electionPda(102).toBase58();
  settings.set("election_id", "999"); settings.set("election_address", original);
  assert.equal(chain.electionPda(999).toBase58(), original);
  assert.equal(chain.electionPda(102).toBase58(), other);
  settings.set("election_address", "");
  assert.notEqual(chain.electionPda(999).toBase58(), original);
});

test("results batch position reads and decode real account data in ballot order", async () => {
  for (const count of [13, 101]) {
    const { chain, program, connection, authority } = fixture();
    const el = chain.electionPda(101);
    let electionReads = 0;
    const batches = [];
    const data = await Promise.all(Array.from({ length: count }, (_, index) => program.coder.accounts.encode("position", {
      election: el, index, name: `Office ${index}`, candidates: ["Ana", "Zed"], votes: [new anchor.BN(index), new anchor.BN(0)],
    })));
    program.account.election.fetch = async () => {
      electionReads++; return { title: "Test", authority, status: 0, positionCount: count, tokenCount: 18 };
    };
    connection.getMultipleAccountsInfo = async (addresses) => {
      const start = batches.reduce((sum, size) => sum + size, 0); batches.push(addresses.length);
      return addresses.map((_, i) => ({ owner: program.programId, data: data[start + i] }));
    };
    const result = await chain.results(101);
    assert.equal(electionReads, 1); assert.deepEqual(batches, count === 13 ? [13] : [100, 1]);
    assert.equal(result.positions.length, count);
    assert.equal(result.positions[count - 1].name, `Office ${count - 1}`);
    assert.equal(result.positions[count - 1].candidates[0].votes, count - 1);
    connection.getMultipleAccountsInfo = async () => Array.from({ length: Math.min(count, 100) }, () => null);
    await assert.rejects(chain.results(101), { code: "CHAIN_DATA_MISMATCH" });
  }
});

test("rate-limit errors remain actionable and do not expose the provider error payload", async () => {
  const { chain, program } = fixture();
  program.account.election.fetch = async () => { throw new Error("429 Too Many Requests PRIVATE_API_KEY"); };
  await assert.rejects(chain.results(101), (error) => {
    assert.equal(error.status, 429); assert.equal(error.code, "RPC_RATE_LIMITED");
    assert.ok(!error.message.includes("PRIVATE")); return true;
  });
});
test("signature status reader searches history and chunks requests at 256", async () => {
  const { chain, calls } = fixture();
  const statuses = await chain.signatureStatuses(Array.from({ length: 600 }, (_, i) => `test-signature-${i}`));
  assert.equal(statuses.length, 600); assert.deepEqual(calls.map((c) => c.signatures.length), [256, 256, 88]);
  assert.ok(calls.every((c) => c.config.searchTransactionHistory === true));
});
test("real Anchor decoder verifies a matching batch and rejects changed candidate/election", async () => {
  const { chain, transaction } = fixture(); const batch = [{ positionIndex: 0, candidateIndex: 1 }, { positionIndex: 1, candidateIndex: 0 }];
  transaction(batch); assert.equal(await chain.matchesVoteTransaction("test", 101, "ABCDEF01", batch), true);
  assert.equal(await chain.matchesVoteTransaction("test", 101, "ABCDEF02", batch), false);
  assert.equal(await chain.matchesVoteTransaction("test", 101, "ABCDEF01", []), false);
  transaction(batch, { candidateOverride: 2 }); assert.equal(await chain.matchesVoteTransaction("test", 101, "ABCDEF01", batch), false);
  transaction(batch, { electionOverride: 102 }); assert.equal(await chain.matchesVoteTransaction("test", 101, "ABCDEF01", batch), false);
});
test("safe logger excludes raw RPC payload and credentials", () => {
  const { logError } = require("../src/errors");
  const original = console.error;
  const lines = [];
  console.error = (line) => lines.push(line);
  try { logError("test_failure", Object.assign(new Error("PRIVATE_TOKEN SECRET_KEY VOTER_CHOICES"), { status: 502 })); }
  finally { console.error = original; }
  assert.deepEqual(lines.map((line) => JSON.parse(line)), [{ event: "test_failure", status: 502 }]);
});

test("stored blockchain hashes decode directly and token registration retries skip existing accounts", async () => {
  const { chain, state, ballot, transaction } = publishingFixture();
  const hash = "12".repeat(32), batch = [{ positionIndex: 0, candidateIndex: 1 }];
  transaction(batch, { hashOverride: hash });
  assert.equal(await chain.matchesVoteTransaction("local", 101, { hash }, batch), true);
  assert.equal(await chain.matchesVoteTransaction("local", 101, { hash: "34".repeat(32) }, batch), false);
  await chain.createElection(101, "Recovery", ballot);
  const first = await chain.ensureRegisteredTokens(101, [{ hash }]); assert.equal(first.complete, true);
  // A later verification can add a credential without re-registering the first.
  const tokens = [{ hash }, { hash: "34".repeat(32) }];
  const second = await chain.ensureRegisteredTokens(101, tokens); assert.equal(second.complete, true);
  const third = await chain.ensureRegisteredTokens(101, tokens); assert.equal(third.complete, true);
  assert.deepEqual(state.sent, [1, 1]); assert.equal(state.tokens.size, 2);
});
