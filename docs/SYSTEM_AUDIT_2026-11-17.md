# System audit — 17 November 2026

**Current production follow-up:** [RUN_AND_CONFIGURATION.md](RUN_AND_CONFIGURATION.md)
contains the active setup. The user chose a separate new program and will perform
live deployment. The actual program now compiles; 20 local contract tests and the
production server's complete flow against real local SMTP/SQLite/Solana services
have passed. The original program/election and database remain preserved. The
audit findings below describe the original environment. The remaining school
email requirement is a reachable approved domain and verified voter-roll emails;
the supplied `anhs.edu.ph` returned NXDOMAIN.

**Earlier implementation follow-up (historical):** the fixes and original recovery
steps are documented in [SETUP_AFTER_AUDIT.md](SETUP_AFTER_AUDIT.md). The original
deployed program lacks the receipt relay instruction. The user subsequently
confirmed the original upgrade authority on another PC, then chose a separate
new program and installation. The new compiled program supports the complete
receipt flow; the operator still needs to deploy it to the chosen public cluster.
The audit findings below preserve the original environment and are not the
current installation's open-issue list. See [QA_REPORT.md](QA_REPORT.md) for
current verification and [RUN_AND_CONFIGURATION.md](RUN_AND_CONFIGURATION.md)
for the remaining operator requirements.

The application starts successfully, but several voting, registration, security and completeness issues remain. Passing the existing automated suites does not cover the failures reproduced below.

## Running application

- Frontend: http://127.0.0.1:5173/
- Admin login: http://127.0.0.1:5173/admin/login
- API health: http://127.0.0.1:4000/api/health
- Runtime: Node.js 24.11.0, React/Vite, Express, SQLite, Solana Devnet.
- Both development processes were left running at the end of this audit.

Existing uncommitted source changes were preserved. Application source was not edited during this audit. Mutation probes used temporary SQLite databases and test credentials. No real election was opened, closed, republished or reset; no blockchain transactions or emails were sent. Live database inspection used read-only SQLite connections. Starting the real application invokes its normal database initialization.

## Validation results

| Check | Result |
| --- | --- |
| Backend unit/integration tests | 121/121 passed, including alwaysdata startup tests |
| Frontend unit tests | 5/5 passed |
| Frontend production build | Passed |
| Real UI/API/SQLite browser suite | 15/15 passed; SMTP and blockchain adapters substituted |
| Additional browser suites | Admin, CSV, registration, candidates, token/PDF and voter sessions passed |
| Publishing browser suite | Failed: missing mock for `/api/admin/blockchain/job` |
| Production smoke check | Passed: routes, assets, auth, persistence after restart, secret-file protection and invalid configuration |
| Live public browser checks | Home, admin login, registration, verification, voting login and privacy pages loaded at 390px; no runtime errors or horizontal overflow |
| Live database | `quick_check`: `ok`; zero foreign-key violations |
| Existing blockchain diagnostics | RPC, program, election account, authority match, balance and results reads passed |
| Additional receipt-protocol reads | Fee payer configured and funded; required relay account absent |
| SMTP connection/authentication | Passed with network access; no email sent |

Initial SMTP checks failed DNS resolution inside the restricted execution environment. An authorized check with network access passed. These initial failures are **not evidence of broken SMTP configuration**. Actual inbox delivery, spam placement and recovery email delivery remain untested.

## Findings, ordered by priority

### 1. Critical readiness issue: the saved receipt-v2 election has no relay account

The live database selects `receipt-v2` and has a published election address. The saved election exists on Devnet and remains in the pending on-chain state. A read of the relay PDA derived from that exact saved address returned no account; Anchor's `relayConfig.fetchNullable` also returned `null`.

The configured fee payer is distinct from the authority and held approximately 0.49996 SOL during the check. A missing fee-payer setting or balance is therefore not the observed issue.

Impact: the source contract requires an initialized `RelayConfig` for `cast_ballot`. The configured election is not ready for receipt voting. This is a confirmed account/configuration gap; an actual failing vote transaction was not sent. The deployed program's full receipt instruction compatibility has not been established.

The general `diagnose` script checks legacy/shared election accounts but does not inspect the relay. The modern branch of the open-voting route also skips this readiness check. A successful general diagnostic can therefore leave this blocker undetected.

References: `server/scripts/diagnose.js`; `server/src/receipt-chain.js:11`; `server/src/routes/blockchain.js:395`; `chain/programs/voting-system/src/lib.rs:263`.

