# ANHS Vote System Documentation

Documentation baseline: 23 November 2026, Asia/Manila. ANHS Vote supports school election preparation, controlled voter access, ballot submission, receipts, and result verification. This report describes the repository implementation and supplies a separately labeled proposed third normal form (3NF) database design. The proposed design is a modeling artifact and has not been applied to the application.

## 1. PROJECT DETAILS

| Item | Project description |
| --- | --- |
| System name | **ANHS Vote** |
| Organization | Agusan National High School |
| Purpose / problem it solves | ANHS Vote supports student elections through a central student directory, controlled voting access, and an online ballot. It helps election administrators manage eligibility, limit repeat submissions, issue receipts, and inspect election results and transaction evidence. Its backend records selected votes through a Solana voting program and keeps operational school records in SQLite. |
| System type | Browser-based web application with a React frontend, Node.js/Express backend, SQLite database, email transport, and Solana Devnet integration. |
| Users / actors | Administrator / COMELEC, Student Voter, Public Visitor, System Operator; supporting external actors: Email Service and Solana Devnet. COMELEC is an operational label for the existing administrator role, not an additional implemented authorization role. |
| Main modules | Identity and voting access; student directory and ballot; election lifecycle; ballot submission and recovery; results and verification. |
| Assumed project duration | 1 August–15 December 2026: 137 calendar days, including a bounded maintenance and handover period. This is a planning baseline, not a verified historical development schedule. |
| Development machine | Intel Core i5-8250U, approximately 8 GB RAM, 256 GB drive, Windows 11 Pro; observed from the current workstation. |
| Operational scope | One writable application instance, the active frontend in `web/`, and backend in `server/`. `server/web/` is an earlier frontend. Student wallets are not required; the configured server wallet signs chain transactions. |

### 1.1 Actors and system boundary

| ID | Canonical actor name | Responsibilities and interaction |
| --- | --- | --- |
| E1 | Administrator / COMELEC | Authenticate, maintain the directory and ballot, activate email access, handle legacy codes, publish/open/close elections, archive results, and inspect audit findings. |
| E2 | Student Voter | Match a school-approved identity, verify an approved email when required, use an election voting code, review the ballot, submit selections or abstentions, and retain a receipt. |
| E3 | Public Visitor | Read public election information, view results allowed by policy, and check a receipt code. |
| E4 | Email Service | Accept or reject verification and voting-code messages for delivery. SMTP acceptance is not proof that a message reached an inbox. |
| E5 | Solana Devnet | Process election/status/vote instructions and return election accounts, tallies, vote records, and transaction status. |
| E6 | System Operator | Execute the approved-email pairings CLI with its reviewed dry-run approval; receive import reports. Deployment and backup duties also belong to this operational role, outside the runtime DFD scope. |

The system boundary contains the frontend, backend, SQLite operational database, and local import utility. Email Service and Solana Devnet remain external. School records enter through E1 or E6; the current application does not directly integrate with a registrar information system. SQLite is an internal data store, not an external actor. E6 represents an operator executing a local command, not a separate browser login role.

### 1.2 Canonical process register

| Process | Canonical process name | Principal use cases |
| --- | --- | --- |
| 1.0 | Manage Identity and Voting Access | UC01–UC05, UC12, UC21 |
| 2.0 | Manage Student Directory and Ballot | UC06–UC08 |
| 3.0 | Manage Election Lifecycle | UC09–UC11 |
| 4.0 | Process Ballot Submission | UC13–UC17 |
| 5.0 | Provide Results and Verification | UC18–UC20 |

### 1.3 Canonical data store register

Each D-number denotes a logical store. A logical store can contain several related physical tables; it does not imply that the tables have been merged. The same D-numbers, process names, and actor names apply throughout this report. ERD fields carry the corresponding D-number. The proposed schema changes physical structures while retaining these logical store meanings.

{{STORE_TABLE}}

`schema_migrations` is technical metadata within D4 and is omitted from business DFD flows. Solana account data is accessed through E5; it is not represented as a second copy of a local D-store.

### 1.4 Implemented operating rules

1. Email access requires explicit administrator activation. Eligibility depends on an active school record and its approved email. Registration requires a matching LRN, first name, last name, grade, and section; `given_name` is the technical field used for middle name.
2. New registration and email verification must finish before voting opens and are blocked during publication or opening. Published-but-pending email elections may still accept eligible verification; opening synchronizes the verified credential set with the chain.
3. Email confirmation links expire after 24 hours and are single-use. Emailed voting codes contain 32 uppercase hexadecimal characters; their raw values are not stored in `voting_credentials`. Existing legacy codes contain eight uppercase hexadecimal characters and remain stored as plaintext for the legacy workflow.
4. Credential resending rotates the login-code hash and invalidates its voter session. Existing unused credentials may be reissued after voting opens when permitted, but a started submission prevents rotation so its original recovery identity remains stable.
5. Publication locks ballot changes, CSV roster updates, and legacy token generation for that election. Manual addition to the student directory remains possible after publication; this does not automatically enroll the student in the published election.
6. Students choose one candidate or abstain for every position. The submission fingerprint fixes the original ballot for retries. Transaction batches cover fixed groups of up to six positions; abstentions produce no vote instruction.
7. Successful submission consumes the credential and saves participation and receipt records in a local transaction. Lost-response recovery can return an existing receipt. A pending or uncertain chain response must be reconciled before a resend.
8. An all-abstain ballot still consumes access and creates a receipt, with no chain voting transaction. Participation counts and per-position vote totals can therefore differ.
9. The program permits forward status transitions: pending to open or closed, then open to closed. A closed election cannot be reopened. Preparing a new election archives results, resets current student participation flags and voter sessions, creates a new election ID, selects email access, and leaves activation off. The roster and local ballot records are retained.
10. Public live result visibility depends on `PUBLIC_LIVE_RESULTS`; closed-election results are visible. Public receipt responses omit student identity and candidate selections. Receipt transaction references and backend credential mappings remain linkable evidence; the implementation does not establish cryptographic ballot secrecy or independent end-to-end verifiability.

Implementation references: [README](../../README.md), [student routes](../../server/src/routes/student.js), [voter routes](../../server/src/routes/voter.js), [administrator routes](../../server/src/routes/admin.js), [election lifecycle routes](../../server/src/routes/blockchain.js), and [voting program](../../chain/programs/voting-system/src/lib.rs).

## 2. DIAGRAMS TO PRODUCE

### 2.A SYSTEM FLOWCHART

The flowchart shows preparation by administrators, the email and legacy access paths, ballot validation and review, transaction recovery, receipt issuance, public queries, and operator imports. Rectangles are activities, diamonds are decisions, parallelograms are inputs/outputs, cylinders are stores, and rounded terminal nodes mark the start/end. The administrator's close step occurs when the voting period finishes; the chart summarizes different users' paths, not a single user executing every activity in sequence. Selection of open/close remains an administrator action rather than an automatic schedule.

{{SYSTEM_FLOWCHART}}

**Lucidchart steps:** Create a document, open Diagram as code, and paste only the content of this Mermaid block. Use a landscape page for the complete overview. A standalone copy is [01-system-flowchart.mmd](diagrams/01-system-flowchart.mmd).

### 2.B DATA FLOW DIAGRAMS

These are Gane–Sarson-style logical DFDs rendered through Mermaid flowcharts: external entities are rectangular nodes, numbered processes are rounded rectangles, and labeled cylinders stand in for data-store shapes. Mermaid has no native Gane–Sarson DFD stencil; to meet strict stencil requirements, recreate the same nodes and flows with Lucidchart's DFD library, replacing cylinders with open-ended stores and preserving every label. DFD arrows show data movement, not chronological execution or control decisions. Every data-flow label is a noun phrase.

