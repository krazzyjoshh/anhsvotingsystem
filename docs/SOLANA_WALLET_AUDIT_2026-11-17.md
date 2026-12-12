# Solana truth audit and wallet verification

17 November 2026, Asia/Manila. This report distinguishes the initial audit from
the resulting implementation. No public-cluster deployment was performed.

## Before the changes

The installation used a real Agave 3.1.10 local validator, not a public cluster.
The exact original runtime settings were `.runtime/server.env:16` (`RPC_URL`,
`http://127.0.0.1:8899`) and line 18 (`SOLANA_CLUSTER=localnet`). The RPC answered
with genesis `81mcQV8idPDFM6UBTCi2EfeMdd2YnEvksC5eF4Faxh3L`, slot 7797. Authority
and relayer balances were both 20 local SOL, read through `getBalance`, funded
by the local validator faucet. These funds have no monetary value and cannot
be found on public Solscan.

The production receipt path signed a custom `cast_ballot` transaction with the
server relayer. It was a real transaction, but no Phantom/Solflare connection or
treasury transfer existed. A legacy all-abstain branch recorded participation
without broadcasting. Planning costs used hardcoded rent/fee formulas. Those
behaviors did not satisfy the requested wallet-payment flow.

The audit answer was provided before editing. The original database, environment,
wallets, program and published accounts were preserved. Historical records without
a transaction remain historical records; they are not retroactively described as
blockchain proof.

## Current configuration and verified network

The active private file is `.runtime/wallet-devnet.env`; the database is
`.runtime/wallet-devnet.sqlite`. The previous local database and original
`server/.env` / `server/data.sqlite` remain separate.

| Setting | Current value |
| --- | --- |
| `SOLANA_RPC_URL` | `https://api.devnet.solana.com` |
| `SOLANA_CLUSTER` | `devnet` |
| Expected/observed genesis | `EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG` |
| `TREASURY_WALLET` | `d2U439vfFaC9EpBWDhhPrVB5RwKrCUquyxqSHtC8vdL` |
| `VOTE_PRICE_SOL` | `0.000001` = 1,000 lamports, approved by the operator |
| `SOLANA_PROGRAM_ID` | `6Bc1ffmXTpmTyhnKpjQbPNzZ6z5sgcZwEQvepgFAM5zV` |

`server/src/solana-network.js` resolves and validates the endpoint and cluster.
The legacy `RPC_URL` name is accepted only when absent or identical to
`SOLANA_RPC_URL`. A conflicting value fails. Startup calls `getVersion`,
`getGenesisHash` and `getSlot` before listening. An unreachable RPC, malformed
response or wrong genesis prevents the HTTP listener from starting. Logs include
cluster/genesis/slot/version, never the provider URL or API key. Localnet requires
an explicit expected genesis; it cannot masquerade as devnet/mainnet.

The public devnet RPC was reached from this PC. Its treasury account returned
11,698,347,520 lamports during the audit. This was an actual RPC response, not a
stored balance; it can change.

**Public devnet voting is still blocked:** `getAccountInfo` returned no account
for the new program address. The operator must deploy the matching binary and
fund its service authority/relayer on devnet. No successful public-devnet wallet
vote or manual Phantom/Solflare approval is claimed by this report.

## Where the real flow is implemented

| Concern | File |
| --- | --- |
| Official Phantom/Solflare adapters and provider | `web/src/components/WalletVote.jsx` |
| Client `signTransaction`, quote review and confirmation UI | `web/src/pages/Vote.jsx` |
| Exact integer SOL pricing / approved public treasury | `server/src/wallet-config.js` |
| RPC-only wallet balances, real transfer, proof verification | `server/src/wallet-voting.js` |
| Token-authenticated prepare/broadcast/submit routes | `server/src/routes/voter.js` |
| Durable intents and globally unique signatures | `server/src/wallet-schema.js` |
| Compiler-derived custom ballot instruction | `server/src/receipt-chain.js` |
| Signature, balance changes, network fee and Solscan receipt | `server/src/receipts.js`, `web/src/pages/Verify.jsx` |
| RPC-derived administrative cost estimates | `server/src/chain.js` |

