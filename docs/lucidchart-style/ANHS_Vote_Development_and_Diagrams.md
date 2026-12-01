# ANHS Vote — Software Development Model and System Diagrams

ANHS Vote is a browser-based student election system for Agusan National High School. Its React interface connects to a Node.js/Express API, SQLite operational records, an email transport and a Rust/Anchor voting program on Solana Devnet. Administrators prepare elections and voting access; students submit ballots and obtain receipts; public visitors view permitted results and verify receipts.

## Software Development Model

The proposed model develops the system in small, usable increments. Each increment refines requirements and design, implements functionality, tests access and election behavior, and obtains review before release. Suggested increments cover administration and ballot setup, verified access, voting and recovery, and results. The repository does not establish which formal methodology the team historically followed.

The model and 12-week Gantt chart are proposed; actual project dates and methodology were not supplied.

## Software

| Software | Version / evidence | Use |
| --- | --- | --- |
| Microsoft Windows 11 Pro | 64-bit; detected workstation OS | Operating system used to run the local project and development tools. |
| Node.js / npm | 24.11.0 / 11.6.1; detected locally | Runs the Express backend and development scripts; npm installs packages and executes builds and tests. |
| React / React DOM | 19.3.0; web lockfile | Builds the voter, administrator and public interfaces. The active frontend is web/. |
| React Router DOM | 7.18.4; web lockfile | Handles browser navigation between public, voter and administrator pages. |
| Vite / React plugin | 8.3.2 / 6.1.2; web lockfile | Provides the frontend development server and production bundle. |
| Express | 5.2.1; server lockfile | Defines HTTP routes, middleware, authentication checks and election API responses. |
| SQLite / node:sqlite | Built into the installed Node.js runtime | Stores students, accounts, ballot data, access sessions, submission recovery and receipts in a local database file. |
| JavaScript / JSX / HTML / CSS | Project source formats | Implement server logic, component markup, browser page structure and styling. |
| Solana Devnet | Configured development network; service, not a package version | Executes the deployed election program and supplies election state, selected-vote records and tallies. The server wallet signs transactions. |
| Rust / Cargo | Rust 2021 edition; workspace minimum Rust 1.89.0 | Source language and build tooling for the Solana program. This is a source requirement, not a detected local compiler version. |
| Anchor | anchor-lang 1.1.2; server @anchor-lang/core 1.2.0 | Program framework and backend client for election setup, credential registration and voting instructions. |
| Nodemailer / SMTP | 10.6.0; server lockfile | Sends confirmation links and voting credentials. Local development also supports an email catcher; the actual SMTP provider is configuration dependent. |
| bcryptjs | 3.0.3; server lockfile | Hashes and verifies administrator and student account passwords. |
| jsonwebtoken / Node crypto | 9.0.3 / built-in module | Supports signed access tokens, random credentials, credential hashing and submission fingerprints. |
| csv-parse | 7.0.3; server lockfile | Parses student roster and approved-email pairing CSV files. |
| jsPDF | 4.2.1; web lockfile | Exports printable voting-code tickets for legacy access mode. |
| dotenv | 18.0.5; server lockfile | Loads local runtime configuration such as database, email and blockchain settings. |
| concurrently | 10.0.5; root lockfile | Starts the backend and frontend together during development. |
| Git | 2.56.0.windows.2; detected locally | Tracks source history and supports transferring source changes between development environments. |
| Visual Studio Code | Editor identified by the supplied IDE context; version unverified | Used for inspecting and editing project source and SQL documentation. |
| Google Chrome | 157.0.8103.79; installed executable | Browser available on this workstation; used to render and verify this documentation. Voter and administrator access require a suitable modern browser. |
| Deployment tooling | Docker, DockHosting and alwaysdata documented in repository | Alternative deployment paths are supplied. The live hosting provider and allocated server resources were not verified. |

## Hardware