#### 2.B.1 Level 0 context diagram

One process, **0 ANHS Vote**, exchanges information with all six external actors. Internal databases are deliberately absent. Repeated arrows to one actor represent different named information exchanges and keep the context precisely balanced with Level 1.

{{DFD_CONTEXT}}

**Lucidchart steps:** Paste [02-dfd-context.mmd](diagrams/02-dfd-context.mmd) into a new Diagram as code diagram. Keep the single system process in the center and the six actors around it. Preserve separate incoming and outgoing arrows.

#### 2.B.2 Level 1 decomposition

The five numbered processes share D1–D8. Data stores provide the handoff between modules; direct process-to-process flows are not needed in this logical decomposition. D5 groups credential, session, and rate-limit operations. D6 groups submission locks, participation markers, and transaction recovery.

{{DFD_LEVEL_1}}

**Lucidchart steps:** Paste [03-dfd-level-1.mmd](diagrams/03-dfd-level-1.mmd). Use a large landscape canvas; place identity and directory preparation on the left, election and voting in the middle, and results on the right. If laying out separate pages manually, repeat a store or actor with the same ID and name; a repeated symbol represents the same logical store or entity.

#### 2.B.3 Level 2 for 1.0 Manage Identity and Voting Access

Subprocesses authenticate administrators, validate student or credential eligibility, register accounts and confirmations, issue credentials/sessions/email, and return the permitted outcome. The chart covers alternate requests; it does not require administrator authentication before public student registration. Access-state changes and their history stay within this process. Mail failures update delivery status without reversing completed email verification.

{{DFD_1}}

**Lucidchart steps:** Paste [04-dfd-level-2-process-1.mmd](diagrams/04-dfd-level-2-process-1.mmd). Keep 1.1–1.5 within one page boundary; all E- and D-labeled nodes lie outside that decomposed process boundary.

#### 2.B.4 Level 2 for 2.0 Manage Student Directory and Ballot

Subprocesses enforce publication locks, inspect the directory, save validated student/pairing changes, validate and save positions/candidates, and return reports. Operator pairing imports include a dry-run report and approval tied to the original input and roster state. CSV validation and candidate eligibility remain application rules.

{{DFD_2}}

**Lucidchart steps:** Paste [05-dfd-level-2-process-2.mmd](diagrams/05-dfd-level-2-process-2.mmd). Keep E6 visible so the local pairing-import operation is not confused with a browser-only administrator function.

#### 2.B.5 Level 2 for 3.0 Manage Election Lifecycle

Subprocesses validate lifecycle preconditions, send setup/status instructions, reconcile publication with chain state, persist configuration/archive changes, and return an outcome. The recovery loop retains the same election ID, ballot map, and publication plan. Archiving requires a closed chain election and no running publication job. The current rollover handler does not explicitly reconcile pending student submissions; review those operationally before preparing another election.

{{DFD_3}}

**Lucidchart steps:** Paste [06-dfd-level-2-process-3.mmd](diagrams/06-dfd-level-2-process-3.mmd). Keep the 3.3-to-3.2 recovery flow and the D4 archive update; neither should be replaced with a new election publication on an uncertain response.

#### 2.B.6 Level 2 for 4.0 Process Ballot Submission

Subprocesses validate session/election/ballot state, claim or recover a submission, reconcile batches, finalize participation and receipts, and return the ballot or submission outcome. The completed-receipt path handles a lost response. The all-abstain branch reaches local finalization without a chain vote. Participation markers identify covered positions, not the selected candidates.

{{DFD_4}}

**Lucidchart steps:** Paste [07-dfd-level-2-process-4.mmd](diagrams/07-dfd-level-2-process-4.mmd). Keep the chain evidence, D6 recovery state, and D7 receipt paths visible as separate information flows.

#### 2.B.7 Level 2 for 5.0 Provide Results and Verification

Subprocesses classify the requester and visibility policy, retrieve local/chain election data, match receipts and check available evidence, and return the appropriate public or administrator response. Ledger checks compare counts and transaction status; they do not prove that each voter intended a particular selection.

{{DFD_5}}

**Lucidchart steps:** Paste [08-dfd-level-2-process-5.mmd](diagrams/08-dfd-level-2-process-5.mmd). Keep administrator and public output arrows separate because their permitted data differs.

#### 2.B.8 DFD balancing register

Every Level 1 external-entity flow appears verbatim in the context diagram after replacing its process endpoint with process 0. Every Level 2 diagram preserves all of its parent's external and store boundary flows, with exactly the same labels and directions. New arrows inside a Level 2 diagram connect only its subprocesses. The generator checks these tuples rather than only comparing flow counts.

{{DFD_BALANCE}}

The full mapping is [dfd-flow-register.csv](dfd-flow-register.csv). Each row records the parent process, endpoints, data label, and owning subprocess. Store-group contents are defined once in Section 1.3.

### 2.C USE CASE DIAGRAM

The use-case model assigns user goals to E1–E6. Mermaid does not provide native UML use-case syntax, so the following flowchart approximates UML with actor boxes, use-case ovals, and a system boundary. Solid undirected lines mean association. A dashed `include` arrow points from a base use case to required reused behavior; a dashed `extend` arrow points from conditional behavior to the base. Generalization points from Student Voter or Administrator / COMELEC to Public Visitor because both may perform the public interactions.

For strict UML presentation in Lucidchart, replace actor boxes with stick figures, change generalization arrowheads to hollow triangles, and label dashed relationships `«include»` and `«extend»`. These are notation substitutions only; actor IDs and use-case IDs remain the same. Authentication is a precondition of protected use cases, rather than an `include` requiring a new login on every action.

{{USE_CASES}}

#### 2.C.1 Use-case description table

