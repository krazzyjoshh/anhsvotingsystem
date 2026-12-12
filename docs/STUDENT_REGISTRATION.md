# Student registration and receipt voting

**Current wallet implementation:** [Solana audit and operator checklist](SOLANA_WALLET_AUDIT_2026-11-17.md).
The HTTP vote endpoint now requires a client wallet signature on the exact
treasury-transfer-plus-ballot transaction and actual backend RPC proof. The
server-relayed submission descriptions below document the earlier protocol;
they do not describe the current public HTTP submit route.

## Existing system and compatibility decision

The active frontend is `web/` (React, React Router, Vite). The API is Express 5 in
`server/src/`, using Node's SQLite driver, JWT bearer sessions and an Anchor JS
client (`@anchor-lang/core`). The active Anchor workspace is `chain/`; its program
is `chain/programs/voting-system/src/lib.rs`. The nested `chain/voting-system/`
is an earlier workspace and is not used by the API.

Originally, admin CSV import creates/updates students. A separate admin operation
generates eight-character codes stored in `voting_tokens.code`. Publishing creates
the election/positions and registers token HMACs in TokenRecord PDAs. Votes are
relayed by the authority wallet, in batches of at most six positions. Initializing
a VoteRecord PDA prevents a second vote per token/position. Position accounts
hold the actual tallies. SQLite stores participation and receipt signatures.

The user approved preserving published elections and adding a new protocol for
future elections. **There is no automatic conversion of a published election.**
The default for an existing database is `legacy`. Admin > Registration can enable
`receipt-v2` only while the election is unpublished and no publishing job is
pending. No registration operation broadcasts a transaction.

The existing CSV, manual additions, fallback generation, token PDF/print,
election setup, results, archives, receipts and ledger remain available. New
private tokens are omitted from token exports and PDFs. Existing eight-character
codes still work. Newly issued receipt-protocol codes have 128 random bits.

## Database migration and rollout

`server/src/registration-schema.js` runs as a synchronous, additive transaction
after the previous schema migrations. It is safe to run again.

| Table | Additions or purpose |
| --- | --- |
| students | school_email, registration_status, consent_at, consent_version, verified_at, registration_blocked |
| voting_tokens | token_hash, source (`legacy`, `self`, `admin`), state (`ACTIVE`, `VOTING`, `USED`, `REVOKED`), processing lease/owner, retry_count |
| registration_challenges | Student/email/election/purpose binding, HMAC of OTP, expiry, attempts, cooldown and consumed flag |
| registration_limits | Persistent HMAC-keyed IP/email rate windows; no raw IP addresses |
| registration_oauth_states | Short-lived, single-use Google nonces |
| admin_audit | Actor, fixed action name, optional student ID and timestamp; never a vote signature, nullifier, choice, OTP or token |
| private_vote_submissions | Election/nullifier, signature, lifetime, ballot digest and state; no student/token foreign keys or identity |

The migration preserves all old codes, IDs, student records, ballot data, receipt
signatures and election settings. Its one-time backfill marks existing token
holders VERIFIED and existing participants VOTED. It does not hash-and-delete
legacy codes, generate tokens, change program IDs, or modify Solana accounts.

For self-issued tokens, the old NOT NULL `code` column contains a random
`private:<uuid>` marker, **not the credential**. Only the keyed token hash is
stored. Admin-issued fallback codes retain plaintext for the explicitly requested
printing/export feature, alongside their hash. This is the deliberate exception
to private token storage. Revoked admin codes are excluded from exports.

New credentials have a unique hash and a partial unique active-token index.
Issuance runs in one transaction: it checks participation/processing, revokes old
credentials, invalidates old sessions/challenges and inserts the replacement.
Legacy rows are not deleted to force the new index onto historical data.

Safe rollout:

1. Stop writers and privately back up the SQLite database, WAL/SHM if present,
   environment and original authority key. Test restoration in a separate staging
   directory. Preserve TOKEN_PEPPER and, after enabling this feature,
   NULLIFIER_SECRET. Never run two writable copies of an election database.
2. Install with `npm --prefix server ci` and `npm --prefix web ci`; build the web
   app. Start a staging API using an explicit isolated DB_PATH. Review the schema
   and existing election/token counts there first.
3. Finish the current legacy election with its original protocol and account.
   Existing program layouts/instructions are preserved by the additive upgrade.
4. Run the local validator tests below, then upgrade the program using its actual
   upgrade authority. Deployment is a separate operator action and has not been
   performed by this implementation.