| Hardware | Specification / category | Purpose and status |
| --- | --- | --- |
| Development / local administration computer | Intel Core i5-8250U CPU @ 1.60 GHz | Runs source editing, Node.js, frontend builds and local application processes. |
| Physical memory | 8,494,747,648 bytes (about 7.91 GiB usable) | Detected system memory; this is an observed specification, not a tested minimum. |
| Project storage | C: volume: 254,896,238,592 bytes (about 237.39 GiB) | Holds the project, development dependencies and local files. This is volume capacity, not free space or a verified physical drive model. |
| Voter / administrator devices | Browser-capable computer, tablet or smartphone | Operational device category. Specific voter models, counts and specifications were not supplied. |
| Network equipment | Internet connection through router, modem or mobile data | Provides access to the hosted application; the backend needs Solana RPC and email connectivity. Exact equipment was not inventoried. |
| Hosting and backup storage | Persistent application storage and a separate backup location | Needed for hosted operation and recovery. The allocated server CPU, RAM, storage and actual backup device were not established. |
| Printer (optional) | Any suitable printer for generated PDF tickets | Relevant to legacy printed-code distribution. An actual printer was not detected or claimed. |

## Diagrams

### Figure 1. Software development model

![Software development model](png/01-development-model.png)

The proposed model develops the system in small, usable increments. Each increment refines requirements and design, implements functionality, tests access and election behavior, and obtains review before release. Suggested increments cover administration and ballot setup, verified access, voting and recovery, and results. The repository does not establish which formal methodology the team historically followed.

[Vector SVG](svg/01-development-model.svg)

### Figure 2. System flowchart — Administrator

![System flowchart — Administrator](png/02-admin-flowchart.png)

The administrator authenticates, prepares the student directory and ballot, configures access, publishes the election, opens and closes voting, and reviews or archives results. Failed login and incomplete publication have explicit recovery paths. A closed election is followed by a new election cycle.

[Vector SVG](svg/02-admin-flowchart.svg)

### Figure 3. System flowchart — Student access

![System flowchart — Student access](png/03-student-access-flowchart.png)

The access policy selects verified email credentials or an existing legacy printed code. New email registration requires eligible school records and a permitted registration window. A valid unused code and open election are required before a voter session can access the ballot. Existing verified accounts can request permitted code resends through the account workflow.

[Vector SVG](svg/03-student-access-flowchart.svg)

### Figure 4. System flowchart — Ballot submission

![System flowchart — Ballot submission](png/04-voting-flowchart.png)

The voter chooses a candidate or abstains for every position, reviews the ballot, and confirms it. The backend fixes the original ballot for retries, reconciles applicable transaction batches, and finalizes participation and a receipt. An all-abstain ballot completes without a chain voting transaction. Repeated completed requests return the existing receipt.

[Vector SVG](svg/04-voting-flowchart.svg)

### Figure 5. Data flow diagram — Context (Level 0)

![Data flow diagram — Context (Level 0)](png/05-dfd-context.png)

The context diagram presents ANHS Vote as one process exchanging data with the administrator, student, public visitor, email service, Solana Devnet and local system operator. The operator represents the approved-email import utility; it is not another implemented browser login role. SQLite is inside the system boundary.

[Vector SVG](svg/05-dfd-context.svg)

### Figure 6. Data flow diagram — Level 1 / Sheet 1 of 5

![Data flow diagram — Level 1 / Sheet 1 of 5](png/06a-dfd-level-1.png)

This sheet decomposes one of five Level 1 processes. Named arrows represent data exchanges with external entities or internal stores. Repeated IDs refer to the same logical entity or store across sheets. Context labels are assembled from these same external exchanges. Stores group related physical SQLite tables; they do not represent extra databases.

[Vector SVG](svg/06a-dfd-level-1.svg)

### Figure 7. Data flow diagram — Level 1 / Sheet 2 of 5

![Data flow diagram — Level 1 / Sheet 2 of 5](png/06b-dfd-level-1.png)

