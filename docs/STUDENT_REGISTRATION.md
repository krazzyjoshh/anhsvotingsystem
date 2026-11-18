# Student email registration

This feature is implemented locally. It has not been deployed to alwaysdata.

## Access policy and compatibility

New installations use verified email access with enrollment paused. Upgrading an existing database preserves its current election's legacy code policy. A new election selects verified email access but requires explicit activation. On an unpublished election with no votes, Admin > Tokens > Enable verified email access switches explicitly; this blocks legacy printed codes for that election.

Admin > Tokens shows the active/paused state and recent changes. Activation and pausing require an administrator and a reason, recorded with the election, administrator and timestamp. They work only before voting opens, with no submissions or publishing/opening operation in progress. A published email election also requires a fresh blockchain status check. Activating requires approved roster addresses. Pausing revokes voter sessions and preserves accounts, credentials and receipts; it does not restore legacy access. Opening an email election requires activation. A migration preserves an already published email election's active state.

Before enrollment, import the school's approved LRN/email pairings using the `approved_email` CSV column (aliases include `school email` and `email`). Each address belongs to one student. Existing CSVs without this optional column still import; they do not erase an existing approved address. A missing approved address prevents self-registration. Email-mode roster records require 12-digit LRNs and Grades 7–12. Correct legacy roster values before enrollment. Registration checks the active roster, LRN, email, name, grade and section; it does not create eligibility. Registered accounts cannot have their email changed by CSV. Account/email recovery requires an explicit school-reviewed procedure; there is no public email-change endpoint.

Students visit `/register`, choose Register, enter their information and a strong password, and open the confirmation email. Confirmation links expire after 24 hours and work once. The token is carried in the URL fragment and cleared from browser history when opened. A deliberate Confirm email button prevents link-preview scanners from consuming it.

After verification the student receives a 32-character random code for the current election. Only its HMAC is stored, and no admin endpoint returns the code. Admins see delivery and participation status instead of printable tickets. Existing historical tickets and receipts are retained. New code issuance and verification close when opening begins; all issued blockchain hashes are registered and checked before opening. The Rust program is unchanged.

An already verified student requests the next election's code using Request this election's voting code at `/register`. Password authentication only sends an email; it does not grant a voter session. Replacement requests invalidate the previous code and session while retaining the same election credential and blockchain identity. The account must still match the active approved roster. The code expires at the configured future election end or 30 days after issuance if no future end exists. The displayed election schedule must include an explicit timezone in server configuration where possible; unzoned datetime-local values use the server timezone. Configure `TZ=Asia/Manila` on alwaysdata to match school schedules.

Email failure leaves the account/credential state recoverable. Resend confirmation requires the account password. If confirmation succeeded but code delivery failed, request a voting code again; the confirmation link remains consumed. Raw tokens/codes are not persisted in an email queue or production logs. SMTP delivery acceptance does not guarantee inbox arrival; check spam and host delivery logs without logging message bodies.

## Local setup and verification

Use Node.js 24. Install root, server and web dependencies, then copy `server/.env.example` to `server/.env`. Supply private random `JWT_SECRET` and `TOKEN_PEPPER`, admin settings, an isolated absolute `DB_PATH`, and a development wallet for interactive chain operations. Do not use the production database/wallet for voting tests. The admin is created from environment variables only when the database has no admin; changing `ADMIN_PASSWORD` does not reset an existing account.

Use Mailpit (its SMTP listener must be on `127.0.0.1:1025`, web inbox on `127.0.0.1:8025`). For example, with Docker installed:

```sh
docker run --rm --name anhs-mailpit -p 127.0.0.1:1025:1025 -p 127.0.0.1:8025:8025 axllent/mailpit
```

Set `MAIL_TRANSPORT=catcher`, `APP_BASE_URL=http://127.0.0.1:5173` and an absolute local `DB_PATH`. Run `npm --prefix server run migrate -- --create` for a new database before `npm run dev`. All environments require explicit migrations; startup never creates tables or alters the schema.

