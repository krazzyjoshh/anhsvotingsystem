# Email access release readiness

Status: **verified locally; production deployment has not started**. This report covers the prepared feature branch and the read-only production inventory on 18 November 2026. No production votes, migrations, roster imports, configuration changes, restarts or activation were performed.

## Requirement status

The before column describes the deployed legacy application. DONE in the after column means implemented and tested locally, not installed in production.

| Requirement | Before | After, local |
| --- | --- | --- |
| Student self-registration against school-approved LRN/email bindings | MISSING | DONE |
| Random, hashed, expiring, single-use confirmation | MISSING | DONE |
| Verified student/election credential, hashed login code, single-use vote | MISSING | DONE |
| Database uniqueness per student/election and student/election/position | MISSING | DONE for email access; legacy election policy preserved |
| Unverified students blocked | MISSING | DONE |
| Persistent register/resend/code-entry rate limits | MISSING | DONE |
| Configurable SMTP and APP_BASE_URL links | MISSING | DONE in code; live delivery/configuration pending |
| Explicit migrations without schema writes during startup | MISSING | DONE |
| Pairing-only import, private dry-run report, approved transactional apply | MISSING | DONE |
| Reversible election-boundary activation and audit trail | MISSING | DONE |
| Registration, verification, replay, voting, concurrency and activation tests | MISSING | DONE |
| Preserve deployed publishing recovery and RPC handling | PARTIAL: live-only changes | DONE locally, reconciled |

The stack is Node.js 24, Express 5, SQLite using node:sqlite, React 19/Vite 8, and an Anchor/Solana Devnet program. Backend source is in `server/src`, explicit SQL migrations in `server/migrations`, and the active frontend in `web`. The older `server/web` tree is not the active frontend. Admin login uses bcrypt hashes and eight-hour bearer JWTs; protected APIs check the admin role. The browser stores admin JWTs in localStorage. Voting uses a separate persisted voter session and a code; email accounts/passwords alone cannot obtain voting access.

See [local setup, commands, changed-file list and deployment instructions](STUDENT_REGISTRATION.md). Run `npm --prefix server run migrate -- --create` only against a deliberately new isolated local DB_PATH before `npm run dev`. Use a local mail catcher and development wallet; do not use live data or keys for voting tests.

## Audit findings and limits

| Severity | Finding | Prepared change / remaining work |
| --- | --- | --- |
| High | Live HTTP login was served without HTTPS redirection | Application production headers prepared; enable host HTTPS redirect and verify it before release |
| High | Legacy codes lacked a database student/election voting constraint | New credentials, submissions and participation have database uniqueness; keep the current election's legacy behavior until its boundary |
| Medium | Live admin login lacked throttling | Persistent login throttling added locally |
| Medium | Admin JWTs in localStorage persist until expiration after logout/password reset | Unresolved follow-up: revocation and session storage hardening |
| Medium | Legacy voting codes are short and stored as plaintext | New email code has 128 random bits, HMAC storage, election scope and atomic consumption; historical legacy records remain |
| Medium | Public chain choices remain linkable through application mappings | Unresolved; the feature does not provide ballot anonymity |
| Medium | Live source diverges from Git HEAD | Recovery/RPC differences captured and reconciled; recheck source before deployment |
| Medium | Original data.sqlite and its WAL/SHM were account-readable with mode 0644 | Determine the active database, back up and restrict permissions during maintenance |
| Low | Main login responses lacked standard security headers | CSP, no-sniff, frame denial, no-referrer and production HSTS added locally |

Reviewed SQL binds user inputs and React renders text through escaping; no direct SQL injection or XSS path was identified in the reviewed flows. This is a scoped review, not proof that none exist. Bearer headers are not automatically attached by cross-site forms; no cookie-based authentication or unsafe CORS was identified. Cookie Secure/HttpOnly/SameSite flags are therefore not applicable to the current JWT storage design. No debug stack was observed externally; external responses do not establish the server's environment mode. Previously checked environment/database/wallet URLs returned 404. One normal production admin login remains pending private runtime credentials.