5. Close/archive the existing election through the current UI. On its new,
   unpublished election, use Admin > Registration > Enable new flow.
6. Import the voter roll, configure SMTP email delivery and the school-approved privacy
   notice, then open registration. Publishing no longer requires any tokens.
   Students can register before or after publication while registration is open.

Starting the next election closes registration and invalidates pending
challenges/sessions. Existing non-revoked credentials are retained for compatibility
and their used flags reset; their new nullifier differs because the election ID
changes. A processing vote must be reconciled before archiving. Revoke or
regenerate credentials explicitly if school policy calls for new codes each year.

## Configuration

Copy the additions in `server/.env.example` into private runtime configuration.
Never put secret keys in `VITE_*` variables or source control.

| Variable | Meaning |
| --- | --- |
| TOKEN_PEPPER | Existing HMAC key; new private token issuance requires at least 32 characters. Preserve the original value during migration. |
| OTP_SECRET | Independent random secret, at least 32 characters, for OTP hashes and rate-limit pseudonyms |
| NULLIFIER_SECRET | Independent random secret, at least 32 characters; preserve for the entire election and recovery period |
| SCHOOL_EMAIL_DOMAIN | Exact domain without `@`. Empty means unrestricted valid-email OTP registration. The domain can also be saved in Admin > Registration when not managed by the environment. |
| GOOGLE_CLIENT_ID | Optional compatibility setting for older API clients. The student registration UI uses email OTP and does not require a Google client ID. |
| SMTP_HOST / SMTP_PORT | SMTP delivery endpoint; default port 587 |
| SMTP_SECURE | `true` for implicit TLS (typically port 465); otherwise STARTTLS is required |
| SMTP_USER / SMTP_PASSWORD / SMTP_FROM | SMTP authentication and verified sender |
| APP_ORIGIN | Exact public browser origin, no trailing slash. Local example `http://127.0.0.1:5173,http://localhost:5173`. When unset in development, both local Vite origins are allowed; production never adds these defaults. An explicit value replaces the defaults. |
| TRUST_PROXY_HOPS | Set only for your actual trusted reverse proxy; leave unset for direct localhost. Never blindly trust X-Forwarded-For. |
| AUTHORITY_SECRET_KEY | Optional JSON array of 64 secret bytes, injected privately instead of WALLET_PATH |
| WALLET_PATH | Existing private authority keypair file; used when AUTHORITY_SECRET_KEY is absent |
| FEE_PAYER_SECRET_KEY | Separate JSON secret-key array for the relayer/fee payer; equal authority and relayer keys are rejected |
| SOLANA_COMMITMENT | `confirmed` (default) or `finalized` |
| SOLANA_CLUSTER | `devnet` by default; also `testnet`, `mainnet-beta`, `localnet` for Explorer links |
| RPC_URL / SOLANA_PROGRAM_ID | Network RPC endpoint and deployed program ID. Do not switch these underneath an existing election. |
| FEE_PAYER_LOW_SOL | SOL warning threshold; default 0.1 |
| PRIVACY_CONTACT | School DPO/contact text displayed in the privacy notice |
| DATA_RETENTION_NOTICE | School-approved retention and age-appropriate privacy wording |

Generate each new text secret independently, for example using
`node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"` in a
private operator terminal. Do not change an existing pepper as an installation
shortcut. Use HTTPS in deployment and configure the actual APP_ORIGIN.

The student flow uses email OTP exclusively. No Google button, Google script or
OAuth redirect is used. Obtain an SMTP sending account and set its host, port,
TLS mode, sender and authentication in the private server environment. Restart
the API after changing email configuration.

For a Gmail or Google Workspace sender, follow the [email setup guide](EMAIL_SETUP.md)
and run `npm --prefix server run smtp:check` before opening registration.

Admin > Registration shows email delivery readiness and the school domain form.
Save the complete domain after `@`, then open registration once SMTP is available.
The domain is saved in SQLite and applies immediately; an environment value
takes precedence and makes the field read-only. `edu.ph` alone matches only
`@edu.ph`, not `@school.edu.ph`. No sender account was supplied in this session,
so actual email delivery remains unconfigured.

The Open registration button requires SMTP delivery and the private security
keys. An old Google client configuration does not satisfy the OTP requirement.
Close registration before changing the domain; this invalidates outstanding
challenges. Legacy Google API endpoints are retained for compatibility but are
not used by the student UI. No private security key is returned by the setup API.