```sh
npm --prefix server test
npm --prefix web test
npm --prefix web run build
```

The server suite uses temporary SQLite files, fake email delivery and mocked chain operations. It never sends production email or Solana transactions. For a real local voting rehearsal, use a separate local validator/program or an explicitly separate development election and wallet.

`web/tests/student-access-browser.cjs` runs a self-contained local mobile-browser rehearsal with fake mail/chain operations and blocks external browser requests. With Playwright installed separately, set `PLAYWRIGHT_MODULE` to its module path and optionally `BROWSER_EXECUTABLE` to Chrome/Chromium, then run `node web/tests/student-access-browser.cjs` after building the frontend.

Rate limits persist across restarts. Defaults are 300 registrations/IP/hour and three/account/hour; confirmation/code resend 120/IP/hour and three/account/hour; verification 120/IP/minute; email-code entry 120/IP/minute and ten/code/minute. Legacy entry and admin login remain ten/IP/minute. The larger email-mode IP buckets accommodate students sharing a school connection; account/code limits still apply. Forwarded client addresses are used only from explicitly trusted proxies.

## Database and recovery behavior

`server/migrations/001-student-accounts.sql` adds accounts, hashed confirmations, election credentials, sessions, batches, rate-limit buckets, submissions and participation. `002-access-activation.sql` adds the activation state and audit history; `003-pairing-imports.sql` records import checksums and counts. Legacy tables and IDs stay intact. `schema_migrations` records applied files transactionally. Duplicate existing student tokens cause migration to stop rather than delete or guess. Historical receipts without a provable election remain unassigned.

SQLite enforces unique accounts/emails, one credential and submission per student/election, and one participation record per student/election/position. Claiming submission ownership and recording position participation happen before broadcast. A persistent lease prevents two workers from submitting concurrently; it refreshes during processing and expires after two minutes following a crash. Retry with the same code and original selections after that interval. Normal failures release the lease immediately but preserve the claim and prepared batch metadata.

Solana and SQLite cannot commit atomically. Prepared signatures are stored before broadcast; retries check confirmation and account records before resending. Codes are consumed in the same SQLite transaction as the final receipt and completed submission. Lost-response retries return the same receipt. A partial or uncertain submission prevents replacing its code; resume in the original browser or contact COMELEC. Do not clear claims or pending batches manually to bypass uncertainty.

Opening/closing uses a persistent `opening` gate. If a process is interrupted, keep writes disabled, inspect the actual chain status and pending operation, and reconcile before clearing that gate under maintenance. There is no automatic timeout that might reopen registration during an uncertain chain operation.

Admin login remains bearer-JWT based with throttling and existing password hashes. Admin logout/password reset still do not revoke previously issued admin JWTs; storage/revocation hardening is a separate follow-up. Blockchain selections remain public and linkable using server mappings; this feature does not make ballots anonymous.

## Approved LRN/email pairing import

Use the dedicated CLI for release imports. It updates only `approved_email` on existing active students and never creates students or changes names, LRNs, passwords or voting history. Supply one LRN column and one approved-email column; keep LRNs as text to preserve leading zeros. UTF-8 and BOM-marked UTF-16 are supported, with comma, semicolon, tab or pipe separators.

After applying migrations, run a dry-run against the selected database. The default action cannot import:

```sh
npm --prefix server run import:pairings -- --db /absolute/path/data.sqlite --csv /absolute/path/approved-pairings.csv
```

The report includes total/valid rows, duplicate LRN/email rows, invalid emails, missing/invalid/unknown LRNs, inactive students, address conflicts, registered-account changes, updates and unchanged rows. Duplicate counts include every row in each duplicated group; categories can overlap. Only masked samples are shown. Any invalid row blocks the whole import. An open election or publishing/opening operation also blocks writes.

Review the report at gate G3. After approval, take a fresh private database backup and supply the exact report's `approvalSha256`:

```sh
node server/scripts/backup.js --db /absolute/path/data.sqlite --out /absolute/path/pairings-before.sqlite
npm --prefix server run import:pairings -- --db /absolute/path/data.sqlite --csv /absolute/path/approved-pairings.csv --apply --approve-report <APPROVED_REPORT_SHA256> --backup /absolute/path/pairings-before.sqlite
```

The backup must be a separate file, less than 15 minutes old, with private Unix permissions, valid integrity/foreign keys and matching roster/account state. Changed input or roster state invalidates approval. Updates and the checksum/count audit entry commit in one transaction or roll back together. Keep the CSV outside the repository and public directories; do not paste its records into logs or reports.

## Production deployment on alwaysdata

The deployed publishing recovery and RPC changes have been reconciled through `reconcile/publishing-recovery` and integrated with the email feature locally. Recovery keeps the saved election, ballot and credential identities, verifies existing accounts, and registers only missing tokens. See [the release readiness report](EMAIL_ACCESS_RELEASE.md) for provenance, merge decisions and remaining deployment gates. Recheck deployed source before installation if production changes after this snapshot.

1. Schedule maintenance outside active voting. Stop the managed Node site and every other writer. Confirm the actual account name, source revision, database location and wallet. Default database: `/home/ACCOUNT/anhs-vote-data/data.sqlite`.
2. Create and verify a consistent database backup using the old working Node environment. Do not copy only an active WAL database's main file. Keep a separate private backup of the deployment source, environment and wallet, and test restoration on a protected copy. Example from the prepared source:

```sh
export NODEJS_VERSION=24
node server/scripts/backup.js --db /home/ACCOUNT/anhs-vote-data/data.sqlite --out /home/ACCOUNT/anhs-vote-data/before-registration.sqlite
```

3. Rehearse migration against a private copy with fake mail and chain dependencies. Investigate duplicate/ambiguous data; do not silently deduplicate voters or infer old choices.
4. Set private environment values, preserving the existing JWT secret, token pepper, wallet and RPC network:

```dotenv
APP_BASE_URL=https://anhsvotingsystem.alwaysdata.net
MAIL_TRANSPORT=smtp
MAIL_FROM="ANHS Vote <YOUR_APPROVED_SENDER>"
SMTP_HOST=smtp-YOUR_ACCOUNT.alwaysdata.net
SMTP_PORT=465
SMTP_SECURE=true
SMTP_USER=YOUR_APPROVED_SENDER
SMTP_PASSWORD="SET_PRIVATELY"
TZ=Asia/Manila
```

