# Admin, Students and Registration QA report

Date: 14 November 2026 (Asia/Manila)

## alwaysdata dependency-install correction - 17 November 2026

The original reviewed ZIP failed `npm ci --omit=dev` under current npm on
alwaysdata. This was reproduced with Linux Node 24.22.3 / npm 11.19.1: the server
lock omitted `bufferutil@4.2.0`, `utf-8-validate@6.0.6` and
`node-gyp-build@4.8.4`, optional dependencies of `rpc-websockets`. The repaired
lock preserves all previously resolved package versions and includes those
three packages. Use the r2 release or the lockfix patch described in
[the deployment guide](ALWAYSDATA_STEP_BY_STEP.md).

The corrected production install passed on Linux Node 24.22.3 / npm 11.19.1
and Windows Node 24.11.0 / npm 11.21.2, with zero reported vulnerabilities.
All 144 backend tests passed from a clean native Linux directory. The integration
fixture now supplies its own OTP rate-limit secret; the startup fixture pins its
own canonical loopback RPC configuration rather than inheriting operator settings.
A startup timeout while running under WSL's Windows mount did not reproduce on
the native Linux filesystem. Freshly installed dependencies also completed an
actual read-only devnet RPC/genesis check. No deployment or transaction occurred.

## Wallet payment audit update - 17 November 2026

See [Solana truth audit](SOLANA_WALLET_AUDIT_2026-11-17.md) for source locations,
the complete simulation/fixture inventory, real transaction proof and operator
checklist. The earlier sections describe their dated implementations.

- Current backend suite: 144 passed. Frontend suite: 9 passed. Browser QA: 15
  scenarios plus 4 audit regressions passed. Production build passed.
- The real Wallet Adapter browser UI also passed its disconnected-wallet guard,
  amount/network display, no fabricated balance, selector and mobile checks.
- Actual production startup rejected both an unreachable RPC and a deliberately
  wrong genesis before listening or initializing the selected database.
- Actual local-service wallet flow passed: client signatures, atomic SOL
  transfer/custom ballot, exact `getTransaction` metadata and balances, tampered
  payload and reused-signature rejection, no count before proof, recovery,
  all-abstain transaction, durable restart reconciliation, insufficient funds,
  and transfer rollback on an actual failed on-chain ballot.
- An independent read-only verifier re-fetched the actual local transaction and
  confirmed sender/treasury/1,000-lamport amount/10,000-lamport fee/balance delta.
- The active app now connects to public devnet with its verified canonical
  genesis. Its treasury and price are the operator-approved values. The newly
  compiled program is not deployed there; public wallet voting remains blocked
  until the operator deploys and funds the matching service accounts.
- No public deployment or paid public-network transaction was performed. Manual
  approval with an installed Phantom/Solflare extension and an alwaysdata-origin
  outbound RPC check remain operator verification steps.

## Production implementation update — 17 November 2026

The sections below retain the earlier QA snapshot. Current run instructions and
required environment variables are in [Run and configuration](RUN_AND_CONFIGURATION.md).

- 141 backend tests passed, including persisted session revocation, throttling,
  pagination/export, email completion, explicit configuration files, restart
  persistence, domain requirements and invalid registration bodies.
- Five frontend unit tests, 15 full browser scenarios and four audit regression
  browser scenarios passed. Additional browser checks passed for interrupted
  publishing recovery, OTP screens, registration controls, and token PDF/filter/
  print flows. Browser adapters stay confined to tests; the full service check
  below uses real SMTP delivery and actual blockchain transactions.
- The installed production application passed real login, live local RPC balance,
  network-link and page checks with zero seeded students, candidates, tokens or
  votes. Original database counts/settings and configuration hash still match the
  preserved baseline. A separate persistent local chain serves this installation.
- The actual Rust voting program compiled and its compiler-generated IDL is
  included. Twenty contract tests passed on the local Solana validator, covering
  legacy voting and receipt voting, pending ballot sealing, authorization,
  atomic tallies, replay rejection, abstentions and closure.
- The full production server flow passed against real SQLite, actual
  authenticated STARTTLS SMTP delivery to a local mailbox, and actual local-chain
  transactions. It covered OTP verification, publishing, relay readiness, casting,
  receipt lookup, confirmation, retry, recovery, old-session revocation,
  all-abstain receipts, ledger consistency and closing registration.
- `npm audit` reported zero vulnerabilities for the root, backend and frontend
  dependency sets after updates. The backend no longer depends on the parent
  project or unused frontend packages. Narrow transitive dependency overrides are
  verified by the real RPC and contract flows.
- Receipt voting requires the actual compiler-generated IDL. Missing receipt
  instructions or account definitions fail explicitly; no generated fallback
  account schema is substituted.