| ID | Name | Actor | Preconditions | Main flow | Postconditions |
| --- | --- | --- | --- | --- | --- |
| UC01 | Authenticate Administrator | E1 | Existing administrator account. | Enter email/password; check bcrypt hash; issue administrator JWT. | Eight-hour administrator session token or generic login failure. |
| UC02 | Control Email Access | E1 | Authenticated administrator; valid lifecycle and access-policy preconditions. | Inspect access readiness; submit activation/deactivation request and reason; enforce gate; write event. | D4 activation state and D8 event reflect the accepted change. |
| UC03 | Register Student Account | E2; E4 supporting | Email mode active; registration window permitted; active school record with approved email; no existing account. | Enter matching school details and strong password; match approved record; save account/hash; send confirmation link. | Eligible matching input creates an unverified account and expiring confirmation; public acknowledgement avoids exposing roster matches. |
| UC04 | Verify Student Email | E2; E5 supporting | Valid unconsumed confirmation; permitted pre-opening window; continuing eligibility. | Hash token; check expiry; consume token; mark account verified; invoke UC05. | Verified account and election credential; failed mail delivery leaves verification recorded for a later resend. |
| UC05 | Issue Voting Credential | E1 for legacy; E2 through verification/resend; E4 for email | Eligible student; allowed policy; unused access; no conflicting started submission. | Generate legacy code or email credential; persist access record; produce ticket/PDF or send code. | Assigned legacy access or one email credential per student/election; transport status recorded for email. |
| UC06 | Manage Student Directory | E1 | Authenticated administrator; operation-specific publication restrictions. | Search/filter students; add a student, preview/upload eligible CSV updates, or change active status. | Valid directory updates saved or a validation/lock report returned; no implied student-delete feature. |
| UC07 | Import Approved Email Pairings | E6 | CLI access, reviewed pairings CSV, supported roster state, approved unchanged dry-run report, and fresh separate database backup. | Dry-run validation; examine conflicts and backup evidence; apply approved input/report hashes; save approved emails and audit attribution. | Approved pairings and D8 import audit saved, or validation prevents application. |
| UC08 | Manage Positions and Candidates | E1 | Authenticated administrator; ballot unpublished and unlocked. | Add positions; select eligible student candidates; validate duplicate/grade/name constraints; save ballot. | D3 contains the valid configured ballot; published ballot cannot be edited through this flow. |
| UC09 | Publish Election | E1; E5 supporting | Valid ballot, at least one eligible credential, configured funded authority wallet, pending election. | Freeze publication plan; create/check chain election and positions; register/check credential pseudonyms; verify counts and mapping. | Verified published pending election, or persisted incomplete plan for safe recovery. |
| UC10 | Open or Close Election | E1; E5 supporting | Published election; allowed forward transition; no conflicting lifecycle operation; email access active before email-mode opening. | Reconcile credentials before opening; send status instruction; confirm/synchronize local state. | Chain and local status progress to open or closed; closed election cannot reopen. |
| UC11 | Archive and Prepare New Election | E1; E5 supporting | Closed verified election; no running publication job. | Retrieve final tallies; save archive; reset sessions/current participation; allocate next ID and inactive email policy. | Historical results/receipts retained; new pending election prepared; roster and ballot retained. |
| UC12 | Open Voter Session | E2 | Correct election code; active eligible student; unused valid credential; election open; no unexpired conflicting voter session. | Validate code, access policy, and fresh election state; atomically claim a session and issue JWT. | Session tied to credential and election for up to two hours; concurrent login is refused until logout/expiry; code rotation invalidates its session. |
| UC13 | Review and Submit Ballot | E2 | Active voter session; correct published ballot; open election for new votes. | Read ballot; select a candidate or abstain per position; review; include UC14; claim original ballot; conditionally invoke UC15/UC16; include UC17 on completion. | One completed submission and receipt, or a pending/conflict outcome retaining recovery identity. |
| UC14 | Validate Ballot and Eligibility | E2 through UC13 | Submission request and current session. | Verify identity, session, election, publication map, all positions, and valid candidate references or abstentions. | Validated canonical ballot or rejected request before new chain voting. |
| UC15 | Record Selected Votes | E2 through UC13; E5 supporting | Validated submission with at least one candidate selection. | Submit fixed batches; persist prepared signatures; reconcile confirmations and vote-record evidence. | Applicable selected-vote batches confirmed or recoverable pending state. Extends UC13 only for selected votes. |
| UC16 | Recover Pending Submission | E2 through UC13 | Interrupted/uncertain original submission or lost completion response. | Reuse original ballot fingerprint; inspect saved batches/chain status; resume safe work or return the existing receipt. | Same submission progresses without knowingly duplicating confirmed instructions; uncertain evidence can require operator investigation. |
| UC17 | Issue Receipt | E2 through UC13 | Applicable batches confirmed, or valid all-abstain ballot while voting is open. | Atomically consume credential, update participation, complete submission, and save receipt plus available signatures. | Receipt with no stored candidate selections; all-abstain receipt has no chain voting signature. |
| UC18 | View Election Information and Results | E3; E1/E2 inherited; E5 supporting | Public endpoint available; configured visibility rules. | Request status/results; read configuration and chain tallies; hide live counts when policy requires. | Permitted election information/results or a bounded service error. |
| UC19 | Verify Receipt | E3; E1/E2 inherited | Receipt code supplied. | Normalize/validate code; find receipt and transaction references; return public receipt fields. | Valid/invalid lookup result without student identity or selected candidates; not a proof of voter intent. |
| UC20 | Verify Ledger Consistency | E1; E5 supporting | Authenticated administrator; local receipt/credential data; chain reads when published. | Compare token, usage, receipt, and position counts; inspect signature status; classify findings. | PASS/FAIL/WARNING/N/A findings and consistency flag; missing signature history remains a warning. |
| UC21 | Resend Confirmation or Voting Code | E2; E4 supporting | Matching account/password, rate-limit allowance, valid account/credential state and window for requested operation. | Authenticate input; replace applicable confirmation or rotate unused code; send mail; return generic acknowledgement. | New confirmation or current credential code issued when permitted; prior credential session invalidated on code rotation. |

**Lucidchart steps:** Paste [09-use-cases.mmd](diagrams/09-use-cases.mmd) into Diagram as code. For a conventional UML submission, recreate it with the UML Use Case library using the relationship directions above. The diagram includes all use-case table IDs; helper cases UC14–UC17 represent behavior reached through UC13.

### 2.D ENTITY RELATIONSHIP DIAGRAM

#### 2.D.1 Implemented database model

The physical ERD contains every application table produced by the current schema initializer and SQL migrations 001–003. It includes both access modes and technical migration metadata. PK denotes primary key, FK denotes declared foreign key, and UK denotes a single-column unique constraint. Composite PK membership appears on each participating field; additional composite/partial unique rules are listed below and in the SQL.

Cardinality uses Mermaid crow's-foot notation: `||` means exactly one, `o|` or `|o` means zero or one depending on endpoint direction, and `o{` means zero or many. For example, a student has zero or one account, an account has zero or many confirmations, and a position has zero or many candidates. The ERD shows declared foreign keys only; an integer named `election_id` does not create an FK automatically.

{{ERD_IMPLEMENTED}}

Key constraints and interpretation:

- `student_accounts.student_id` is UNIQUE: Students to Student Accounts is 1:0..1. Account email and LRN are independent unique lookup values.
- `voter_sessions.token_id` and `credential_sessions.token_id` are each PK/FK: an access record has at most one current persisted voter session.
- `voting_credentials(student_id, election_id)` is UNIQUE. Its code hash and chain hash are individually UNIQUE.
- `vote_submissions(student_id, election_id)` is a composite PK. `vote_participation(student_id, election_id, position_id)` is a composite PK, with a composite FK to the submission and a separate FK to the position. It resolves submissions-to-positions M:N without storing a selected candidate.
- Batch PKs are `(election_id, token_id, batch_index)` within each access mode. `receipt_transactions(receipt_id, signature)` is a composite PK, resolving receipt-to-transaction associations without a repeating list of signatures.
- Partial unique indexes require non-NULL `students.approved_email` values to be unique and allow at most one candidate record per non-NULL student. Nullable legacy candidate/student associations remain possible.
- `receipts(election_id, token_hash)` is a unique index. SQLite permits multiple NULL election IDs, so older unassigned receipts cannot be treated as reliably election-linked.
- Most implemented `election_id` columns have no declared FK to a live election entity because current election metadata is held in key/value `settings`; `election_archive` contains only archived elections. Do not draw an invented FK from these fields to `election_archive`.
- `vote_submissions.credential_key` is an application-level `mode:id` reference, not a declared FK. Its privacy and consistency implications remain application concerns.

The implementation retains candidate name/grade/section copies, token grade copies, current-election participation summaries, the first receipt signature, and nested JSON snapshots/maps. These are compatibility or snapshot choices. The complete implemented schema must not be represented as fully normalized 3NF.

#### 2.D.2 Proposed normalized 3NF model

This design preserves D1–D8 and the five business processes, while making school sections, election history, publication ordering, unified credentials, and receipt transaction associations relational. It requires application changes and a reviewed data migration before adoption.

{{ERD_NORMALIZED}}

Normalization decisions:

| Normal form | Applied design decision |
| --- | --- |
| 1NF | Each column holds one value. Positions, candidates, transaction signatures, participation, and archived candidate tallies are rows instead of nested JSON arrays or comma-separated values. |
| 2NF | Attributes in junction tables depend on the whole key. For example, `submission_batches` state/signature describe one `(submission_id, batch_index)` and participation has no non-key descriptive attributes. |
| 3NF | Candidate name and section are obtained through the student reference; grade is obtained through `school_sections`. Current/historical election metadata belongs to `elections`. Session election identity is derived through its credential, and submission student/election identity is derived through its unique credential. The first receipt signature and per-student current voting flags are derived rather than duplicated. |
| M:N resolution | Students and elections are joined by `voting_credentials`; submissions and positions by `vote_participation`; receipts and transaction evidence by `receipt_transactions`. No direct unresolved M:N edge remains. |
| Historical results | Preserve election-specific positions/candidates and store one archived tally per candidate in `archived_results`. Published chain order belongs to `published_positions` and `published_candidates`, while `registered_credentials` records the publication credential set. |
| Credential compatibility | A unified `voting_credentials` identity supports sessions and submissions. Optional plaintext printed-code compatibility lives in `legacy_codes` rather than duplicating entire access/session/batch structures. Email code hashes and chain pseudonyms remain separate. |
| Receipt identity | Receipts keep a pseudonymous token hash and election ID, with no student FK added to the receipt table. Backend credentials, batches, and signatures can still permit correlation; this is not a secrecy guarantee. |

The proposed DDL enforces PK/FK integrity, one credential per student/election, one account per student, one submission per credential, and valid state values. Cross-row business rules still require application validation or triggers: one candidacy per student/election across different positions; same-election credentials, participation positions, and receipt transactions; unique chain indices within their owning election/position; grade-representative eligibility; publication locks; and forward-only election transitions. These are not implied by the existence of an FK. Lowercase/case-normalized email uniqueness also requires consistent normalization or a DBMS-specific case-insensitive index. Surrogate keys and 3NF do not by themselves enforce these rules.

Historical student names can change in the proposed live directory. If exact ballot-name history must be available without chain reads, add explicitly versioned student identity records and point election candidacies to a version; do not silently reintroduce live-name copies while claiming they are normalized identity facts. Reconcile legacy candidate rows without a student identity before adopting the required candidate FK. Legacy receipts without a reliable election ID must remain in a separate compatibility archive until their election can be established; they cannot be silently loaded into the proposed required election FK. The proposed DDL is a schema design, not an automatic conversion of those records.

#### 2.D.3 SQL CREATE TABLE statements for the implemented model

Dialect: SQLite. This schema-only snapshot is generated from a fresh in-memory migration run and includes explicit indexes. It contains no school data, credentials, secrets, or applied-migration rows. Use [implemented-schema.sqlite.sql](implemented-schema.sqlite.sql) only in a disposable modeling database. For an application installation, use the supported explicit migration command in the README instead.

{{SQL_IMPLEMENTED}}

#### 2.D.4 SQL CREATE TABLE statements for the proposed 3NF model

The proposed [normalized-design.sql](normalized-design.sql) uses types/constraints accepted by SQLite and PostgreSQL for modeling. Identifiers are application-assigned; times are UTC Unix milliseconds. PostgreSQL honors declared character sizes; SQLite requires application/check constraints to enforce length. The current backend uses SQLite and does not use these new table definitions.

{{SQL_NORMALIZED}}

#### 2.D.5 Lucidchart ERD creation and import

1. For direct diagram creation, open Diagram as code and paste either [10-erd-implemented.mmd](diagrams/10-erd-implemented.mmd) or [11-erd-normalized-proposal.mmd](diagrams/11-erd-normalized-proposal.mmd), one at a time.
2. For SQL-based ERD import, create an empty modeling database. Run the proposed standard-type DDL in PostgreSQL, or adapt a copy of the implemented SQLite DDL to a DBMS offered by your Lucidchart importer. Preserve each PK, FK, composite key, nullability rule, and index; do not change the running application's database engine for diagramming.
3. In Lucidchart use **Create from data → Entity relationship (ERD) → Import from SQL database**, select that DBMS, copy Lucidchart's metadata query, and run it against the modeling database. Import its query-result file/text and place the tables on the canvas. Raw `CREATE TABLE` statements are not the metadata-result file used by this workflow. SQLite may not appear among supported import DBMS choices; the supplied Mermaid ERD is the direct route for the exact implemented model. [Lucid ERD import instructions](https://help.lucid.co/hc/en-us/articles/16471565238292-Create-an-Entity-Relationship-Diagram-in-Lucidchart)

### 2.E GANTT CHART

The schedule is an assumed SDLC baseline, not evidence of actual completion. Calendar days include weekends. Start and end dates in the table/CSV are inclusive; duration equals end minus start plus one. Mermaid uses start plus duration, with the bar ending at the following midnight. Every task after T01 has a finish-to-start dependency. Owner names denote roles and may be fulfilled by one person.

#### 2.E.1 Task table

{{SCHEDULE_TABLE}}

#### 2.E.2 Mermaid Gantt code

{{GANTT}}

#### 2.E.3 Importable schedule CSV

Save this as UTF-8 CSV, or use [project-schedule.csv](project-schedule.csv). The Dependencies column uses task IDs; multiple predecessors would be separated by semicolons. This is task data for Lucidchart data linking/manual layout. It is not a claimed automatic CSV-to-Gantt import format.

{{SCHEDULE_CSV}}