1. The student authenticates with the real private voting token and connects an
   installed wallet. No endpoint accepts a voter seed phrase or private key.
2. The server validates the published on-chain ballot, eligibility, amount,
   treasury, network genesis, wallet funds and relayer readiness.
3. One legacy-format Solana transaction contains **two instructions**:
   `SystemProgram.transfer(voter -> treasury, exact lamports)` and the existing
   program's `cast_ballot` (including all-abstain ballots). They execute atomically.
4. The service relayer partially signs only its program authorization. The
   browser wallet signs as voter and fee payer. The server has service keys for
   election administration/receipt rent, never the voter's private key.
5. The client reviews and checks the exact sender, receiver, amount and program
   before requesting wallet approval. An exact-message, fully signed transaction
   is relayed to the real RPC. A signature alone can also reconstruct that exact
   transaction with the stored service signature; the wallet signature is
   cryptographically checked before any retry.
6. The backend obtains `getSignatureStatuses` with history and `getTransaction`
   at confirmed/finalized commitment. It rejects failed/unsettled transactions,
   a different message/sender/treasury/amount, altered instructions, reused
   signatures, incorrect wallet debit/treasury credit or missing ballot PDA.
7. Only then does one SQLite transaction mark participation, store the unique
   signature and create the receipt. Prepared/submitted intents are processing
   records, not counted votes. The old unsigned/all-abstain HTTP bypass is closed;
   published legacy elections remain readable but cannot use an unsigned submit.
8. Pending signatures survive restart. A background worker verifies them without
   depending on the browser. Replacement waits for a safe expiration check using
   finalized block height and the absence of the on-chain receipt. It never
   replaces a timeout with an immediate new charge. Processing eligibility is
   locked until reconciliation finishes.

The existing custom program remains relay-authorized. It enforces ballot rules
and the receipt PDA, but does not independently store the treasury or price.
Payment enforcement is the application's exact co-signed message plus its backend
RPC verification. The service relayer is a privileged school key; possession of
it permits direct calls to the existing raw ballot instruction outside this app.
Such calls cannot pass the app's wallet-payment verification. This design does
not claim a trustless, independently payment-gated on-chain program. Secure the
service keys and use the ledger check to detect external/unreconciled calls.

### What SOL pays for

The voter pays the configured 1,000-lamport treasury transfer **plus** the actual
network fee. Two signatures are required by this existing program design. The
real local execution charged 10,000 lamports in fees: the observed wallet debit
was 11,000 lamports. This is evidence from that transaction, not a hardcoded fee
promise. `getFeeForMessage` quotes each exact prepared message; `meta.fee` is the
final fee recorded in the receipt. The relayer separately funds the receipt
account's RPC-quoted rent exemption. No hidden treasury surcharge is added.

When the custom ballot fails, the transfer rolls back. A transaction that reached
the chain and failed can still charge its network fee. A rejected wallet prompt
does not broadcast through the app. A preflight rejection does not prove that a
previous send failed, so the app preserves and checks the existing intent.

### Privacy

The public wallet and transfer make ballot linkage possible. The custom ballot
instructions already expose choices. This is not cryptographic anonymity. No
name, LRN, email, OTP or private voting token is placed in either instruction.
The temporary processing link is cleared on completion. The privacy notice and
consent version were updated; historical consent records are not rewritten.

## Mocks, simulations and hardcoded values inventory

- No production wallet/balance/payment-success fallback is used. RPC failures
  produce an error or an unavailable value, never a fabricated SOL balance.