- A clean source extraction installed with `npm ci` for all three package sets
  and built successfully. Real production HTTP startup, assets, private-path
  protection, administrator login, restart persistence and invalid configuration
  rejection passed against the extracted copy. The check found and fixed SPA
  entry-file serving when the installation resides inside a hidden directory.
- Existing public-cluster election records and the original database/configuration
  remain separate. No public-cluster deployment or election transaction was sent.
- Real sender connection/TLS/authentication passed. The provided school domain
  `anhs.edu.ph` returned NXDOMAIN; a working approved domain, verified official
  roll, external inbox delivery check and school privacy details remain operator
  requirements. Live deployment remains the user's responsibility.

## Environment and safety

- Application: ANHS school election system; React/Vite frontend, Express 5 API, Node 24 SQLite driver, Solana integration.
- Branch: `qa/admin-students-registration`.
- All writes and destructive test fixtures used newly created temporary SQLite databases. The existing election database, `.env`, administrator account, wallets and blockchain accounts were not changed.
- The production frontend was built and served by the real Express application on a temporary localhost port. The new browser suite calls real API routes and checks SQLite persistence. Only the external SMTP transport and blockchain client are substituted.
- Test administrator credentials and JWT secrets are generated in memory. Email stays in the test mailbox; no messages or blockchain transactions are sent.
- No database schema changes, dependency upgrades or unrelated source refactors were made.
- Existing uncommitted work was present at the start. It was preserved. Changes are left uncommitted on the QA branch to avoid including that work in QA commits.

Student authentication uses an emailed OTP followed by a private voting token. Student password rules and password confirmation are not applicable to this implementation. Self-registration matches a student already in the official voter roll; it does not create an unrestricted new student record.

## Test checklist

- [x] Inspect startup, routes, schema, authentication, student import and registration state transitions.
- [x] Run the existing server and frontend unit suites and production build.
- [x] Test administrator login, incorrect credentials, expired credentials, logout and unauthorized access.
- [x] Test student creation, required/type/format/length validation, duplicate LRN/email, search and filters.
- [x] Test CSV preview, insert/update, atomic rejection, preservation of related records and publication locks.
- [x] Test registration, consent, wrong/expired OTP, resend limits, duplicate registration, recovery and token login.
- [x] Check HTML rendering, SQL injection probes, protected APIs, links, assets, browser errors and database integrity.
- [x] Add regression tests, reproduce failures before fixes, and rerun affected checks after fixes.
- [ ] Verify real SMTP delivery and real Solana integration in an approved staging environment.
- [ ] Direct student edit/delete controls and pagination: absent in the current product; see limitations below.

## Test summary

Final automated checks: **121/121 server tests**, **5/5 frontend unit tests**, **15/15 real-application browser scenarios**, and a successful production build. The existing admin browser suite (six check groups), CSV browser suite (five groups), and registration browser suite (four groups) also passed. Server baseline before QA additions: 111 tests.

| Feature | Test case | Result |
| --- | --- | --- |
| Admin authentication | Valid login, incorrect password, unknown account, SQL injection in login | Pass |
| Admin sessions | Eight-hour expiry, expired/invalid JWT rejection | Pass |
| Admin logout | UI logout, copied JWT replay rejection, persisted revocation, fresh login | Pass |
| Admin account protection | Session rejected after its administrator account is removed in a test database | Pass |
| Role protection | Anonymous/voter access rejected for student reads, creates, uploads, status changes and registration administration | Pass |
| Students | Add and view; values checked in SQLite | Pass |
| Students validation | Missing fields, non-text values, malformed LRN/email, invalid grade/sex and excessive length | Pass |
| Students uniqueness | Duplicate LRN and normalized email; conflicting import rolls back earlier rows | Pass |
| Students search | Full name, surname-first name, middle name, LRN, no matches and injection probes | Pass |
| Students filtering/sorting | Grade, section, voting status, active status and numeric grade order | Pass |
| Students updates | CSV preview is read-only; import inserts and updates records | Pass |
| Related records | CSV edits preserve existing sex, participation, token identity and candidate relationship; foreign keys remain valid | Pass |
| Eligibility | Deactivation/reactivation; inactive students cannot vote; publishing locks eligibility updates | Pass |
| CSV validation | Duplicate identifiers/email, invalid rows, row diagnostics and server-side revalidation | Pass |
| Publication safeguards | Published election rejects CSV changes; disabled student DELETE routes return 404 without deleting records | Pass |
| Registration | Required fields, matching identity/email/domain and explicit consent | Pass |
| OTP verification | Wrong/expired code, five guesses, resend cooldown, replacement code and send limits | Pass |
| Registration state | Pending then verified status, consent timestamps and admin visibility | Pass |
| Private tokens | One-time display, no plaintext database credential, no token in browser storage/history or registration export | Pass |
| Student access | Newly issued token login, voter logout and rejected admin access | Pass |
| Recovery/approval | Replacement invalidates old credential/session; approve, reject and revoke controls | Pass |
| Notifications | Real mailer through test SMTP transport; delivery failure issues no credential | Pass |
| Export | Registration CSV includes student/status data and excludes private credential | Pass |
| General/security | Stored HTML renders as text, bound SQL queries, origin/CSRF checks, public links, assets and expected 404s | Pass |
| Browser/database health | No runtime errors or unexpected 5xx in final browser run; integrity and foreign-key checks pass | Pass |
| Direct edit/delete | Dedicated edit form and deletion workflow | Fail: unavailable |
| Pagination | Browse beyond the first 500 matching students using page controls | Fail: unavailable |
| Live email | Deliver OTP to an actual approved school mailbox | Fail: configuration incomplete; not exercised |