The final read-only HTTP recheck returned 200 for HTTP and HTTPS admin login, 200 for HTTPS health, and 401 for anonymous admin/me. HTTP login had no redirect. These responses did not set cookies and lacked HSTS, CSP, no-sniff, frame and referrer headers.

## Production inventory and reconciliation

- Account: `anhsvotingsystem`; source/working directory: `/home/anhsvotingsystem/anhsvotingsystem`.
- Site: `1086806`; managed command: `node server/scripts/start-alwaysdata.js`; Node.js 24. The panel supplies port 8100 and IPv6 binding. Managed site processes must be controlled through the hosting service; an SSH process list alone cannot prove writers are stopped.
- Live Git HEAD: `6819de0aa09a0ae4682c24bf92d49c701b4df41b`, with eight modified and five untracked source/document files. A fresh read-only SSH comparison matched all thirteen snapshot hashes and the same changed-path list.
- Prepared feature checkpoint before reconciliation: `81a7721`; preserved recovery branch: `reconcile/publishing-recovery`, commit `f7378f6`.
- Data candidates exist under `/home/anhsvotingsystem/anhs-vote-data`: `data.sqlite` with nonempty WAL, `wallet-devnet.sqlite`, and `pre-wallet-cutover-DNLx7R/data.sqlite`. Wallet candidates are `wallet.json`, `wallet-devnet-authority-keypair.json` and the cutover copy. **Active database/wallet selection remains unverified** until the site's private runtime configuration can be inspected safely. Do not select a file by filename or size.
- No .env file was found at the app root, server directory or account home during inventory. This does not mean runtime configuration is absent. The supplied panel screenshot showed no scheduled tasks; independent worker/service inventory remains pending hosting access.

| Live difference | Classification | Decision |
| --- | --- | --- |
| chain.js, errors.js, routes/admin.js, routes/blockchain.js | Publishing recovery and safe errors | Preserve deterministic election recovery, roster/ballot checks, eligibility lock, saved progress/error state and completion verification |
| rpc-fetch.js and batched result reads in chain.js | RPC transport/read handling | Preserve bounded retries for reads only, shared deadline, cancellation, Retry-After and account decoding/ordering checks |
| Blockchain.jsx | Recovery UI | Preserve Resume publishing and locked metadata; retain email-feature new-election wording |
| chain.test.js, integration.test.js, rpc-fetch.test.js, publishing-browser.cjs | Regression tests | Preserve and integrate; require local browser origin and block external requests |
| docs/ALWAYSDATA.md | Deployment/recovery documentation | Combine guidance; remove obsolete patch-only restart instructions for this migrated release |
| RECOVERY-INSTALL.txt, RPC-UPDATE-INSTALL.txt | Generated instructions for historical patch packages | Reviewed in the private source snapshot; omit from the merged release because their install instructions predate migrations/dependency changes |
| SQLite, WAL/SHM, wallets, private configuration | Runtime data | Never merge into source; backup/restore requires G1 and verified active paths |

Two files had textual conflicts. In routes/blockchain.js, retain both the recovery's stable token-row plan and the feature's email credentials; the plan includes stable credential hashes in email mode. New-election cleanup keeps recovery progress cleanup and the feature's opening/activation reset and audit event. In chain.test.js, retain the recovery's configurable fake provider; adapt the email hash test to its real account fixtures.

One additional semantic conflict required changing ensureRegisteredTokens: pass the complete eligible roster to recovery's registerTokens, which validates existing accounts and chain counts before registering missing ones. Passing only the missing subset would fail reconciliation once a token was already registered. A regression test covers an existing credential, a later additional credential and a repeated opening registration attempt.

The new email recovery test initially expected code replacement to be blocked during publishing. Existing replacement behavior deliberately preserves the chain identity. The corrected test verifies a new login code, rejection of the old code, unchanged credential identity/account, and successful recovery with the same publishing plan. No application behavior was changed to satisfy that expectation.

## Verification evidence

