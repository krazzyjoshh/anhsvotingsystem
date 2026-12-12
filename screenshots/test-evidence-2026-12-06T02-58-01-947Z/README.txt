ANHS TEST SCREENSHOT EVIDENCE - 6 December 2026, Asia/Manila

Open index.html to find the requested screenshot IDs. Images are actual browser captures; masked captions/redactions are report-copy annotations, not replacement API responses. Screenshots prove the displayed behavior, not every underlying security claim.

42 screenshots; 29 checklist items; 30 individual timing samples. P-04 is PENDING at the user's explicit request. Its test faucet returned HTTP 410; no real Devnet test vote/transfer was made for P-04 and no timing was fabricated. F-15 only enforces manual on-chain OPEN/CLOSED state, not informational dates. S-09 is a limited review of public fields, not a privacy/anonymity certification.

Functional/security/usability evidence: actual production build, actual temporary SQLite, actual Solana program on a fresh loopback validator. Seven dummy students, five distinct submitted ballots; initial totals A=0/B=0; final A=2/B=2; one all-abstain receipt; five receipts; 71% dashboard turnout. SMTP was captured in memory; external email delivery is not proven. Only the fixture session expiry was advanced for S-06. F-17 required-field feedback uses native browser reportValidity() and a disabled Continue button, not a custom in-page warning. U-05 uses the real Playwright iPhone 13 device preset (390 x 664 CSS viewport); the preset is captioned rather than shown in the native device picker. Viewport screenshots exclude the native browser address bar; a safe URL is in the caption.

S-07/S-08/S-09: read-only actual Devnet Explorer and operator receipt verification. The application signature matched a successful finalized Devnet transaction. Public signatures/account identifiers and the receipt code are masked. No student-identity join was made. The extra local S-08 lookup belongs to a separate isolated receipt and must not be paired with the Devnet Explorer pictures.

P-01/P-02/P-05: actual Chrome DevTools Network/Timing captures and independent browser navigation/fetch measurements against localhost port 4000. Chrome cache disabled; no throttling. Existing application snapshot caching retained. Three page types, five loads each; five public-status calls; five public-results calls. Request-table screenshots show HTTP status and durations; paired Timing screenshots show breakdowns. Headers/payloads are closed. These are local app measurements, not remote-hosting benchmarks.

P-03: Submit-click to final visible UI receipt, five fresh dummy accounts on LOCALNET; UI polling included. Values: 5.064, 3.951, 3.981, 3.408, 3.443 s. Mean 3.969 s. Keep separate from P-04 Devnet confirmation time.

Supporting evidence: count-log.csv/json, timing-log.json, performance-log.json, combined timing-measurements.csv, checklist-status.csv, devnet-verification.json, original-checklist.txt. Raw local transaction signatures are controlled separately in .runtime/evidence-controlled-transactions.json and deliberately excluded from this report/ZIP. No credentials, private keys, session tokens or seed phrases are bundled.

The test app and isolated validator were stopped. The real app remains running on port 4000.
