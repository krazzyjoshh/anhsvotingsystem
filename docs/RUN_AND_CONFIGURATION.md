# Run and configuration

Updated 6 December 2026, Asia/Manila.

**Current voting flow:** read [school-funded voting](SCHOOL_FUNDED_VOTING.txt).
Students confirm their email, enter their assigned token and submit their ballot
without a personal wallet or treasury payment. The school relayer signs and pays
the network fee and receipt rent; actual RPC proof is required before recording
participation. The active devnet program is deployed and relay readiness passes.
The [November wallet audit](SOLANA_WALLET_AUDIT_2026-11-17.md) is historical.

The application uses Express, React, persistent SQLite, signed admin/voter sessions,
email OTP delivered through SMTP, and the Solana voting program. The production
code contains no alternative demo runtime. Initial startup applies additive
database migrations and creates the administrator specified in the environment
only when no administrator exists. Students, candidates, tokens and votes come
from actual application operations; CSV templates contain headers only.

The production server, database, email integration and voting program have been
verified end to end with actual local services. Public launch still depends on
the real school configuration and the operator's public-cluster deployment.

## This computer

The active installation has its private configuration in `.runtime/wallet-devnet.env`,
its database in `.runtime/wallet-devnet.sqlite`, and service wallets in `.runtime/wallets/`.
The previous local profile (`.runtime/server.env` and `.runtime/data.sqlite`) is
preserved separately; it is not the active devnet database.
These files are ignored by Git and are outside the public frontend directory.
The original `server/.env` and `server/data.sqlite` remain separate.

The new program address is `6Bc1ffmXTpmTyhnKpjQbPNzZ6z5sgcZwEQvepgFAM5zV`.
The old program and its election accounts remain on their original network.
No live-cluster deployment, authority transfer, vote or election update was
performed during this work. The new program must be deployed by its operator
before using it on a public cluster.

From PowerShell in the project directory:

```powershell
$env:ANHS_ENV_FILE = (Resolve-Path '.runtime/wallet-devnet.env').Path
npm.cmd --prefix server run db:migrate
npm.cmd --prefix web run build
npm.cmd start
```

The configured local application is at `http://127.0.0.1:4000`, with admin login
at `/admin/login` and health at `/api/health`. Use the real `ADMIN_EMAIL` and
`ADMIN_PASSWORD` in the private configuration. Startup never resets an existing
administrator password; use `server/scripts/reset-admin.js` with an explicit
database path when a password reset is needed.

Stop the running application before starting another instance on the same port.
After editing environment values, restart the Node.js process.

## Fresh checkout

Use Node.js 24 LTS and npm:

```sh
npm ci
npm --prefix server ci
npm --prefix web ci
```

Copy `server/.env.example` to a private environment file and fill in the values
below. `npm start` reads `server/.env` by default; `ANHS_ENV_FILE` selects another
file. Runtime environment variables take priority. An unreadable explicitly
selected file fails startup instead of falling back to a different election.

```sh
npm --prefix server run db:migrate
npm --prefix web run build
npm start
```

`DB_PATH` must be absolute. The migration command is idempotent; it creates the
schema and checks SQLite integrity. Preserve the database and its WAL/SHM files
when moving an existing election, following the storage transfer guide.

For frontend development, `npm run dev` serves the UI on port 5173 and proxies
the API on port 4000. Production startup serves the built UI and API together.

## Environment variables

| Variables | Required value |
| --- | --- |
| `DB_PATH` | Absolute SQLite file path on persistent storage |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD` | Real initial administrator credentials |
| `JWT_SECRET`, `TOKEN_PEPPER` | Independent private random secrets, at least 32 characters each; example placeholders are rejected in production |
| `OTP_SECRET`, `NULLIFIER_SECRET` | Independent private random secrets, at least 32 characters each, for verification security and election nullifiers |
| `SOLANA_RPC_URL` | Actual HTTPS Solana JSON-RPC endpoint; a private provider URL stays on the server |
| `SOLANA_CLUSTER` | Network matching the RPC: `localnet`, `devnet`, `testnet` or `mainnet-beta` |
| `SOLANA_EXPECTED_GENESIS_HASH` | Full expected genesis; public clusters are also checked against their known identities; required explicitly for localnet |
| `TREASURY_WALLET`, `VOTE_PRICE_SOL` | Historical wallet-intent recovery only; new school-funded votes do not make this transfer |
| `SOLANA_PROGRAM_ID` | Address of the matching compiled program on that network |
| `WALLET_PATH` or `AUTHORITY_SECRET_KEY` | Election authority wallet file, or its private 64-byte JSON secret-key array |
| `WALLET_JSON` | Alternative private wallet array supported by the production launcher |
| `FEE_PAYER_SECRET_KEY` | School relayer's private 64-byte JSON array; signs ballots and pays network fees plus receipt rent; keep this separate wallet funded |
| `APP_ORIGIN` | Exact browser origin; use HTTPS for the public site, with comma-separated origins when needed |
| `SCHOOL_EMAIL_DOMAIN` | Exact approved working student email domain after `@` |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_FROM` | Actual SMTP transport and authorized sender; 587 with STARTTLS or 465 with TLS |
| `SMTP_USER`, `SMTP_PASSWORD` | Sender's SMTP credentials when authentication is required |
| `PRIVACY_CONTACT`, `DATA_RETENTION_NOTICE` | School-approved contact and retention notice |
| `PORT`, `HOST` | Listening port/address; alwaysdata provides its own binding |

