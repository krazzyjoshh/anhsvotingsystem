# anhs-voting-system-blockchain

ANHS Vote is a school election system for Agusan National High School. It includes a student interface, admin portal, validated voter-roll import, email confirmation, voting tokens, receipts, public results, and Solana integration.

Read [school-funded voting](docs/SCHOOL_FUNDED_VOTING.txt) for the current flow:
students submit without connecting a wallet; the school relayer pays network
fees and receipt rent. The backend verifies blockchain proof before recording
participation. The November [wallet audit](docs/SOLANA_WALLET_AUDIT_2026-11-17.md)
documents the previous student-paid flow and its retained historical records.

See [run instructions, required environment variables and remaining operator setup](docs/RUN_AND_CONFIGURATION.md) for the current production application. The original election database and previous local installation remain separate from the active devnet installation.

## Requirements

- Node.js 24 LTS with npm
- A browser and access to the configured Solana RPC
- The matching voting program, election authority wallet and separate relay wallet

## Install and run

```sh
npm ci
npm --prefix server ci
npm --prefix web ci
```

For a new local setup, copy `server/.env.example` to `server/.env` and supply the required values. To continue an existing election, privately restore the original `server/.env`, SQLite database and any remaining WAL/SHM files, and existing wallet. Preserve `TOKEN_PEPPER` and update `WALLET_PATH` for the new machine. Stop the old app before copying the database and keep the old writable copy stopped after migration.

The backend requires `chain/target/idl/voting_system.json`, which is included in this repository and generated from the voting program. `SOLANA_PROGRAM_ID`, network and wallets must match the operator's deployment. Receipt voting requires the relay instructions in the compiled program.

```sh
npm run dev
```

On this Windows account, PowerShell is configured with `RemoteSigned`, so `npm run dev` works directly. On another machine, if PowerShell blocks `npm.ps1`, use Command Prompt or `npm.cmd`.

Run the development command in one terminal. To restart, press Ctrl+C in that terminal first. Startup checks both ports before launching the API and frontend, and shuts down both processes if either exits.

- Application: http://127.0.0.1:5173
- Admin login: http://127.0.0.1:5173/admin/login
- API health: http://127.0.0.1:4000/api/health

The active frontend is in `web/`; `server/web/` is an earlier frontend.

Student self-registration, email OTP verification, private token recovery,
admin registration controls and the opt-in receipt voting protocol are documented
in [the registration and migration guide](docs/STUDENT_REGISTRATION.md). Published
elections keep their existing protocol; enable the new flow only for an
unpublished election after validating/upgrading the Solana program.

For the audit fixes, blank school-email completion, read-only relay/program checks and the operator recovery sequence, see [the setup guide](docs/SETUP_AFTER_AUDIT.md). Published ballot records remain locked. Program upgrades and relay recovery are separate operator steps.

On **Admin > Tokens**, generate student tokens, apply the desired grade, section,
usage and student status filters, then select **Download PDF** to save the
matching token tickets. PDFs use A4 paper with ten tickets per page and include
each student's name, grade, section and voting code. The print preview also has
a **Download PDF** button for saving the tickets shown there.

## Deploying to DockHosting

Follow [the DockHosting guide](docs/DOCKHOSTING.md) to serve the website and API from one Docker deployment. A persistent volume at `/data` and private runtime secrets are required. Verify Free-plan storage availability before deploying; the production launcher refuses to use an unmounted container directory for election data.

## Deploying to alwaysdata

For hosting with persistent account storage and Node.js 24, see [the alwaysdata guide](docs/ALWAYSDATA.md). Use its dedicated startup command when deploying there.

## Moving to another laptop

Follow [the Windows transfer guide](docs/WINDOWS_TRANSFER.md). A GitHub clone provides source code and the IDL; `.env`, SQLite data, and wallet keys require a separate private transfer. Install dependencies on the destination operating system instead of copying `node_modules`.

## Validation

```sh
npm --prefix web test
npm --prefix web run build
npm --prefix server test
```

Server tests use isolated test data and mocked blockchain operations.

Run both the server suite and frontend build with `npm test`. To check the live
RPC connection, deployed program, saved election account, wallet balance, and
results without sending transactions, run `npm --prefix server run diagnose`.
Election account and result checks are skipped until an election has been published.

Published elections use the saved election address for blockchain reads and
transactions, including databases transferred from another machine. Students
can still be added manually to the directory after publication; their voting
tokens can be generated while preparing the next election. CSV updates, ballot
changes, and token generation stay locked for the published election.