This sheet decomposes one of five Level 1 processes. Named arrows represent data exchanges with external entities or internal stores. Repeated IDs refer to the same logical entity or store across sheets. Context labels are assembled from these same external exchanges. Stores group related physical SQLite tables; they do not represent extra databases.

[Vector SVG](svg/06b-dfd-level-1.svg)

### Figure 8. Data flow diagram — Level 1 / Sheet 3 of 5

![Data flow diagram — Level 1 / Sheet 3 of 5](png/06c-dfd-level-1.png)

This sheet decomposes one of five Level 1 processes. Named arrows represent data exchanges with external entities or internal stores. Repeated IDs refer to the same logical entity or store across sheets. Context labels are assembled from these same external exchanges. Stores group related physical SQLite tables; they do not represent extra databases.

[Vector SVG](svg/06c-dfd-level-1.svg)

### Figure 9. Data flow diagram — Level 1 / Sheet 4 of 5

![Data flow diagram — Level 1 / Sheet 4 of 5](png/06d-dfd-level-1.png)

This sheet decomposes one of five Level 1 processes. Named arrows represent data exchanges with external entities or internal stores. Repeated IDs refer to the same logical entity or store across sheets. Context labels are assembled from these same external exchanges. Stores group related physical SQLite tables; they do not represent extra databases.

[Vector SVG](svg/06d-dfd-level-1.svg)

### Figure 10. Data flow diagram — Level 1 / Sheet 5 of 5

![Data flow diagram — Level 1 / Sheet 5 of 5](png/06e-dfd-level-1.png)

This sheet decomposes one of five Level 1 processes. Named arrows represent data exchanges with external entities or internal stores. Repeated IDs refer to the same logical entity or store across sheets. Context labels are assembled from these same external exchanges. Stores group related physical SQLite tables; they do not represent extra databases.

[Vector SVG](svg/06e-dfd-level-1.svg)

### Figure 11. Use case diagram — Administrator and student

![Use case diagram — Administrator and student](png/07a-use-case-admin-student.png)

The UML use cases show actor associations with the implemented application capabilities. The administrator and student are separate application roles; public access and supporting services are shown separately. Associations describe participation and do not represent execution order. Required validation and interrupted-submission behavior are detailed in the flowcharts.

[Vector SVG](svg/07a-use-case-admin-student.svg)

### Figure 12. Use case diagram — Public and supporting actors

![Use case diagram — Public and supporting actors](png/07b-use-case-external.png)

The UML use cases show actor associations with the implemented application capabilities. The administrator and student are separate application roles; public access and supporting services are shown separately. Associations describe participation and do not represent execution order. Required validation and interrupted-submission behavior are detailed in the flowcharts.

[Vector SVG](svg/07b-use-case-external.svg)

### Figure 13. Use case diagram — External services

![Use case diagram — External services](png/07c-use-case-services.png)

The UML use cases show actor associations with the implemented application capabilities. The administrator and student are separate application roles; public access and supporting services are shown separately. Associations describe participation and do not represent execution order. Required validation and interrupted-submission behavior are detailed in the flowcharts.

[Vector SVG](svg/07c-use-case-services.svg)

### Figure 14. Entity relationship diagram — Identity and ballot

![Entity relationship diagram — Identity and ballot](png/08-erd-identity-ballot.png)

School identity is stored in students. Student accounts have a unique student reference, email confirmations belong to an account, and candidates belong to a position. A candidate may optionally reference a student; a partial unique index limits that student reference to one candidate record.

[Vector SVG](svg/08-erd-identity-ballot.svg)

### Figure 15. Entity relationship diagram — Email voting credentials

![Entity relationship diagram — Email voting credentials](png/09-erd-email-access.png)

Email credentials belong to a student and election, with one credential per student/election pair. Their sessions are optional one-to-one records, and transaction batches provide submission recovery. The token_id name in these two child tables references voting_credentials, not voting_tokens.