Recommended correction: add a read-only receipt readiness check to diagnostics and before opening voting. Check relay existence, ownership, election and relayer identity. Reconcile the pending election through a controlled setup/recovery operation after validating the deployed program. Do not bypass the lock by replacing the election ID or editing publication flags.

### 2. High: receipt-v2 receipts cannot be verified publicly

Reproduced through real voter login and vote submission routes in the isolated app, using mocked blockchain reads/broadcast and a test-only SMTP transport:

1. Issue a private token and log in.
2. Submit a valid ballot: HTTP 200.
3. Confirm the returned receipt exists in SQLite: true.
4. Look up that exact code through `/api/public/receipt/:code`: HTTP 200 with `valid: false`.

Cause: receipt-v2 generates an **18-character** hexadecimal receipt. The public API accepts exactly **12 characters**. The Verify page also truncates input to 12 characters and disables submission for other lengths.

References: `server/src/receipt-voting.js:70`; `server/src/routes/public.js:50`; `web/src/pages/Verify.jsx:19`.

Recommended correction: share receipt-format validation across generation, public lookup and UI. Preserve lookup support for existing 12-character receipts and already issued 18-character receipts. Add a regression covering submission through public verification.

### 3. High: the current voter roll is incomplete for self-registration

Read-only inspection of the actual database found:

- 307 students, all active.
- **306 students without a school email**.
- One LRN that does not meet the modern 12-digit format.
- Zero duplicate nonempty normalized-email groups.

Self-registration requires the submitted email to match the student's stored school email. Those 306 students cannot complete the email registration flow with the current records. Registration is currently advertised as open.

The published election also locks CSV updates, and there is no direct student identity edit form. Assisted admin token issuance is an available fallback, but it does not complete the missing email data.

References: `server/src/routes/registration.js:18`; `server/src/routes/admin.js:197`; `web/src/pages/Students.jsx`.

Recommended correction: reconcile the official roll and its correction workflow before relying on self-registration. Preserve existing credentials, receipts and candidate/student links. Define how verified identities can be corrected after publication.

### 4. High: password reset does not invalidate existing admin sessions

Reproduction in a temporary database using the actual reset helper:

1. Log in and retain the JWT.
2. Run `resetAdmin` with a new password.
3. Old password login returns 401; new password login returns 200.
4. The pre-reset JWT still accesses `/api/admin/me`: **200**.

Cause: reset updates the password hash, while authentication checks account existence and per-token logout markers. There is no password-change session version or invalidation timestamp.

Impact: a copied administrator session survives an operator password reset, potentially for the remaining eight-hour token lifetime.

References: `server/scripts/reset-admin.js:28`; `server/src/auth.js:6`; `server/src/index.js:72`.

Recommended correction: persist an administrator session version or invalidation marker and reject sessions created before the reset. Cover the real reset helper and copied-token replay in a regression test.

### 5. High: administrator login has no failed-attempt throttling

Thirty consecutive wrong-password attempts against the isolated administrator account all returned 401. None returned 429; a valid login immediately afterward returned 200. Source inspection confirms no throttling in this route.

The voter token login has a separate limiter; it does not protect administrator login. Password comparison also runs synchronously on the request thread.

Reference: `server/src/index.js:63`.

Recommended correction: add bounded IP/account throttling with an explicit proxy configuration, retry behavior and protection against locking out all school users behind one shared address.

### 6. High: candidate creation accepts ballots the smart contract will reject

In the isolated application, a position already containing one candidate accepted ten additional candidates, each with HTTP 201. The position then contained **11 candidates**. The smart contract permits at most **10**.

The API and publication preflight do not enforce that candidate count. Candidate update and deletion endpoints are deliberately disabled, so the operator also lacks a normal UI route for correcting the excess candidate.

Impact: an otherwise valid pending ballot can become unpublishable; discovering the problem after publication begins also complicates recovery.

References: `server/src/routes/admin.js:300`; `server/src/routes/blockchain.js:245`; `chain/programs/voting-system/src/lib.rs:7`; `server/src/index.js:86`.

Recommended correction: enforce contract limits before saving and again before starting publication. Validate UTF-8 byte limits as well as displayed character counts. Provide a defined correction workflow for an unpublished ballot.

### 7. Medium: list limits silently omit records and token tickets

Using a fixture with 1,001 students and unused tokens:

| Request | Observed |
| --- | --- |
| Students directory | 500 students |
| Students with `page=2&limit=500` | The same 500 student IDs |
| Registration directory | 500 students |
| Tokens API used by print/PDF | 1,000 tokens, while `unused` reports 1,001 |