| Check | Result |
| --- | --- |
| `npm --prefix server test` | 117 passed, 0 failed, 0 skipped |
| `npm --prefix web test` | 5 passed, 0 failed |
| `npm --prefix web run build` | Passed |
| Local mobile student browser rehearsal | Passed: registration, explicit confirmation, admin login, emailed code, ballot and receipt |
| Local mocked recovery browser rehearsal | Passed with/without saved address; metadata locked; zero-balance reconciliation; status controls only after completion |
| Source reconciliation recheck over SSH | All 13 snapshot files and Git state matched; read-only |

Tests use isolated temporary SQLite files, fake mail and mocked blockchain. Browser requests outside the local origin are blocked. No real email or Solana transaction was sent. node:sqlite reports an experimental-feature warning in the installed Node.js version. A Docker image build was not run because Docker was unavailable locally.

## Backups, migration, configuration, import and activation

No production backup, off-server secret copy or restoration rehearsal has been performed. Consequently there are no production backup checksums, restoration counts, live migration output or before/after live schema to report. Source-file checksums are provenance only and are not database restoration evidence. Do not copy an active WAL database's main file alone.

The explicit migration adds accounts, confirmations, credentials/sessions/batches, rate limits, submission/participation constraints, activation events and pairing import audit records. Local tests cover additive legacy migration, rollback, idempotence, duplicate preflight and startup refusal when migration is pending. Real backup-copy rehearsal and live migration remain pending G1/G2.

No production environment values were changed. Required variable names include APP_BASE_URL, MAIL_TRANSPORT, MAIL_FROM, SMTP_HOST, SMTP_PORT, SMTP_SECURE and, when authentication is used, SMTP_USER/SMTP_PASSWORD. Preserve JWT_SECRET, TOKEN_PEPPER, RPC_URL and the selected wallet/database settings. Use TZ=Asia/Manila and verified proxy addresses in TRUST_PROXY. HTTPS/proxy configuration and actual client-IP verification remain pending hosting access.

The host documents SMTP on 465/587 and an authentication exemption for hosted applications in its [email configuration reference](https://help.alwaysdata.com/en/docs/emails/use-an-email-address/). It specifies no fixed count limit in its [general policy](https://help.alwaysdata.com/en/docs/emails/misc/), while [restricted profiles](https://help.alwaysdata.com/en/docs/admin-billing/profile/restricted-mode/) can have quantity/time restrictions. An earlier TLS/EHLO connection succeeded; no authenticated relay or delivery test has occurred. The user's mailbox screenshot identifies an existing address under alwaysdata.net; no mailbox was created or modified.

Import counts: **not available**, because no school-approved CSV path has been supplied. No real CSV was opened or imported. Production activation state has not been changed or inferred. Local migration defaults new enrollment to paused and preserves existing published email elections.

## Remaining release inputs and gates

Private runtime inputs are still unavailable in the agent environment: ALWAYSDATA_API_TOKEN, SMTP settings and ANHS_ADMIN_TEST_PASSWORD. Do not post secrets in chat. Also still needed from the original input request: approved CSV path, authorized test-email recipient, and the election schedule/current open status. The exposed TOTP enrollment secret must be reset through the host's supported procedure before enabling 2FA/token access. The panel's negative-balance notice also needs account-owner review; it does not establish suspension status.

Do not enter maintenance until the active configuration/data paths, all writers and restoration plan are known. Then obtain separate approvals:

1. **G1:** stop writers and make timestamped database/config/wallet backups on-server and off-server; verify checksums, restoration, integrity, foreign keys, record counts and a restored-copy read-only smoke test.
2. **G2:** after a successful migration rehearsal on the verified backup copy, approve the explicit live migration with the app stopped.
3. **G3:** review masked pairing dry-run counts, approve its report hash, take a fresh backup and apply transactionally.
4. **G4:** confirm the election is not open before activating email access; finish verification and token registration before opening voting. Keep voting tests isolated from the real election.

Rollback after installation must restore matching source, database, configuration and wallet while writers are stopped. Do not roll SQLite back across new chain writes without reconciliation. After release, rotate the admin password and passwords exposed in chat, and disable SSH password authentication after verifying key-based access. Preserve the source reconciliation branches until release verification is complete.