The publication safeguard test verifies the existing deletion prohibition. It does not imply that a delete feature was implemented.

## Bugs found and fixed

### 1. Admin logout left a copied JWT usable

Reproduction: log in, retain the test JWT, log out in the browser, then request `/api/admin/me` with that JWT. Previously the browser only removed local storage; the API continued accepting the credential until expiry.

Cause: administrator sessions were entirely stateless, with no logout endpoint or revocation lookup. Logins in the same second could also produce identical JWTs.

Fix: add authenticated `/api/admin/logout`; persist a SHA-256 token fingerprint and expiry in the existing `settings` key/value table; reject revoked credentials on protected requests; issue unique JWT IDs. The UI waits for successful revocation before clearing its credential and reports a connection failure rather than silently claiming logout succeeded. Expired revocation markers are cleaned up during logout.

Files: `server/src/admin-sessions.js`, `server/src/auth.js`, `server/src/index.js`, `web/src/components/AdminShell.jsx`.

Retest: copied token returns 401, a separate SQLite reader sees the revocation without plaintext JWT storage, restarting the test HTTP server does not restore access, and a fresh login works. The browser logout/replay check passes.

### 2. Sessions for nonexistent administrator accounts were accepted

Reproduction: issue a test administrator token, remove that account from the temporary database, then call the protected Students API. Previously it returned 200.

Cause: middleware checked JWT signature/role without checking the account still existed.

Fix: verify the administrator ID and account on every protected request.

File: `server/src/auth.js`.

Retest: removed-account session receives 401; valid administrator and voter-role protection tests pass.

### 3. Student validation differed across manual entry and CSV

Reproduction: submit a modern student with a nonnumeric/short LRN, Grade 99, unknown sex, oversized name/section, or an object as a name. Several were saved. Legacy CSV could also import malformed school emails. The prior email regex accepted invalid dot placement.

Cause: manual creation only checked nonempty strings and coerced arbitrary values to text. The CSV parser maintained a separate, narrower validation path.

Fix: share field validation and grade normalization between entry paths. Enforce text types, required fields, bounded lengths, Grades 7–12, valid sex and structurally valid school emails. New-protocol LRNs require 12 digits; existing legacy identifiers remain supported. Match manual form length/format constraints to these server rules.

Files: `server/src/student-validation.js`, `server/src/student-csv.js`, `server/src/registration-security.js`, `server/src/routes/admin.js`, `web/src/pages/Students.jsx`.

Retest: invalid submissions return 400 without saving; valid modern and legacy fixtures, name normalization, CSV formats and registration tests pass.

### 4. Different students could share the same school email

Reproduction: add another LRN with a case/whitespace variant of an existing email, or import a conflicting email after an otherwise valid CSV row. Previously both identities could be saved.

Cause: only LRN had a uniqueness check; CSV preview did not identify repeated emails.

Fix: normalize email, detect duplicate emails within CSV files, and check existing ownership inside the same SQLite transaction used for manual inserts/imports. A conflicting import rolls back all its writes. No unique-index migration or cleanup of existing records was performed.

Files: `server/src/routes/admin.js`, `server/src/student-csv.js`.

Retest: manual conflict returns 409, CSV preview identifies duplicate emails, and an import conflict preserves the exact original student count.

### 5. Voter-roll updates erased an existing student's sex

Reproduction: create a female student, then import her LRN through the new voter-roll format. Previously `sex` became an empty string.

Cause: receipt-mode parsing intentionally leaves sex unspecified, but the upsert unconditionally copied that blank value onto existing records.

Fix: preserve the existing value when the imported value is unspecified.

File: `server/src/routes/admin.js`.