Optional settings are `SOLANA_COMMITMENT` (`confirmed` or `finalized`),
`PUBLIC_LIVE_RESULTS`, `FEE_PAYER_LOW_SOL`, and `TRUST_PROXY_HOPS` for a known
reverse-proxy topology. `GOOGLE_CLIENT_ID` supports the optional Google identity
endpoints; the student UI uses email OTP and does not require it.

Keep `TOKEN_PEPPER` and `NULLIFIER_SECRET` unchanged while continuing an existing
election. A different program/network needs its own database and election setup;
a locally published election does not become a public-cluster election by
changing the RPC URL.
Do not change the treasury/price while wallet intents are pending. Preserve their
approved configuration for reconciliation. `RPC_URL` is a legacy alias; remove
it or make it identical when setting `SOLANA_RPC_URL`.

## Local Solana service

Solana CLI 3.1.10, Anchor CLI 1.2.0, Rust 1.89.0, Node.js 24 and Yarn are installed
inside Ubuntu for the `anhsbuild` user. The build workspace on this computer is
`/home/anhsbuild/anhs-contract/chain`. The matching program keypair is stored
privately under `.runtime/wallets/` and `chain/target/deploy/`.

The build uses SBPF v0 for compatibility with the installed validator. In a
Linux/WSL shell with the tools on PATH:

```sh
cd chain
yarn install --frozen-lockfile
yarn run build
```

The outputs are `target/deploy/voting_system.so` and
`target/idl/voting_system.json`. The IDL included with the backend comes from
the actual compiler. Keep it in sync when rebuilding the program.

`scripts/start-local-chain.sh` starts a real local Solana validator and resumes
its persistent ledger. Set `SOLANA_PROGRAM_ID`, `SOLANA_PROGRAM_FILE` and
`SOLANA_LEDGER_PATH` in the Linux environment. Optional `SOLANA_RPC_PORT` and
`SOLANA_BIND_ADDRESS` default to 8899 and 127.0.0.1. Keep the ledger on the Linux
filesystem. The actual app now uses devnet; this validator is optional local
development infrastructure, not a devnet or mainnet connection. The old local
service was stopped and its automatic startup disabled to release RAM. Its
ledger was preserved.

For the prepared service on this PC, start/stop/status instructions are recorded
in `.runtime/LOCAL_SERVICES.md`. Authority and relayer balances come from actual
local RPC accounts. The application uses the same transaction code on a public
cluster when the operator supplies matching deployment and wallet configuration.

## Checks

```sh
npm --prefix server test
npm --prefix web test
npm --prefix web run build
npm --prefix server run test:startup
npm --prefix server run solana:check
npm --prefix server run smtp:check
npm --prefix server run diagnose
```

The contract tests are under `chain/tests`; `yarn run test` uses a temporary local
validator. Stop another validator using the same ports first. The full service
check is `npm --prefix server run test:flow`: it requires a local validator with
the compiled program, OpenSSL, and server dev dependencies. Set
`LOCAL_SOLANA_RPC_URL` to choose a loopback RPC. It starts the production server
with a temporary database, generates isolated test identities, delivers actual
SMTP messages over authenticated STARTTLS to its local mailbox, and sends actual
local-chain transactions. It rejects public RPC endpoints. Test infrastructure
is confined to the test files and does not populate the application database.

`test:startup` requires a real loopback validator (set `LOCAL_SOLANA_RPC_URL`). It
exercises the real production HTTP server, private-path protection,
admin login and SQLite persistence across restart with isolated generated
credentials and a temporary database. It does not read the operator's private
environment file. To check an extracted package, set `ANHS_STARTUP_ROOT` to its
absolute directory; installations inside hidden directories are supported.

## Remaining operator actions before live use

1. Supply the correct approved school email domain and official voter roll with
   verified email addresses. `anhs.edu.ph` returned NXDOMAIN in both the local
   resolver and Google Public DNS during this session. Registration remains
   closed pending a working domain and authorized inbox delivery check.
2. Supply school-approved privacy contact/retention information.
3. Deploy the compiled voting program yourself to the chosen public cluster and
   fund the matching election-authority and separate relayer wallets there.
   Public devnet returned no account for the new program during this audit.
4. Configure the public HTTPS origin and persistent database on alwaysdata,
   following `docs/ALWAYSDATA.md`. Use a fresh unpublished database for a new
   network; retain the previous election's database and wallet configuration.
5. Import the official roll, configure the real ballot, verify OTP delivery to an
   authorized student's inbox, then publish and open the election when approved.

The SMTP sender's connection, TLS and authentication have passed. The local
end-to-end test verifies actual mail delivery to its local mailbox. Delivery to
the school's external inbox still needs a real reachable approved address.