Nodemailer uses authenticated SMTP without debug logging and requires TLS.
There is no development endpoint that exposes OTPs and no console email fallback.
Configure a real school-approved SMTP sender or a local TLS-enabled SMTP test
server. Tests inject a mock transport and never deliver mail.

## Voter roll and pages

Use `web/public/voter-roll-template.csv`:

```csv
LRN,LastName,FirstName,MiddleName,SchoolEmail,GradeSection
123456789012,Cruz,Juan,Santos,juan@your-school-domain.edu.ph,7-Rizal
```

Importing creates NOT_REGISTERED students without tokens. MiddleName may be
empty where the student has no middle name. GradeSection can be `7-Rizal` or
`Grade 7 / Rizal`. Existing separate grade/section fields and mapping controls
remain supported. Receipt-mode imports validate 12-digit LRNs, duplicate LRNs,
required fields and allowed school emails. An invalid roll is rejected before
any row is saved. Preview is read-only; upload reruns validation server-side.
Updates preserve participation and credentials; registered identity changes
require revocation first. New roll imports do not infer a student's sex.

- `/register`: match names, LRN and email to the roll, record consent, then send
  the email verification code. Recovery uses the same pages with a replacement token.
- `/register/verify`: a separate OTP page. Wrong codes stay here; expired codes
  require resending. A pending challenge ID, masked email and expiry/cooldown
  metadata are kept in sessionStorage so this page survives reload. No names,
  LRN, full email, OTP or voting token are stored there.
- `/register/token`: a separate page shown after successful verification. The
  one-time token stays in component memory, never navigation/history state.
  Direct access or reload redirects to registration. Back/forward cannot reveal
  the token again after leaving this page.
- OTP: six digits, ten-minute expiry, five guesses per challenge, 60-second
  resend cooldown; five email sends per hour and IP limits. A resend replaces
  the prior code. Codes are HMAC-hashed with their random challenge ID.
- The private token appears in component memory once with a copy button; it is
  absent from URL, localStorage, sessionStorage and subsequent API reads.
  Reloading discards the display. Recovery re-verifies and replaces the token
  only before voting and while no transaction is unresolved.