There is no server/UI pagination. The individual-student token picker also loads the capped Students API. Token PDF and print exports inherit the 1,000-row limit, so a broad export can omit tickets. This is a capacity defect, not evidence that the current 307-student database has already lost records. Smaller grade/section filters can work around the export limit.

References: `server/src/routes/admin.js:125`; `server/src/routes/admin.js:380`; `server/src/routes/registration-admin.js:21`; `web/src/pages/Tokens.jsx:24`; `web/src/pages/Tokens.jsx:52`.

Recommended correction: paginate directories and use a complete, authenticated export path for print/PDF. Report total and returned counts explicitly.

### 8. Medium: missing request bodies cause avoidable HTTP 500 errors

Authenticated POST requests with **no body and no Content-Type** returned 500 from both:

- `/api/admin/positions`
- `/api/admin/tokens/generate`

Both dereference `req.body` directly. Empty requests explicitly marked as JSON returned ordinary 400 validation responses; that is a distinct case and passed.

References: `server/src/routes/admin.js:277`; `server/src/routes/admin.js:399`.

Recommended correction: validate the body shape or default it before accessing fields, then return a useful 400 error.

### 9. Medium QA gap: the publishing browser regression test is broken

`web/tests/publishing-browser.cjs` stops with:

```text
Unexpected API request: /api/admin/blockchain/job
```

The frontend now polls that endpoint while publishing, but the browser test only mocks the earlier full blockchain read. The chain unit tests pass; this browser failure does not establish a failure of live publishing itself. It means the recovery browser test cannot currently validate the UI scenario.

References: `web/src/pages/Blockchain.jsx:35`; `web/tests/publishing-browser.cjs:38`.

Recommended correction: model job polling and completion in the mock, then rerun both recovery scenarios. Add end-to-end coverage for modern receipt verification and relay readiness.

## Other missing features or decisions

- **Direct record editing:** no dedicated student edit form. CSV is the available identity update mechanism before publication. Student deletion is deliberately disabled, so adding deletion needs a history/retention policy rather than simply enabling a route.
- **Automatic election scheduling:** the start/end fields are announcement metadata. An isolated election with an end date in 2000 still admitted voter login when on-chain status was open. Opening and closing voting are manual. If automatic scheduling is expected, it needs explicit timezone rules and enforcement at login/submission.
- **Eligibility after publication:** the active-status PATCH only blocks while publishing. A published fixture allowed deactivation and changed the active-voter denominator. This differs from the older QA report's blanket statement about publication locks; decide whether continued admin eligibility changes are intended and document the policy.
- **Privacy configuration:** the live registration config has blank `privacyContact` and `retentionNotice`; the UI shows generic fallback text. Supply the school's actual contact and approved retention statement before operational use.
- **External/scale coverage:** no real student OTP was sent, no real ballot was broadcast, and no classroom-scale concurrency or cross-browser campaign was run. Rust/Anchor/Solana CLI executables were not available on PATH, so contract/local-validator tests were not run.

## Reproduction artifacts and commands

Artifacts are intentionally under the ignored `.browser-tools/` directory. They contain aggregate/test evidence rather than copied production credentials or student records:

- `system-audit-2026-11-17.cjs` and `.json`: isolated receipt, auth, pagination, scheduling and eligibility reproductions.
- `system-audit-empty-body.json`: no-body/no-Content-Type endpoint results.
- `system-audit-candidate-capacity.json`: eleven accepted candidates against the ten-candidate contract limit.
- `system-audit-live-browser.json`: six live public-page/mobile checks.
- `system-audit-chain-readonly.cjs` and `.json`: receipt fee-payer/program/relay reads.
- `qa-browser/results.json`: the 15 passing real-application browser scenarios.

```powershell
npm.cmd --prefix server test
npm.cmd --prefix web test
npm.cmd --prefix web run build
$env:PLAYWRIGHT_MODULE = (Resolve-Path '.browser-tools/node_modules/playwright').Path
node web/tests/qa-e2e.cjs
node .browser-tools/system-audit-2026-11-17.cjs
node .browser-tools/production-smoke.cjs
node .browser-tools/qa-existing-browser.cjs publishing-browser.cjs
npm.cmd --prefix server run diagnose
npm.cmd --prefix server run smtp:check
node .browser-tools/system-audit-chain-readonly.cjs
```

SMTP and live blockchain checks need network access. The isolated audit script reports current observed behavior; its output intentionally includes defects. The production/source code has not been repaired as part of this diagnostic request.