[Vector SVG](svg/09-erd-email-access.svg)

### Figure 16. Entity relationship diagram — Legacy voting codes

![Entity relationship diagram — Legacy voting codes](png/10-erd-legacy-access.png)

Legacy voting_tokens retain their separate session and submission-batch tables. A legacy token may have a nullable student reference. This is the implemented compatibility path and should not be confused with the email credential tables.

[Vector SVG](svg/10-erd-legacy-access.svg)

### Figure 17. Entity relationship diagram — Submissions and receipts

![Entity relationship diagram — Submissions and receipts](png/11-erd-submissions-receipts.png)

A submission is keyed by student and election. Participation records have a composite foreign key to that submission and a separate foreign key to positions. Receipts have child transaction references. No foreign key connects receipts to a submission or credential table, so no such relationship is drawn.

[Vector SVG](svg/11-erd-submissions-receipts.svg)

### Figure 18. Entity relationship diagram — Administration and configuration

![Entity relationship diagram — Administration and configuration](png/12-erd-admin-configuration.png)

Access events may reference an administrator. Settings, election archives, import audits, rate limits and schema migrations have no further declared foreign keys. There is no local elections table: election_id fields are not automatically foreign keys to election_archive.

[Vector SVG](svg/12-erd-admin-configuration.svg)

### Figure 19. Gantt chart — Proposed 12-week development schedule

![Gantt chart — Proposed 12-week development schedule](png/13-gantt-chart.png)

The proposed schedule spans 12 relative weeks and is a planning example. Reviews at the end of increments guide later work; tests and documentation overlap implementation. No dates, staffing, actual progress or completed acceptance results have been invented.

[Vector SVG](svg/13-gantt-chart.svg)

## Interpretation notes

- Model and schedule status: proposed. The user supplied no development dates or mandatory development model. Confirm these items before presenting them as historical methodology.
- Scope: active web/ frontend, server/ API, chain/programs/voting-system program, and the supplied implemented-schema.sqlite.sql after migrations 001–003. Earlier frontend copies and the normalized proposal are excluded.
- ERD coverage: all 22 implemented tables and 15 declared foreign-key constraints appear across five domain sheets. Repeated student and position boxes labeled REFERENCE COPY display keys only; their full definitions appear in the identity sheet.
- Unique constraints: voting_credentials(student_id, election_id); receipts(election_id, token_hash); candidates.student_id WHERE NOT NULL; students.approved_email WHERE NOT NULL. Composite primary keys are shown by multiple PK fields. The ERD omits default values and CHECK expressions; consult the SQL snapshot for the exact DDL.
- Versions are local observations, lockfile versions or explicit source requirements, not claims about the latest software releases. Hardware descriptions distinguish detected equipment from operational device categories.
- The blockchain deployment uses Devnet. The inspected code does not establish cryptographic ballot secrecy; public instruction data can expose selections. Public receipt responses omit student identity and selections. No capacity benchmarks or live-host verification were performed for this document.

## Project sources

- [Project overview and requirements](../../README.md)
- [Backend dependencies](../../server/package.json)
- [Backend locked versions](../../server/package-lock.json)
- [Frontend dependencies](../../web/package.json)
- [Frontend locked versions](../../web/package-lock.json)
- [Implemented database snapshot](../system-documentation/implemented-schema.sqlite.sql)
- [Migration definitions](../../server/migrations/)
- [Student registration and confirmation](../../server/src/routes/student.js)
- [Voter sessions and submission](../../server/src/routes/voter.js)
- [Administrator operations](../../server/src/routes/admin.js)
- [Election publication and lifecycle](../../server/src/routes/blockchain.js)
- [SQLite connection](../../server/src/database.js)
- [Mail transport](../../server/src/mail.js)
- [Rust and Anchor program](../../chain/programs/voting-system/)
- [Rust workspace requirements](../../chain/Cargo.toml)