Retest: CSV edits retain Female, participation timestamp, voting token and candidate/student link; integrity checks pass.

### 6. Full-name searches returned no matching student

Reproduction: search `Ana Cruz`, `Cruz, Ana`, or `Ana Santos Cruz` for a student whose names occupy separate columns. Previously the combined query did not match any individual column.

Cause: the complete search string was compared separately with each name field.

Fix: match each search word across the bound name/LRN fields, normalize commas and escape LIKE wildcard characters.

File: `server/src/routes/admin.js`.

Retest: all name orders and LRN lookup pass; SQL injection input is treated as data; browser search and filters pass.

### 7. Grade sorting placed Grade 10 before Grade 7

Reproduction: add Grade 7, Grade 8 and Grade 10 students and load the directory/filter choices.

Cause: grades were sorted as strings.

Fix: order by the numeric grade before applying the existing stable grade/section/name ordering.

File: `server/src/routes/admin.js`.

Retest: both directory results and grade choices return Grade 7, Grade 8, Grade 10.

### 8. Empty CSV API requests could trigger 500 errors

Reproduction: authenticated POST to the CSV preview or upload endpoint without a body or Content-Type header.

Cause: the route dereferenced `req.body.csv` when Express had not populated `req.body`.

Fix: treat an absent body as an empty CSV so the existing validation returns a useful 400 response.

File: `server/src/routes/admin.js`.

Retest: missing bodies, arrays, incomplete objects and empty CSV requests return validation errors without a server failure.

### 9. Private-token login displayed the wrong length

Reproduction: enter a newly issued 32-character private token. Login accepted it, but the UI said “8-character key” and displayed `32/8`.

Cause: input acceptance was extended to private tokens while the counter/label retained legacy constants.

Fix: describe both supported lengths and update the counter and complete state for 8- and 32-character tokens.

File: `web/src/pages/Vote.jsx`.

Retest: browser observes `32/32` and successfully logs in with the new token.

## Test files and reproduction

Added:

- `server/tests/admin-students-qa.test.js`: ten API/database regression tests.
- `server/tests/helpers/qa-app.cjs`: isolated app, random test credentials, temporary database and external-service adapters.
- `web/tests/qa-e2e.cjs`: fifteen scenarios against the built application.

Updated the existing admin/CSV browser scripts to open the current account and CSV dialogs, and taught the admin mock about the new logout endpoint. Assertions remain enabled.

Run from the repository root on this Windows machine:

```powershell
npm.cmd --prefix server test
npm.cmd --prefix web test
npm.cmd --prefix web run build
$env:PLAYWRIGHT_MODULE = (Resolve-Path '.browser-tools/node_modules/playwright').Path
node web/tests/qa-e2e.cjs
```

The browser script uses the existing local Playwright installation and Microsoft Edge. `PLAYWRIGHT_MODULE` and `BROWSER_EXECUTABLE` can select other installed test tooling. Browser results/screenshots are under `.browser-tools/qa-browser/`; screenshots use test data only. The test application shuts down and its temporary database is removed after each run.

## Historical unresolved items — 14 November snapshot

1. **Direct edit/delete are not implemented.** Deletion is explicitly disabled in the router and existing tests, preserving election history. CSV is the current edit mechanism before publication; registered identity changes require revocation first. Use deactivation to block eligibility. A new deletion workflow needs an agreed policy for candidates, participation, receipts and retention; it was not silently introduced during QA.
2. **No pagination controls.** Students and Registration screens show at most 500 matching records. Search narrows results and the registration CSV report contains the full roll. Implement server/UI pagination as a separate feature if complete browsing is required.
3. **Real SMTP is not ready.** A read-only configuration check found `SMTP_FROM` missing. Configure an approved sender, verify SMTP authentication/TLS, then check delivery, spam placement, resend and recovery using designated test mailboxes. No sender credentials were changed or printed.
4. **Real blockchain behavior remains external.** App tests substitute chain operations. Check the deployed program, RPC availability, receipt protocol compatibility, relayer funding and an approved staging election before production use. No live election was opened, republished or changed.
5. **Existing records were not cleaned.** New validation does not retroactively repair malformed or duplicate data. Review the official roll before opening registration. Email uniqueness is enforced by application transactions; a database-level unique constraint would require a separately reviewed schema/data migration.
6. **Security/performance limits.** This covers the requested basic authorization, injection and XSS probes, not a full penetration or load test. Verify deployment HTTPS, administrator login throttling and the policy for existing sessions after an operator password reset. Cross-browser/mobile checks beyond Edge and real classroom-scale traffic remain manual.

Do not interpret passing isolated tests as confirmation of live email delivery or deployed Solana behavior.