- `/privacy`: notice and consent version. Configure school-approved contact and
  retention wording. Software alone cannot certify organizational compliance;
  the school must approve the lawful basis and arrangements for minors under
  [RA 10173](https://privacy.gov.ph/Data-Privacy-Act/) and applicable NPC guidance.
- `/admin/registration`: counts, status/search filters, open/close, approval,
  rejection, revocation, regeneration, reports, admin token export and audit.
- `/admin/tokens`: existing per-student/grade/section fallback generation and
  PDFs. Receipt voting permits fallback generation after publication.
- `/admin/ledger`: vote signatures and cluster-correct Explorer links. Both the
  Registration and Blockchain pages show the separate fee-payer balance.

All API responses are no-store. Mutation endpoints require JSON; new
registration/admin-registration endpoints also require `X-ANHS-Request: 1`.
Cross-site Fetch Metadata/origins are rejected. No permissive CORS or ambient
authentication cookies are used; admin/voter sessions use bearer headers.

## API examples

All paths below start with `/api`. Admin endpoints require
`Authorization: Bearer <admin-jwt>`. POST requests use
`Content-Type: application/json` and `X-ANHS-Request: 1`.

```http
POST /api/registration/start
{"lrn":"123456789012","first_name":"Juan","middle_name":"Santos","last_name":"Cruz","email":"juan@school.example","consent":true,"purpose":"register"}

200 {"challengeId":"<uuid>","expiresIn":600,"resendAfter":60}

POST /api/registration/verify
{"challengeId":"<uuid>","otp":"123456"}

200 {"token":"<32 hexadecimal characters, returned only now>","shownOnce":true}

POST /api/registration/resend
{"challengeId":"<uuid>"}

200 {"challengeId":"<uuid>","expiresIn":600,"resendAfter":60}
```

Recovery uses the same start/verify pair with `"purpose":"recover"` and all
matching fields plus consent. Ineligible/mismatched/duplicate/voted registrations
use one generic rejection message. Invalid, expired, exhausted and consumed OTPs
return the same verification error; limits use HTTP 429.

| Method/path | Request / response |
| --- | --- |
| GET /registration/config | Public open/domain/client ID/delivery availability/notice metadata; no secrets |
| POST /registration/google/nonce | Legacy compatibility endpoint; not used by the OTP student flow |
| POST /registration/google | Legacy compatibility endpoint; not used by the OTP student flow |
| GET /admin/registration?status=VERIFIED&search=Cruz | `{students,counts,open,protocol,domain,published,audit}`; first 500 matching rows |
| POST /admin/registration/protocol | `{"protocol":"receipt-v2"}` -> `{"protocol":"receipt-v2"}`; unpublished only |
| POST /admin/registration/settings | `{"open":true}` -> `{"open":true}` |
| POST /admin/registration/verification | `{"domain":"school.edu.ph"}` -> `{verification,readiness}`; admin only, change while closed; Google client ID is not required |
| POST /admin/registration/students/1/approve | `{}` -> `{ok:true,token:"<admin fallback code>"}` |
| POST /admin/registration/students/1/reject | `{}` -> `{ok:true}`; blocks self-registration, revokes active credential |
| POST /admin/registration/students/1/revoke | `{}` -> `{ok:true}`; invalidates credential/session/challenge |
| POST /admin/registration/students/1/regenerate | `{}` -> `{ok:true,token:"<new admin fallback code>"}` |
| GET /admin/registration/export?kind=report | Full registration CSV, including consent timestamp |
| GET /admin/registration/export?kind=tokens | Active unused admin/legacy codes only; no self-issued codes |
| GET /admin/registration/relayer | `{address,sol,lowBalance,threshold,cluster}` or safe 503 error |
| POST /admin/students/preview | Existing `{csv,options}` -> columns/mapping/rows/errors; modern rules selected server-side |
| POST /admin/students/upload | Same payload -> `{count,inserted,updated,skipped,details}`; no token issuance |
| POST /admin/tokens/generate | Existing `{mode:"name",student_id:1}` or `{mode:"grade",grade:"Grade 7",section:"A"}` -> `{created,skipped}` |
| POST /vote/login | `{"token":"<code>"}` -> `{"token":"<voter-session-jwt>"}` |
| POST /vote/submit | Voter bearer header, `{"selections":{"1":11,"2":null}}` -> `{receiptCode,electionId,signatures,explorers,kind}` |
| GET /vote/receipt | Original voter session -> same receipt, for response recovery |

## Receipt program and relayer

Election and Position account layouts and existing instructions are unchanged.
There are two additive instructions:

1. `configure_relay(relayer_pubkey)`: the authority signs while the election is
   pending, with zero registered legacy tokens. Creates a RelayConfig PDA at
   `[b"relay", election_pubkey]`. Authority and relayer must differ.
2. `cast_ballot(nullifier, choices)`: configured relayer signs/pays; no student
   wallet and no authority signature. Creates VoteReceipt with **init** at
   `[b"receipt", election_pubkey, nullifier]`. Receives all canonical Position
   accounts, validates addresses, owner, election, index, writable flags and
   choices, then updates the existing counters atomically. `255` is abstention.
   The API supports up to 20 positions per receipt ballot. All-abstain ballots
   also create a receipt. A failure rolls back every tally and receipt creation.

The server computes `HMAC-SHA256(NULLIFIER_SECRET, canonical_token ||
decimal_election_id)`. Canonical tokens are uppercase; the result is 32 bytes.
Only the nullifier, choices and non-identifying account data go on-chain.
`receipt-idl.js` extends either the old or rebuilt IDL, without removing the
included legacy IDL needed to keep the existing app running before upgrade.

Private votes use an atomic SQLite ACTIVE -> VOTING claim with a processing
lease. Before broadcasting, the signed transaction's signature and expiry are
saved without an identity foreign key. Confirmation obeys SOLANA_COMMITMENT.
Success changes the credential to USED and the student's has_voted/status flags,
then saves a pseudonymous receipt/signature. It does not add a vote timestamp,
signature, nullifier or choice to the student row. Active sessions necessarily
identify their holder, and the operator sees submissions in memory; this is
privacy separation in storage, not a claim of cryptographic ballot anonymity.

An ordinary pre-submission failure releases the credential to ACTIVE. An
uncertain broadcast remains VOTING so recovery/revocation cannot create a second
credential while the first transaction may land. Retrying the original session
reconciles its saved signature. Confirmed success is returned without resending.
An unknown unexpired signature waits; an expired/failed signature is retried only
after checking for an existing on-chain receipt. Changed pending ballots are
rejected. New transaction attempts are limited to five; confirmed recovery is
still allowed after that limit. Do not clear a VOTING row manually to bypass
uncertainty. Retain the original selections/session and reconcile against RPC
history; a missing signature with an existing receipt needs operator review.

## Local validator and devnet setup

Node-only checks (no real mail or blockchain transactions):

```sh
npm --prefix server test
npm --prefix web test
npm --prefix web run build
```

With Rust, Solana CLI, Anchor matching the workspace, Node and Yarn installed on
Linux/WSL, from the active workspace:

```sh
cd chain
yarn install --frozen-lockfile
anchor build
anchor test
```

`tests/voting-system.ts` keeps the legacy program tests.
`tests/receipt-voting.ts` checks no token registration, separate signer, closed
election rejection, malformed/reordered accounts, rollback, tally correctness,
all-abstain and receipt-PDA double-vote prevention. Anchor/Solana/Rust/WSL were
not installed in the implementation environment, so validator tests have been
provided but **not executed**. Run them before deploying the upgraded binary.

For a devnet deployment, privately create a separate relayer keypair outside the
repository; continue using the original authority keypair for existing elections.
Example operator commands (do not paste private-key contents into chat):

```sh
solana config set --url devnet
solana-keygen new --outfile ~/.config/solana/anhs-relayer.json --no-bip39-passphrase --silent
solana airdrop 2 <authority-public-key> --url devnet
solana airdrop 2 <relayer-public-key> --url devnet
solana balance <relayer-public-key> --url devnet
# In chain/, use the existing program keypair/upgrade authority:
anchor deploy --provider.cluster devnet
```

Airdrops are subject to faucet availability. An upgrade to the existing program
ID requires its upgrade authority; keep that key private. Do not run key-sync or
generate a replacement program key to work around a missing authority. If a new
program ID is unavoidable, existing election accounts stay owned by the old
program: finish/archive them with the original configuration first, then use a
separate database/configuration for the new deployment. Set SOLANA_PROGRAM_ID
only to the actual deployed address and verify that the built IDL agrees.

After deployment, configure the separate FEE_PAYER_SECRET_KEY privately, fund the
authority for setup rent and the relayer for fees/receipt rent, publish a fresh
receipt election, verify its RelayConfig and run a small test election before
opening a school election. No automated deployment or real vote was performed.

Each new vote creates one 9-byte receipt account and sends one transaction.
For N students, budget approximately
`N * (getMinimumBalanceForRentExemption(9) + transaction_fee)` lamports, plus the
one-time election/position/config rent and setup fees. The UI retains the existing
approximate rent calculator; query the RPC's actual rent/fee methods when funding.
One-signature base fees are currently documented as 5,000 lamports; priority fees
and network behavior can vary. Registration/issuance have no Solana costs.
See [Solana fees](https://solana.com/docs/core/fees) and
[confirmation/expiration](https://solana.com/developers/cookbook/transactions/confirmation).

## Verification checklist

Automated server coverage includes wrong LRN/name/email/domain/consent, expired
OTP, five attempts, resend cooldown, email limits, consumed-code replay,
duplicate registration, hashed-only self tokens, recovery/session revocation,
voted/processing recovery rejection, Google domain/email/nonce validation,
manual/bulk fallback, CSV errors, CSRF, email failure, legacy-safe migration,
zero-token publication/opening, concurrent HTTP and DB claims, idempotent
receipts, expired/unexpired/uncertain transaction retries, retry limit, finalized
confirmation, and out-of-SOL behavior. An offline Anchor test checks the actual
serialized instruction and proves only the fee payer signs a vote transaction.

`web/tests/registration-browser.cjs` is an opt-in Playwright browser test. Serve
the built web app on port 5187 and set PLAYWRIGHT_MODULE to an installed
Playwright package if needed. It mocks every API, exercises a mobile registration,
OTP, one-time token display and reload, and checks browser storage/overflow. It
checks the three distinct URLs, wrong/expired OTP handling, resend, OTP-page
reload, direct-page guards, back/forward token privacy, and absence of Google
buttons/requests even with an old Google client configured. It also exercises
admin registration toggles, approval, status filtering and SMTP setup readiness.

Before rollout, also exercise real school SMTP delivery,
the approved domain, TLS/reverse-proxy origin/IP configuration, an insufficiently
funded relayer, validator double-vote rejection and a small devnet election. These
external integration checks require the actual school configuration and an
installed Solana toolchain; mocks do not substitute for them.