- `design/figma/` contains static design mockups, and ignored `.browser-tools/`
  contains earlier QA fixtures. The ignored `deployment/` directory also retains
  historical packages and a sample CSV from earlier work. None is an active
  application data source; the new source package excludes those directories
  and its public CSV templates contain headers only. Use the current wallet
  package rather than an old archive.
- `server/tests/helpers/qa-app.cjs` replaces mail transport and chain reads for
  isolated UI/API unit tests. `server/tests/integration.test.js`,
  `registration.test.js`, `chain.test.js`, `receipt-chain.test.js`,
  `system-audit-fixes.test.js`, `relay-setup.test.js` and startup/configuration
  unit tests contain explicit fixtures/stubs. Historical relay state-machine
  tests call the old module directly; that module is not the current HTTP voting
  route. A passing fixture is not evidence of a public-chain payment.
- Browser fixtures occur in `web/tests/{admin,audit-fixes,candidates,csv,pages,
  publishing,registration,tokens,voter,voter-session,wallet}-browser.cjs` and the shared
  helper used by `qa-e2e.cjs`. These are test-only code, never imported by the app.
- `server/tests/flow.e2e.cjs` instead runs the unchanged production server,
  temporary real SQLite, authenticated STARTTLS SMTP and a real local validator.
  Generated identities/keys belong to the isolated test. Its actual client-side
  signatures, account balance changes and RPC metadata are the integration proof.
  It does not use a mock transaction response or seed application records.
- `server/scripts/setup-receipt-relay.js` deliberately calls the real RPC
  `simulateTransaction` before an explicit operator apply. Simulation alone is
  never accepted as a vote, payment or confirmed deployment.
- Native contract tests and the flow check use the local faucet. Airdrops are
  real transactions on that local ledger, not valuable mainnet SOL.
- Rust fields named `placeholder` are existing one-byte on-chain record markers,
  not unimplemented functions. Their account layouts were preserved.
- Network genesis constants and account sizes are protocol identities/layouts.
  They are not sample balances. The former fixed rent/fee formula was replaced
  with actual RPC rent and message fee quotes.

## Verify independently

Start the configured app from PowerShell:

```powershell
$env:ANHS_ENV_FILE = (Resolve-Path '.runtime/wallet-devnet.env').Path
npm.cmd --prefix server run solana:check
npm.cmd start
```

Stop the currently running instance first when restarting. `solana:check` is
read-only; it exits unsuccessfully if the public voting program is missing.

Devnet checklist:

1. Deploy the matching voting program yourself; keep the binary, generated IDL
   and configured program ID aligned. Fund its authority and separate relayer on
   **devnet**. Preserve the original program and old databases.
2. Install Phantom or Solflare, select devnet, and obtain free test SOL through
   the official faucet: https://faucet.solana.com/. Alternatively, in Ubuntu:
   `solana airdrop 1 YOUR_PUBLIC_WALLET --url devnet`. Faucets can rate-limit;
   never substitute a made-up balance when they do.
3. Configure the official roll/working school emails, verify real inbox delivery,
   publish the real ballot and open voting through the admin UI.
4. Connect the wallet, prepare the ballot and compare the displayed treasury,
   1,000-lamport amount, fee quote, network and wallet balance. Approve only the
   intended transaction in the wallet.
5. Copy the receipt's full signature and open its Solscan link. On devnet it is
   `https://solscan.io/tx/SIGNATURE?cluster=devnet`. Check success, fee payer/from,
   treasury/to, amount, fee and the custom ballot instruction. The receipt shows
   the actual transaction's pre/post wallet balances. The wallet's latest balance
   can differ if you made other transfers or received another airdrop.
6. Independently re-query the chain using the same private environment:

```powershell
npm.cmd --prefix server run vote:verify -- --signature YOUR_SIGNATURE --sender YOUR_PUBLIC_WALLET
```

The verifier prints verified network/genesis, from/to, amount, fee, slot and
before/after lamports, or fails. It never signs, sends a transaction or opens the
application database. A standalone treasury transfer without the matching ballot
instruction does not pass.