For STARTTLS use port 587 and `SMTP_SECURE=false`; TLS remains required. Configure sender authorization and SPF/DKIM/DMARC as appropriate to the actual sender. Never commit the mailbox password. Alwaysdata supports [SMTP on 465/587](https://help.alwaysdata.com/en/docs/emails/use-an-email-address/). Its [general sending policy](https://help.alwaysdata.com/en/docs/emails/misc/) specifies no fixed count limit but [restricted profiles](https://help.alwaysdata.com/en/docs/admin-billing/profile/restricted-mode/) may have quantity/time restrictions. The host documents an authentication exemption for applications on its servers; relay permission and actual delivery still require a normal test to an approved recipient. A TLS connection/EHLO from this account succeeded during preparation, without authentication or sending a message. No test recipient has been supplied and no real email has been sent.

5. Enable alwaysdata's [Force HTTPS redirect](https://help.alwaysdata.com/en/docs/web-hosting/sites/ssl-tls/redirect-http-to-https/) before accepting logins. The app adds security headers, including HSTS in production; HSTS does not replace the initial HTTP redirect. Configure `TRUST_PROXY` only with the actual proxy address/CIDRs supplied by the host. Do not set it to `true` or a hop count. Verify real client IP handling and rejection of spoofed forwarding headers before enabling public rate-limited endpoints.
6. Install dependencies, build assets and migrate with the site stopped:

```sh
npm ci --omit=dev
npm --prefix server ci --omit=dev
npm --prefix web ci --include=dev
npm --prefix web run build
node server/scripts/migrate.js --db /home/ACCOUNT/anhs-vote-data/data.sqlite
```

`--create` is required only when intentionally initializing a nonexistent database. `RUN_MIGRATIONS` is no longer a startup override. Pending migrations stop application startup for deliberate review.

7. Start a single writable managed instance using `server/scripts/start-alwaysdata.js`. Check health, anonymous admin denial, existing admin login, source/assets consistency, HTTPS, cookies/headers, and record counts. Do not cast a real production test vote. Test email delivery to a school-approved test mailbox before public enrollment under an explicit operational test plan.
8. Keep the current election's access policy until its boundary. Follow the pairing dry-run/approval procedure, then activate email access before opening. Preserve all archives, receipts and legacy code records.

Release gates require separate approval: G1 before stopping writers; G2 before the live migration after a successful backup-copy rehearsal; G3 after the pairing dry-run and before its real import; G4 before activation after confirming no election is open. Do not run production vote tests. Rehearse registration, verification, code use, replay and duplicate voting against an isolated database with fake mail/chain services.

Rollback requires stopping all writers and restoring the matching application, consistent database and private configuration. Keep the failed deployment for diagnosis. Do not restore an old SQLite backup after new blockchain writes without reconciling those transactions: a file rollback cannot undo Solana votes.

## Changed files

- `.dockerignore`
- `Dockerfile`
- `README.md`
- `docs/ALWAYSDATA.md`
- `docs/DOCKHOSTING.md`
- `docs/STUDENT_CSV.md`
- `docs/STUDENT_REGISTRATION.md`
- `docs/EMAIL_ACCESS_RELEASE.md`
- `docs/sample-students.csv`
- `scripts/package-dockhosting.ps1`
- `server/.env.example`
- `server/migrations/001-student-accounts.sql`
- `server/migrations/002-access-activation.sql`
- `server/migrations/003-pairing-imports.sql`
- `server/package-lock.json`
- `server/package.json`
- `server/scripts/backup.js`
- `server/scripts/migrate.js`
- `server/scripts/import-pairings.js`
- `server/src/auth.js`
- `server/src/chain.js`
- `server/src/db.js`
- `server/src/database.js`
- `server/src/errors.js`
- `server/src/index.js`
- `server/src/mail.js`
- `server/src/migrations.js`
- `server/src/schema.js`
- `server/src/pairing-import.js`
- `server/src/rate-limit.js`
- `server/src/rpc-fetch.js`
- `server/src/registration-validation.js`
- `server/src/routes/admin.js`
- `server/src/routes/blockchain.js`
- `server/src/routes/ledger.js`
- `server/src/routes/student.js`
- `server/src/routes/voter.js`
- `server/src/student-csv.js`
- `server/src/vote-submissions.js`
- `server/src/voter-sessions.js`
- `server/src/voting-credentials.js`
- `server/tests/chain.test.js`
- `server/tests/integration.test.js`
- `server/tests/mail.test.js`
- `server/tests/pairing-import.test.js`
- `server/tests/registration-migration.test.js`
- `server/tests/rpc-fetch.test.js`
- `server/tests/student-access.test.js`
- `server/tests/student-csv.test.js`
- `web/public/student-template.csv`
- `web/src/App.jsx`
- `web/src/components/PublicHeader.jsx`
- `web/src/components/StudentCsvImport.jsx`
- `web/src/pages/Blockchain.jsx`
- `web/src/pages/StudentAccess.jsx`
- `web/src/pages/Students.jsx`
- `web/src/pages/Tokens.jsx`
- `web/src/pages/TokensPrint.jsx`
- `web/src/pages/Vote.jsx`
- `web/src/student.js`
- `web/src/token-pdf.js`
- `web/src/vote.css`
- `web/tests/student-access-browser.cjs`
- `web/tests/publishing-browser.cjs`