**Lucidchart steps:** For automatic chart generation, paste [12-project-gantt.mmd](diagrams/12-project-gantt.mmd) into Diagram as code. To import the CSV dataset, use Data linking → Import data → CSV where available, then attach rows to task shapes and map the dates manually. CSV data linking requires an eligible plan and does not automatically construct a Gantt timeline; use Mermaid for the generated chart. [Lucid data-linking instructions](https://help.lucid.co/hc/en-us/articles/16493391394068-Link-data-to-a-Lucidchart-document)

## 3. SOFTWARE DEVELOPMENT

### 3.1 Development methodology

**Agile with iterative prototyping** is the assumed methodology for this documentation. The repository shows successive access-account migrations, a later access-activation migration, pairing-import work, modular interfaces, and regression tests. That supports describing incremental technical development, but it does not prove formal Scrum ceremonies, sprint lengths, interviews, or a historically adopted methodology.

This approach fits an election system because eligibility rules, candidate restrictions, access delivery, publication locking, and recovery behavior can be refined through small working increments. A suitable cycle is: select a requirement, design its data/API/UI behavior, implement it, run focused regression checks, demonstrate it to school representatives, and revise the next increment. School acceptance demonstrations in this cycle are proposed activities unless supported by separate project records.

### 3.2 SDLC phases and project work

| Phase | Purpose | Implemented artifacts or current evidence | Planning activities and outputs to retain |
| --- | --- | --- | --- |
| Planning | Define the school election problem, scope, resources, and risks. | README identifies ANHS Vote, its modules, runtime requirements, and deployment/transfer constraints. | Assumed scope statement, staffing roles, 137-day baseline, dependency plan, and risks covering identity, duplicate voting, mail, RPC availability, and persistent storage. |
| Analysis | Specify actors, data sources, eligibility, workflows, and failure cases. | School roster validation, approved-email matching, account verification, lifecycle gates, public visibility, and retry rules are encoded in backend modules. | This report's actor/process/store register, balanced DFDs, use-case descriptions, acceptance criteria, and data dictionary. Requirements workshop/interview completion is not asserted. |
| Design | Define interfaces, APIs, persistence, and the chain boundary. | Active React routes, Express API separation, SQLite tables/migrations, prepared transaction recovery, and Anchor interface/program source. | Implemented architecture/ERD and the separately proposed 3NF model; review publication, recovery, and receipt privacy before changing the design. |
| Development | Implement coherent increments of functionality. | Administrator portal, directory import, candidate rules, legacy PDF tickets, account verification, emailed credentials, activation audit, election control, voting, receipts, public results, and ledger checks exist in source. | Reviewable code changes and migration instructions; keep source, IDL, supported database schema, and deployment package aligned. |
| Testing | Detect rule violations, regressions, and unsafe recovery behavior. | Node tests cover CSV parsing, student access, pairing imports, migration preservation, mail, chain interaction, RPC handling, startup, password reset, and integration; frontend tests cover token PDF output. Server tests use isolated test data and mocked chain calls. | Run the supplied checks; add controlled real-service SMTP/Devnet verification and school user acceptance. Mocked chain tests do not prove the current deployed program or hosted mail configuration works. |
| Deployment | Deliver a controlled installation with durable records. | Dockerfile, DockHosting launcher, alwaysdata launcher, explicit migration, backup, diagnostics, and Windows transfer guides are provided. | Build frontend; back up/restore consistent data; set private runtime configuration; apply supported migrations; verify persistence and read-only health/chain state; conduct a controlled pilot. Current hosted release state is unverified. |
| Maintenance | Keep access, data, and operations reliable after handover. | Access/import audit tables, explicit migrations, backup utility, diagnostics, rate limits, retained receipts/archives, and recovery handling. | Monitor service/mail/RPC health, review failed deliveries and audit findings, test restore procedures on a copy, patch defects, and maintain operator instructions. Maintenance continues after the assumed project end. |

### 3.3 Verification commands and acceptance criteria

Run these from the repository root. They are the project's available validation commands, not a claim that all commands were executed while writing this report.

```powershell
npm --prefix server test
npm --prefix web test
npm --prefix web run build
npm --prefix server run diagnose
```

`npm test` at the root runs server tests and the frontend build; it does **not** run `web`'s token-PDF test suite. The diagnose command reads the configured live RPC/program/election state without sending voting transactions; it requires private runtime configuration and was not used as part of documentation generation.

| Acceptance area | Required observable outcome |
| --- | --- |
| Identity and eligibility | Only matching eligible approved-email records can complete email registration; inactive or mismatched records cannot obtain valid voting access; public acknowledgements do not reveal individual roster membership. |
| Access activation | New email election remains inactive until administrator activation, with the activation event recorded. Existing election policy survives migration. |
| Election consistency | Publication checks local ballot order, registered credentials, and chain state; opening does not proceed while publication or credential synchronization is unresolved. |
| Voting and recovery | Candidate IDs belong to the selected position; one completed submission per student/election; retry uses original selections; confirmed batches are not blindly resent after an uncertain response. |
| Abstentions and receipts | Mixed and all-abstain ballots complete according to rules; every completed submission has a receipt; no candidate selections are added to the receipt payload. |
| Result visibility | Live counts obey policy; closed results are viewable; administrator consistency checks distinguish a failed transaction from unavailable signature history. |
| Persistence | Restart/redeploy retains the database, election identity, receipt references, wallet, and required secrets; backup/restore is rehearsed on an isolated copy. |
| Performance | Measure realistic concurrent voting and RPC/mail latency before setting a capacity target; this repository review does not establish a supported voter count or service-level objective. |

## 4. SOFTWARE USED

Versions below are from repository lockfiles/configuration or the current workstation where stated; they are not claims about the latest available releases. Rationale describes each tool's technical fit, not an independently recorded historical purchasing decision. Tools whose actual use is unconfirmed are explicitly labeled.

| Software/Tool Name | Version | Category | Purpose in this project | Why it was chosen |
| --- | --- | --- | --- | --- |
| JavaScript | ECMAScript; no separate compiler release pinned | Programming language | Backend logic, browser logic, and frontend build configuration. | One language across the web/API portions. |
| TypeScript | `^5.7.3` declared in the chain development manifest; exact installed version unconfirmed | Programming language / optional test tooling | Anchor deployment/test scripts in `chain/`; not the active frontend language. | Types support the existing chain development test scaffolding. |
| HTML and CSS | Web platform standards; no release pinned | Markup and styling | Render and style voter/admin pages and printable tickets. | Native browser presentation with responsive layouts. |
| Node.js | 24 required; current workstation v24.11.0 | Runtime/server | Run Express, built-in SQLite, command-line utilities, and Node tests. | Supports the project's JavaScript runtime and `node:sqlite` dependency. |
| npm | Supplied with Node; exact release not recorded | Package management | Reproduce dependency installation with lockfiles and run scripts. | `npm ci` aligns installations with committed lockfiles. |
| React / React DOM | 19.3.0, locked in `web` | UI framework | Active browser interface, forms, voting flow, and administrator screens. | Component/state model suits interactive election screens. |
| React Router DOM | 7.18.4 | Client routing | Public, student, voter, and administrator routes. | Supports direct route navigation and guarded administrator screens. |
| Vite / React plugin | 8.3.2 / 6.1.2 | Build/development tooling | Local development server and frontend production build. | Existing build pipeline packages the React application for server hosting. |
| Express | 5.2.1 | Backend framework | HTTP API, validation boundaries, static production frontend, error handling. | Modular routes and middleware organize school election operations. |
| SQLite through `node:sqlite` | SQLite 3.50.4 in current Node runtime; no independent DB package | Database | Operational students, accounts, credentials, submission recovery, receipts, and archives. | Embedded durable database suitable for the current single-writer deployment model. |
| bcryptjs | 3.0.3 | Authentication/security | Administrator and student password hashing. | Established adaptive password-hash API already integrated in the project. |
| jsonwebtoken | 9.0.3 | Authentication/security | Administrator and voter session tokens. | Carries signed role, election, and session claims checked by middleware. |
| Node crypto | Built into Node 24 | Cryptography utility | Random codes, HMAC fingerprints, token hashes, and pairing-file digests. | Runtime primitives avoid a separate crypto package for these functions. |
| Nodemailer | 10.6.0 | Email integration | Send confirmation links and election voting codes. | Supports configured production SMTP and a local development mail catcher. |
| SMTP service / local catcher | Provider-specific; unconfirmed | External service / test utility | Deliver production email or receive development email at the configured catcher. | Separates mail transport from identity and credential logic. |
| csv-parse | 7.0.3 | Data import | Parse student and approved-email pairing files. | Structured parsing and validation support school roster workflows. |
| jsPDF | 4.2.1 | PDF generation | Download legacy token tickets as PDF. | Generates printable tickets in the browser. |
| dotenv | 18.0.5 | Configuration | Load private environment settings for supported local workflows. | Matches the project's environment-based runtime setup. |
| Anchor JavaScript client | `@anchor-lang/core` 1.2.0 | Blockchain integration | Construct/read program accounts and send instructions through the backend. | Uses the committed voting program IDL. |
| Solana web3.js | 1.99.0, transitive lockfile entry | Blockchain client | RPC, account keys, transaction construction and confirmation. | Chain transport used by the Anchor-based integration. |
| Rust | 1.89.0 declared toolchain; edition 2021 | Programming language/toolchain | Voting-program source in `chain/programs/voting-system`. | Supports the existing Solana program implementation. |
| Anchor Rust library | `anchor-lang` 1.1.2 | Smart-contract framework | Program instructions, account validation, and persistent chain state. | Existing account/instruction structure is written with Anchor. Rust library and JavaScript client versions are separate dependencies. |
| Anchor CLI / Solana CLI | Exact installed versions unconfirmed | Optional chain development tools | Rebuild/deploy/test program source when explicitly undertaking chain development. | Needed for program development, not to run the existing web/API with its committed IDL. |
| Solana Devnet RPC | Configured network; no application version | External ledger/service | Election accounts, pseudonymous credential records, selected votes, tallies, and signatures. | Existing development/test integration. Production persistence and election assurance require separate design review; Devnet is not a permanent production archive. |
| Node test runner | Built into Node 24 | Automated testing | Backend unit/integration tests and frontend PDF unit tests. | Available in the required runtime; no separate Jest framework is present. |
| Browser developer tools | Browser-dependent; unconfirmed version | Manual testing/debugging | Inspect requests, console, responsive layout, and user workflows. | Standard interactive browser diagnostics. |
| Git | 2.56.0.windows.2 observed | Version control | Track source, migration, deployment, and documentation changes. | Supports reviewable history and reproducible source transfer. |
| GitHub | Hosted service; repository workflow documented | Source hosting | Clone/pull source for supported deployment and transfer workflows. | Existing documentation references GitHub distribution; private runtime data remains outside source control. |
| IDE/code editor | Current IDE integration observed; product/version unconfirmed | Development environment | Edit frontend/backend/SQL and review diagnostics. VS Code is a suitable assumed example, not a verified installed tool. | Integrates editing, terminal commands, and Git workflows. |
| Lucidchart | Hosted service; account version not pinned | Diagramming/documentation | Target for Mermaid diagrams, ERD metadata import, and schedule data. | Requested diagramming destination with text-based source artifacts. |
| Figma | Not evidenced; optional, no version claimed | Optional UI design | Could support future wireframes or usability review. | Not required by the implemented build; include only if the project team confirms its use. |
| Docker / Node Debian image | `node:24-bookworm-slim`; Docker engine version unconfirmed | Packaging/server environment | Multi-stage frontend build and persistent-volume production image. | Existing Dockerfile packages the web/API with Node 24. |
| alwaysdata / DockHosting | Managed services; account/plan and live release unconfirmed | Hosting alternatives | Documented Node account hosting or Docker hosting with persistent storage. | Existing launchers enforce deployment-specific storage requirements. |
| Windows 11 Pro | 10.0.26300 observed | Development operating system | Current local development workstation and PowerShell environment. | Actual environment supports the project's local Node/Git workflow. |
| Debian Bookworm | Container base label in Dockerfile | Optional server operating system | Linux userspace for the documented Docker deployment. | Supplied by the existing Node container base. |

Local version sources: [server lockfile](../../server/package-lock.json), [web lockfile](../../web/package-lock.json), [Rust toolchain](../../chain/rust-toolchain.toml), [program Cargo manifest](../../chain/programs/voting-system/Cargo.toml), and [Dockerfile](../../Dockerfile). Current-workstation observations are a documentation snapshot and may differ from a hosted runtime.

Solana's documentation identifies Devnet as a testing network and notes that its ledger may reset. Maintain durable local archives/backups and treat the present chain integration as a development/prototype deployment. [Solana clusters](https://solana.com/docs/references/clusters)

## 5. HARDWARE USED

The first row records the workstation observed during documentation. Other rows are assumed deployment baselines or conditional equipment, not an inventory of hardware already purchased. Actual server sizing and client quantities depend on a measured voting load and the school's voting arrangements. Storage figures below use vendor-style GB for drive capacity and approximately 8 GiB for installed memory.

| Hardware | Specifications (CPU, RAM, storage, OS) | Quantity | Purpose (development / server / end-user / peripheral) |
| --- | --- | --- | --- |
| Development workstation, observed | Intel Core i5-8250U at nominal 1.60 GHz, 4 cores/8 logical processors; 7.9 GiB usable RAM; SK hynix SH920 256 GB drive; Windows 11 Pro 10.0.26300. Chassis type not established. | 1 observed | Development: source editing, Node services, builds, tests, diagrams, and local demonstrations. |
| Hosted application instance, assumed starting capacity | 2 virtual CPU cores, 2–4 GB RAM, 10 GB persistent storage allocation, compatible Node 24 Linux runtime. Keep one writable app instance; measure workload before adopting this as a capacity commitment. | 1 logical instance | Server: serve web/API and SQLite; connect to SMTP and Solana RPC. Managed hosting may conceal exact physical CPU/OS details. |
| Optional local school server | A separate 4-core PC, 8 GB RAM, 256 GB SSD, supported Windows or Linux with Node 24; browser-accessible LAN address and durable backups. | 0 if hosted; 1 if local | Server alternative. LAN-only client access still requires server internet connectivity for SMTP and Solana. |
| Student/admin desktop or laptop, assumed | Modern dual-core CPU, 4 GB RAM, free browser cache space, maintained browser on supported Windows/Linux/macOS; display/keyboard/pointer. | 1 administrator device; student count according to lab capacity | End-user: registration, voting, public status, and administrator tasks. Existing school computers can be evaluated for reuse. |
| Student smartphone/tablet, optional | Current supported Android/iOS browser; approximately 3 GB RAM as a planning baseline; sufficient free browser storage; Wi-Fi/mobile data. | Up to participating voters using personal devices | End-user: responsive registration/voting/receipt pages; no student wallet hardware is required. |
| Network router / firewall | Reliable broadband uplink; Ethernet and managed Wi-Fi as required; router OS/firmware maintained; CPU/RAM/storage vendor-managed. | 1 per voting site, assumed | Network: connect voter devices and hosted services; enforce school network policy. No specific Mbps/concurrency claim is established. |
| Wi-Fi access point / Ethernet switch | Wi-Fi 5/6 access point and gigabit Ethernet switch as appropriate; size for measured concurrent devices; embedded firmware. | At least 1 where a lab/site needs it; expand after a coverage survey | Network: provide local connectivity and coverage. |
| Backup storage, assumed | Encrypted external storage or private managed backup destination with capacity for several consistent database backups and private configuration; OS-independent. | 1 independent destination | Peripheral/operations: recover SQLite data, required configuration, and wallet material under controlled access. |
| UPS, conditional | Capacity matched to a local server/router's measured power draw; embedded controller; no general OS requirement. | 1 for a local server site, optional for cloud-only operation | Peripheral: reduce abrupt power interruption for local hosting/network equipment. |
| A4 printer, optional legacy workflow | A4-capable printer; standard driver; CPU/RAM/storage embedded/vendor-specific. | 0–1 shared printer | Peripheral: print legacy code tickets; emailed voting access does not require printing. |
| Barcode scanner, biometric sensor, IoT sensor | Not required; no corresponding device integration implemented. | 0 | Outside present scope. Voting access is entered through the web interface. |

The school's client-device count, hosting allocation, bandwidth, printer ownership, and UPS availability remain assumptions. A printer is not an input device for collecting votes, and no scanner/sensor is implied by blockchain integration.

## 6. DATA

### 6.1 Data sources, classification, collection, and storage

Primary/secondary classification is from the application project's perspective: direct user responses and generated operational records are primary; supplied school records and retrieved external ledger records are secondary inputs. Structured/unstructured describes representation; quantitative/qualitative describes meaning. An identifier containing digits is qualitative/nominal data, not a measurement.

| Data Name | Source | Type of Data | Format | Collection Method | Where Stored |
| --- | --- | --- | --- | --- | --- |
| Administrator identity | Initial private configuration or operator-managed administrator record | Primary; structured; qualitative identifiers and authentication data | Email string, bcrypt hash | Controlled initialization/reset and administrator login | D1 `admins`; private initialization values outside source control |
| Student school identity | School roster supplied by Administrator / COMELEC | Secondary; structured; qualitative identity and enrollment categories | CSV/text fields: LRN, names, grade, section, sex, active flag | Validated manual entry or previewed CSV import | D2 `students` |
| Approved student-email pairings | School-approved roster or reviewed operator CSV | Secondary; structured; qualitative identity/contact mapping | LRN/email CSV; normalized email string | Validated student input/import or approved pairing-import CLI | D2 `students.approved_email`; import audit in D8 |
| Student registration details | Student Voter | Primary; structured; qualitative identity and authentication input | JSON input; bcrypt hash after validation | Registration form matched against approved school records | D2 `student_accounts`; matching identity remains in `students` |
| Email confirmation | System-generated random token and student's confirmation action | Primary; structured; qualitative token/status and quantitative times | 64-character token digest, UTC millisecond times | Cryptographic generation, outbound link, confirmation request | D2 `email_confirmations`; raw link token only in mail/request |
| Position definitions | Administrator / COMELEC | Primary; structured; qualitative office names and quantitative ordering | JSON/form input, integer IDs | Validated position form | D3 `positions`; frozen published account data in E5 |
| Candidate identity and ballot metadata | School roster plus administrator-approved candidacy | Mixed secondary roster and primary candidacy data; structured; qualitative | Student reference, name snapshot, partylist, grade/section, image URL | Eligible student selection and ballot setup form | D3 `candidates`; published candidate names/order in E5 |
| Candidate photo reference | Administrator-supplied image URL / external image host | Primary reference; structured URL; image itself unstructured qualitative visual data | URL string; externally hosted image bytes | Candidate form records the reference; backend stores a trimmed string and is not a candidate-image upload repository | D3 `candidates.photo_url`; actual image at its referenced host |
| Election metadata and access policy | Administrator / COMELEC and system lifecycle | Primary; structured logical data; qualitative text/status and quantitative identifiers/times | Key/value strings, selected JSON runtime maps | Settings form, activation action, publication/open/close/archive operations | D4 `settings`; historical metadata in `election_archive` |
| Legacy printed voting access | System, assigned to eligible student | Primary; structured; qualitative security identifier plus quantitative use time | 8-character uppercase hex code and usage flag | Secure random generation; PDF download/printing for distribution | D5 `voting_tokens`; downloaded PDF outside database |
| Emailed voting access | System after eligible verified account action | Primary; structured; qualitative pseudonyms/status and quantitative times | 32-character emailed code; 64-character HMAC and independent chain hash in DB | Secure generation and SMTP send; code entry by student | D5 `voting_credentials`; raw code in recipient email, not stored in that table |
| Voter sessions and rate limits | System and incoming requests | Primary; structured; qualitative session IDs and quantitative counts/expiry | Opaque session identifier, signed JWT, numeric expiry, attempt counter | Code login, session replacement/logout, rate-limit middleware | D5 session tables and `rate_limits`; JWT in browser authentication state |
| Ballot selections / abstentions | Student Voter | Primary; structured; qualitative nominal choices | JSON mapping position ID to candidate ID or NULL | Ballot selection, review, confirmation | Raw selections in request/process memory; selected vote instructions in E5; no plaintext selection table in SQLite |
| Submission/recovery record | System from validated ballot and chain responses | Primary generated records; structured; qualitative fingerprints/states and quantitative lease/block fields | HMAC ballot fingerprint, composite keys, batch signatures | Submission claim, prepared transaction callback, confirmation/retry reconciliation | D6 submission/participation/batch tables |
| Blockchain election/tally data | Solana RPC / voting program | Secondary external input to reporting; structured; quantitative counts and qualitative references | Account records, integer candidate counts, base58 keys/signatures | RPC reads and transaction status queries | E5; transient server snapshot cache; archived JSON snapshot in D4 |
| Receipt and transaction references | System from completed submission | Primary; structured; qualitative receipt/pseudonym/signature with quantitative time | 12-character receipt code, token hash, transaction rows | Atomic local completion after confirmed applicable batches or all-abstain completion | D7 `receipts`, `receipt_transactions` |
| Access activation audit | Administrator action or system migration/new-election action | Primary; structured; qualitative reason/source and quantitative timestamps | Boolean flag, actor reference, text reason, UTC milliseconds | Accepted activation change, migration, or new-election preparation | D8 `access_events` |
| Pairing import audit | Operator import utility | Primary; structured; qualitative attribution/digests and quantitative row counts | SHA-256 hashes, counts, actor string, UTC milliseconds | Approved import transaction | D8 `pairing_imports` |
| Schema version metadata | Explicit migration utility | Primary; structured; qualitative version identifier and quantitative application time | SQL filename and UTC datetime text | Successful migration commit | D4 `schema_migrations` |

Email transport carries private confirmation/code messages. Do not classify it as a local student or vote database. Candidate selections are present in chain instructions and transaction evidence; their omission from local receipt fields does not make the entire system unlinkable. Registration input, approved school data, and operational logs need an agreed school retention/access policy; no jurisdiction-specific legal claim is made here.

### 6.2 Data dictionary for the implemented database

This dictionary includes all implemented tables, not only the core tables. SQLite declares TEXT/INTEGER storage types rather than fixed `VARCHAR` field lengths. Sizes marked as application limits are validation/encoding rules, not SQL-enforced lengths. SQL constraints and indexes in Section 2.D.3 are authoritative. A nullable FK denotes zero-or-one parent; an integer `election_id` without an FK is explicitly identified below.

Time formats are mixed in the current implementation: most student-account/email-credential/audit/lease fields use UTC Unix milliseconds; SQLite `datetime('now')` values are UTC text without an explicit zone suffix. Session expiration units follow their respective session-table code. The raw `given_name` column is presented as middle name in the UI.

{{DICTIONARY_IMPLEMENTED}}

### 6.3 Data dictionary for the proposed 3NF database

These are proposed fields, not evidence that a second database is installed. All integer time fields in the proposal use UTC Unix milliseconds. Proposed `VARCHAR(n)` and `CHAR(n)` sizes are design limits. The SQL remains the complete definition of composite uniqueness, FKs, enumerated states, and checks. Renamed/restructured references are described as proposed identifiers; current `mode:id` credential strings are replaced by actual credential foreign keys.

{{DICTIONARY_NORMALIZED}}

## 7. OUTPUT RULES AND IMPORT GUIDE

### 7.1 Numbering and consistency rules

| Artifact | Naming rule |
| --- | --- |
| System | Always ANHS Vote. |
| External actors | E1 Administrator / COMELEC; E2 Student Voter; E3 Public Visitor; E4 Email Service; E5 Solana Devnet; E6 System Operator. |
| Processes | 0 for context; 1.0–5.0 for Level 1; 1.1–1.5, 2.1–2.5, 3.1–3.5, 4.1–4.5, and 5.1–5.4 for Level 2. |
| Stores | D1–D8, with the single logical-name/table mapping in Section 1.3. |
| Use cases | UC01–UC21, mapped to Level 1 process groups in Section 1.2. |
| Entities | Exact physical SQL table names in each corresponding ERD and dictionary; proposed-model changes explicitly labeled. |
| Schedule | T01–T16 with the same IDs, dates, duration convention, dependencies, and owners in table, Mermaid, and CSV. |

### 7.2 Deliverable files

| File | Contents |
| --- | --- |
| `ANHS_Vote_System_Documentation.md` | Complete report with all seven numbered sections, explanations, Mermaid, SQL, CSV, and assumptions. |
| `diagrams/01-system-flowchart.mmd` | System flowchart. |
| `diagrams/02-dfd-context.mmd` | Balanced context DFD. |
| `diagrams/03-dfd-level-1.mmd` | Five-process Level 1 DFD. |
| `diagrams/04-dfd-level-2-process-1.mmd` through `08-dfd-level-2-process-5.mmd` | All five Level 2 process decompositions. |
| `diagrams/09-use-cases.mmd` | Use-case diagram approximation with relationships. |
| `diagrams/10-erd-implemented.mmd` | Current schema with declared FKs and field-level store IDs. |
| `diagrams/11-erd-normalized-proposal.mmd` | Proposed 3NF schema with declared FKs and field-level store IDs. |
| `diagrams/12-project-gantt.mmd` | Assumed SDLC schedule. |
| `implemented-schema.sqlite.sql` | Schema-only snapshot of the implemented migrated SQLite design. |
| `normalized-design.sql` | Proposed 3NF table definitions for an empty modeling database. |
| `project-schedule.csv` | Schedule data, matching the Gantt/table. |
| `dfd-flow-register.csv` | Every parent boundary flow and the corresponding Level 2 endpoint. |
| `validation-summary.json` | Structural checks and counts from report generation. |
| `mermaid-validation.json` | Mermaid parser version and per-diagram syntax results from optional validation. |
| `source/build-docs.cjs`, `source/documentation.template.md` | Reproducible report sources; generator uses only in-memory databases. |

### 7.3 Lucidchart recreation workflow

1. **All Mermaid diagrams:** Open a Lucidchart document and locate Diagram as code through the canvas search/tool panel, or use the Insert/menu entry when available in your editor. Select New diagram, paste one block without its Markdown fences, and generate it. Mermaid diagrams are edited through their code panel. The documented feature supports Flowchart, Entity Relationship, and Gantt; it is available on specified paid plans. [Lucid Diagram as code](https://help.lucid.co/hc/en-us/articles/29549366940948-Diagram-as-code-with-Mermaid-in-Lucidchart)
2. **Flowchart:** Use Section 2.A / file 01. For manual drawing, use terminators, process rectangles, decision diamonds, input/output parallelograms, and storage cylinders.
3. **DFDs:** Use Section 2.B / files 02–08. For strict Gane–Sarson notation, recreate with the DFD library and preserve the flow register. Place each Level 2 diagram on a separate page and retain its parent's process number and store IDs.
4. **Use cases:** Use Section 2.C / file 09. For strict UML, use native actor figures and ovals; preserve directed include/extend/generalization semantics described above.
5. **ERDs:** Use Section 2.D / file 10 or 11. Prefer Mermaid for a direct paste. For database-imported native ERD shapes, run DDL in a disposable supported modeling database and import Lucidchart's metadata-query output, following Section 2.D.5.
6. **Gantt and CSV:** Use Section 2.E / file 12 for chart generation. Import the CSV as linked task data only if the account supports data linking; lay out/map task shapes manually if using the CSV route.
7. Review page dimensions, connector crossings, long labels, PK/FK keys, and all Level 1/2 flows after import. Export separate PDF/SVG pages for the manuscript when finished. This report supplies code/import data, not an already-published Lucidchart document.

### 7.4 Documentation validation and source traceability

The report generator reconstructs 22 implemented tables in memory from `server/src/schema.js` plus migrations 001–003, exports their definitions/indexes, and generates the ERD/dictionary from that same metadata. It separately creates the 24-table proposed schema in memory and checks foreign-key metadata. It checks 26 context-to-Level-1 external flows, all 66 Level-1-to-Level-2 external/store boundary tuples, the 16-task schedule's durations/dependencies, schema recreation, and unresolved report placeholders. All 12 diagram files passed Mermaid 11.14.0 syntax parsing; results are in `mermaid-validation.json`.

```powershell
node docs/system-documentation/source/build-docs.cjs
```

This command writes documentation artifacts only and does not load the configured live database or private `.env`. It rebuilds generated files in this documentation directory; make future prose changes in `source/documentation.template.md`, then regenerate. Mermaid syntax verification and the final artifact counts are recorded with the delivery validation results. Lucidchart account-specific rendering and school acceptance are separate from local structural verification.

| Subject | Repository reference |
| --- | --- |
| Project identity and supported commands | [README](../../README.md), [root package manifest](../../package.json) |
| Active frontend/routes | [web App.jsx](../../web/src/App.jsx), [web package manifest](../../web/package.json) |
| API/authentication boundary | [server index](../../server/src/index.js), [authentication middleware](../../server/src/auth.js) |
| Implemented schema | [schema initializer](../../server/src/schema.js), [migration runner](../../server/src/migrations.js), [migration 001](../../server/migrations/001-student-accounts.sql), [migration 002](../../server/migrations/002-access-activation.sql), [migration 003](../../server/migrations/003-pairing-imports.sql) |
| Registration/access/mail | [student routes](../../server/src/routes/student.js), [credential logic](../../server/src/voting-credentials.js), [mail transport](../../server/src/mail.js), [registration validation](../../server/src/registration-validation.js) |
| Directory, candidate, and pairing rules | [administrator routes](../../server/src/routes/admin.js), [candidate eligibility](../../server/src/candidate-eligibility.js), [pairing import](../../server/src/pairing-import.js) |
| Lifecycle/voting/recovery | [blockchain routes](../../server/src/routes/blockchain.js), [voter routes](../../server/src/routes/voter.js), [submission leases](../../server/src/vote-submissions.js), [voter sessions](../../server/src/voter-sessions.js) |
| Results and verification | [public routes](../../server/src/routes/public.js), [ledger routes](../../server/src/routes/ledger.js), [receipt projection](../../server/src/receipts.js) |
| Chain interface and program | [chain adapter](../../server/src/chain.js), [IDL](../../chain/target/idl/voting_system.json), [program source](../../chain/programs/voting-system/src/lib.rs) |
| Deployment and operations | [registration/migration guide](../../docs/STUDENT_REGISTRATION.md), [alwaysdata guide](../../docs/ALWAYSDATA.md), [DockHosting guide](../../docs/DOCKHOSTING.md), [Windows transfer guide](../../docs/WINDOWS_TRANSFER.md) |

## Assumptions

1. **Dates and staffing:** 1 August–15 December 2026 is an assumed planning period, not verified historical evidence. Roles, task assignments, proposed user acceptance, pilot dates, and handover activities require the team's actual records. Dates after the 23 November 2026 documentation baseline are future planning entries.
2. **Methodology:** Agile with iterative prototyping is a reasonable classification of the incremental implementation. Formal adoption, sprint ceremonies, school interviews, survey results, and user-acceptance completion are not established by source code.
3. **School roles:** Administrator / COMELEC names the school's election administrator role. System Operator names the local import/deployment operator. A separate registrar/cashier/faculty account is not implemented and was not invented.
4. **Deployment:** The report describes repository capabilities. Deployment guides do not prove which host is currently active, which release is deployed, whether SMTP delivers successfully, or whether the saved chain program matches source. Those require a separate authorized deployment inspection.
5. **Hardware:** Only the current workstation's CPU, memory, drive model/capacity, and OS are observed. Its chassis form is unknown. Server/client/network/backup/printer/UPS quantities and capacities are assumed planning baselines; no concurrency benchmark was supplied.
6. **Tools:** Package versions are lockfile or configuration values, not hosted-runtime measurements. Git/Node/SQLite and Windows observations refer to the current workstation. Exact IDE, browser, npm, Docker-engine, Anchor/Solana-CLI, Lucidchart-account, and Figma usage/version details are unconfirmed. Figma is optional.
7. **Data sources:** School personnel provide the roster and approved email pairings through the existing forms/files; no automatic school-records API, payment/grade module, scanner, biometric device, or IoT integration is assumed.
8. **Normalization:** The implemented ERD remains faithful to the current schema, including intentional copies and JSON. The separate 3NF proposal preserves business/store meanings but requires reviewed migrations and code changes. No running table or migration was changed to produce this documentation.
9. **Identifiers and migration:** Proposal IDs are application-assigned and UTC millisecond times are standardized. Missing legacy identities/election IDs require reconciliation or explicit compatibility archives. Cross-row business constraints listed in Section 2.D.2 are not all enforceable by the supplied simple DDL alone.
10. **Diagram tooling:** Mermaid flowcharts approximate DFD and UML use-case notation. Strict academic stencils require native Lucidchart shapes. SQL metadata import, Mermaid availability, and CSV data linking depend on the editor/account; no direct automatic CSV-to-Gantt or raw-DDL-to-ERD import is promised.
11. **Operational assurance:** The project uses Solana Devnet, server signing, local identity/credential mapping, and transaction evidence. The diagrams do not establish permanent public records, secret ballots, voter-intent verification, legal compliance, or an assessed production capacity.