Mainnet checklist:

- Complete the devnet wallet and failure checks first. Mainnet SOL has real value.
- Choose an explicitly approved mainnet treasury and price. Do not automatically
  treat a devnet amount as an approved mainnet charge.
- Use a fresh persistent mainnet database and the program actually deployed on
  mainnet. Set `SOLANA_CLUSTER=mainnet-beta`, your mainnet `SOLANA_RPC_URL`, and
  expected genesis `5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d`. Prefer
  `SOLANA_COMMITMENT=finalized` for settlement. Keep previous records intact.
- Fund the service accounts and voter wallet on that actual network. Mainnet
  has no free public SOL faucet. Solscan links omit the devnet query parameter.

## Failures and observable handling

| Failure | What the app does |
| --- | --- |
| Missing/insufficient voter SOL | RPC balance/fee check rejects preparation; no vote or receipt |
| Missing treasury minimum balance | Blocks a small transfer to an unfunded new treasury |
| Relayer lacks receipt rent | Blocks preparation; displays service funding error |
| User rejects/disconnects wallet | Displays cancellation/connection error; no app broadcast without signatures |
| Changed amount/receiver/sender/instructions | Rejects signed bytes or on-chain proof |
| Reused signature/token | Unique intent signature, token claim and on-chain receipt prevent a second count |
| Expired blockhash | Verifies existing intent and finalized expiry before permitting replacement |
| Processed/unconfirmed signature | Remains pending; never records a successful DB vote |
| Failed on-chain ballot | Transfer rolls back; no DB vote; network fee can still be charged |
| RPC timeout/429 or dropped response | Preserves exact intent/signature; retries verification without a new charge |
| Server/browser closes after send | Durable worker reconciles actual RPC proof after restart |
| RPC points to wrong cluster | Startup/money-sensitive genesis checks fail |
| Missing public voting program | Preflight/readiness fails; no simulated election/vote |

## alwaysdata readiness and limits of this audit

Use Node.js 24 and the site command
`node /home/ACCOUNT/anhsvotingsystem/server/scripts/start-alwaysdata.js`.
The launcher honors the platform's `IP`/`HOST` and `PORT`. Set private environment
values or an explicit Linux `ANHS_ENV_FILE`; never transfer a Windows `DB_PATH`.
Use `/home/ACCOUNT/anhs-vote-data/data.sqlite` on persistent account storage.
Enable HTTPS for the site and set the exact public `APP_ORIGIN`. Wallet extensions
require a secure context (localhost is allowed for local use).

Node's HTTPS RPC calls need outbound TCP 443 to your RPC provider; the browser
uses a constrained authenticated proxy, so the provider key is not embedded in
the frontend. Check provider IP allowlists against the alwaysdata account's
outbound address. No public port 8899 or local validator is required on the host.

Run `npm --prefix server run solana:check` **from the alwaysdata SSH shell** with
the final environment before starting the site. This verifies its actual DNS,
TLS, outbound request, genesis, treasury and program. This audit verified outbound
RPC from this PC; it had no authenticated alwaysdata session and does not claim
to have tested the host's outbound connectivity or deployed the site.

Use a dedicated Helius/QuickNode or another suitable provider for live users;
the public endpoint is rate-limited and has no production SLA. Configure its URL
only in `SOLANA_RPC_URL`. The same implementation works with either provider.

Primary references: [Solana RPC/clusters](https://solana.com/docs/references/clusters),
[getTransaction](https://solana.com/docs/rpc/http/gettransaction),
[transaction fees](https://solana.com/docs/core/fees),
[official Wallet Adapter](https://github.com/anza-xyz/wallet-adapter/blob/master/APP.md),
[alwaysdata Node.js configuration](https://help.alwaysdata.com/en/docs/web-hosting/languages/nodejs/configuration/),
[QuickNode Solana RPC](https://www.quicknode.com/docs/solana).
