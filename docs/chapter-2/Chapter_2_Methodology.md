# CHAPTER 2
# METHODOLOGY

This chapter presents the proposed software development model, system design diagrams, development schedule, software, and hardware for ANHS Vote, a blockchain-integrated school election system for Agusan National High School. The technical descriptions and diagrams reflect the project source files available during manuscript preparation. The development model and relative schedule are proposed arrangements that require confirmation against the approved project plan.

## Software Development Model

The proposed development approach is an iterative and incremental model. Development is organized into successive cycles of requirements analysis, design, implementation, testing, and review. Each cycle produces a working improvement to the system, while feedback and identified defects guide the next cycle. This approach is consistent with the emphasis on frequent delivery, adaptation, and regular reflection in the Principles behind the Agile Manifesto (Beck et al., 2001). The proposed model does not assume that formal Scrum roles or ceremonies were used.

The first increment covers election preparation, including administrator access, student records, positions, candidates, and assigned voting codes. The second increment connects the prepared election to the Solana program and provides election publication and status controls. The third increment covers voter authentication, ballot selection, review, submission, and receipts. The final increment improves public results, receipt lookup, administrative ledger checks, and recovery from interrupted operations. These increments describe the development plan rather than verified dates of completion.

During requirements analysis, the researchers will identify the information required to prepare an election and the actions permitted to administrators, students, and public visitors. During design, they will specify page interactions, database relationships, and the division of responsibilities between the application server and blockchain program. Implementation will connect these components into working features. Testing will examine expected behavior and failure conditions, while review will determine which changes are required before the next increment or final delivery.

![Figure 2.1. Proposed iterative and incremental development model.](figures/development-model.png)

### System Flowcharts

The system has separate administrator and voter workflows. The administrator prepares the election, while a student uses an assigned voting code to access the ballot. Public visitors can view election information and look up a receipt without gaining access to administrator functions.

In the administrator workflow, authentication precedes access to the management portal. Student records are entered manually or imported through a CSV preview and validation process. Positions and candidates are prepared, and voting codes are generated for eligible students. The administrator then reviews and publishes the election. Publication creates or verifies the corresponding blockchain accounts and registers eligible token hashes. Ballot changes, CSV updates, and token generation for the published election are restricted after publication begins. If publication is interrupted, the administrator must follow the application's recovery process and reconcile the existing election rather than assume that no blockchain activity occurred.

The administrator opens the published election, monitors its status, and closes voting when the authorized voting period ends. Results are read from the blockchain, and the administrative ledger provides checks involving token totals, receipt totals, and recorded transaction signatures. These checks provide evidence of consistency within their stated scope; they do not establish the secrecy or correctness of every ballot.

![Figure 2.2. Administrator election preparation and management flowchart.](figures/admin-flow.png)

In the voter workflow, the server validates the assigned code, student eligibility, election status, and active-session conditions. A successful login establishes an election-bound session. The student views the ballot, chooses a candidate or abstains for each position, and reviews the selections before submission. Draft selections remain in the browser session while the ballot is being completed.

On submission, the server validates the ballot against the published roster and sends the selected votes through the server-held authority wallet. Students do not need personal Solana wallets. Selected positions are handled in batches of up to six positions per transaction. The application records transaction evidence and checks interrupted batches before treating a submission as complete. A successful submission produces a receipt and marks the voting code as used. A submission that abstains from every position produces a completed receipt without sending a vote transaction. If the response to a completed submission is lost, the application can return the existing receipt rather than create another completed ballot.

![Figure 2.3. Voter authentication, ballot submission, and receipt flowchart.](figures/voter-flow.png)

### Data Flow Diagram

The context diagram represents ANHS Vote as one process that exchanges information with four external entities: the administrator, student voter, public visitor, and Solana Devnet. The administrator supplies election configuration, student records, and election commands. The student supplies a voting code and ballot choices. Public visitors request election status, available results, and receipt information. Solana Devnet accepts authorized transaction requests and supplies account data and transaction-status responses.

![Figure 2.4. Context data flow diagram of ANHS Vote.](figures/dfd-context.png)

The Level 1 diagram expands the application into four processes: manage election preparation; authenticate voters; process ballots; and provide results and verification. Local data stores are grouped by responsibility for readability. The preparation store contains administrator, student, position, candidate, token, setting, and archive records. The session store contains active voter-session records. The transaction-evidence store contains submission batches, receipts, and receipt transactions. These groups are diagram labels rather than additional database tables.

The application stores identifying student information and administrative records locally in SQLite. The Solana program maintains election status, position accounts with candidate tallies, registered token records, and per-position vote records. The server computes token hashes using a keyed hash before using them in blockchain operations. Raw voting codes are retained locally for assignment and distribution; hashing for blockchain use does not mean that the local code directory is encrypted.

The current design does not save individual ballot choices as local vote rows. Nevertheless, token hashes and candidate indices occur in public blockchain instructions. The diagrams therefore describe a system with public transaction evidence and do not imply cryptographic ballot anonymity. Receipt lookup confirms that a local receipt record exists; independent transaction confirmation requires checking the associated blockchain evidence. An all-abstain receipt has no vote transaction to confirm.

The Level 1 DFD is presented in four coordinated views, one for each process, so that every input and output can be followed without crossing unrelated lines. Each arrow points from the source of the data to its destination, and its label names the information being transferred. Repeated D1, D2, and D3 symbols refer to the same data stores across the views; they do not represent additional databases. The views describe data exchanges rather than the order in which screens appear.

![Figure 2.5a. Level 1 DFD: election preparation.](figures/dfd-level1-a.png)

![Figure 2.5b. Level 1 DFD: voter authentication.](figures/dfd-level1-b.png)

![Figure 2.5c. Level 1 DFD: ballot processing and receipt completion.](figures/dfd-level1-c.png)

![Figure 2.5d. Level 1 DFD: results and verification.](figures/dfd-level1-d.png)

### Use Case Diagram

The use case diagram identifies three human actors and one external system actor. The administrator manages student records, ballot preparation, assigned voting codes, election publication, election status, and ledger checks. The student authenticates using an assigned code, views and reviews the ballot, submits selections or abstentions, and receives a receipt. The public visitor views election status and available results and checks a receipt code. Solana Devnet supports the blockchain operations used by the application.

Administrator functions require an authenticated administrator session. Ballot access and submission require a valid voter session and an open election. Public status and receipt lookup are available without an administrator session. Public tally visibility follows the application setting, which may defer the display of results until closure. That setting controls the application's display and does not conceal information already visible on a public blockchain.

The use case diagram is separated into four actor views. Each solid line connects one actor directly to one use case inside the ANHS Vote boundary. These association lines indicate participation, so arrowheads are not used to imply a sequence or direction of data transfer. Use case identifiers UC01 through UC09 provide a consistent reference. When a use case appears again in the Solana view, its repeated identifier denotes the same function supported by an external blockchain service.

![Figure 2.6a. Use case diagram: administrator.](figures/use-case-a.png)

![Figure 2.6b. Use case diagram: student voter.](figures/use-case-b.png)

![Figure 2.6c. Use case diagram: public visitor.](figures/use-case-c.png)

![Figure 2.6d. Use case diagram: external blockchain support.](figures/use-case-d.png)

### Entity Relationship Diagram

The entity relationship diagram reflects the SQLite schema, including fields introduced by migrations. It distinguishes physical foreign-key relationships from the application-derived association between a voting token and a receipt. The database contains eleven principal tables: admins, students, positions, candidates, voting_tokens, settings, voter_sessions, submission_batches, receipts, receipt_transactions, and election_archive.

Each candidate belongs to one position. A candidate may also reference a student record; a unique index prevents the same non-null student identifier from appearing in more than one candidate record. A voting-token record can reference one student, while the schema allows a student to be referenced by more than one token row. Operational token assignment rules must therefore be distinguished from database-enforced uniqueness. Each token can have at most one active session row, because token_id is the primary key of voter_sessions, and can have multiple submission batches across election identifiers and batch indices.

Each receipt can have multiple receipt_transactions rows so that all successful transaction batches can be represented. The token-to-receipt association uses a derived token hash and election identifier rather than a direct foreign key. The unique receipt index prevents multiple non-null election_id and token_hash combinations. Legacy receipts may have an unassigned election identifier. Submission batches use the composite primary key election_id, token_id, and batch_index; receipt transactions use receipt_id and signature.

The admins, settings, and election_archive tables are shown as supporting entities because the schema does not declare foreign keys connecting them to the other tables. There is no separate local elections table: the current election configuration is maintained through settings, while archived election metadata and aggregate results are kept in election_archive. Blockchain accounts are represented in the data flow diagrams and are not presented as SQLite tables.

![Figure 2.7. Entity relationship diagram of the local SQLite database.](figures/erd.png)

### Gantt Chart

Figure 2.8 presents a proposed twelve-week development schedule. Week numbers are relative planning periods and do not represent verified calendar dates or completed activities. The schedule overlaps design, implementation, testing, and documentation to support the iterative model. Each increment will be reviewed before its outputs are incorporated into the next increment. The approved starting date and actual completion dates should be entered when the project schedule is finalized.

![Figure 2.8. Proposed twelve-week development Gantt chart.](figures/gantt.png)

Weeks 1 and 2 will focus on requirements and scope confirmation. Weeks 2 through 4 will cover process design, interface design, and database planning. Weeks 3 through 6 will develop the administrator portal, student import, ballot preparation, and token functions. Blockchain integration will span Weeks 5 through 8, followed by voter-flow and receipt work during Weeks 6 through 9. Results and ledger functions will be refined during Weeks 8 through 10. Testing will begin with the first implemented increment and continue through Week 11. Documentation will be maintained throughout the schedule, with final review and handover planned for Week 12.

## Software

ANHS Vote uses a browser interface, an application server, a local relational database, and a Solana program. React provides the interface components, while Express handles application routes on Node.js. SQLite stores administrative and transaction-evidence records. The server uses Anchor to interact with the voting program through its interface definition. Rust and Anchor are used for the program's blockchain logic. This arrangement keeps the server responsible for access control, coordination, and transaction signing while the Solana program enforces its account constraints and updates on-chain tallies.

The software declarations below were taken from the project manifests. A caret symbol denotes a dependency range declared by the project; it does not establish the exact version installed for every build. Node.js v24.11.0 was observed on the current workstation. The active frontend is the root web directory, rather than the older server/web directory.

| Software or technology | Version or project declaration | Use in the project |
| --- | --- | --- |
| Node.js and npm | Node.js v24.11.0 observed; Node.js 24 specified in project setup | Runs the backend, manages packages, and executes development and validation scripts. |
| JavaScript, JSX, HTML, and CSS | Project source formats | Implements browser behavior, reusable interface components, page structure, and visual presentation. |
| React and React DOM | ^19.3.0 | Builds and renders the administrator, voter, and public interfaces. |
| React Router DOM | ^7.18.4 | Handles navigation among login, ballot, review, receipt, administration, and verification pages. |
| Vite and React plugin | Vite ^8.3.2; plugin ^6.1.2 | Serves the frontend during development and creates the production frontend build. |
| Express | ^5.2.1 | Provides HTTP endpoints for administration, authentication, voting, results, and ledger access. |
| SQLite through node:sqlite | Built into the project Node.js runtime | Stores students, ballot configuration, voting codes, sessions, receipts, batch evidence, and archives. The active database module uses DatabaseSync. |
| Solana Devnet and Explorer | Development cluster; application default targets Devnet | Supports development blockchain transactions, account queries, and inspection of transaction evidence. |
| Rust and Anchor program framework | Rust 2021 edition; minimum Rust 1.89.0; anchor-lang 1.1.2 declared | Implements election accounts, position tallies, registered tokens, status transitions, and per-position duplicate-vote constraints. |
| Anchor JavaScript client | @anchor-lang/core ^1.2.0 | Uses the voting program's interface definition to build instructions and read blockchain accounts. |
| jsonwebtoken and bcryptjs | ^9.0.3 and ^3.0.3 | Creates and validates signed sessions and supports administrator password hashing. Voter access uses assigned codes. |
| Node.js crypto module | Built-in module | Generates random codes and session identifiers and computes keyed SHA-256 token hashes. |
| csv-parse | ^7.0.3 | Parses student roster files for preview, normalization, validation, and import. |
| jsPDF | ^4.2.1 | Generates printable PDF voting-code tickets for distribution. |
| dotenv | ^18.0.5 | Loads server configuration from environment settings. |
| Git | Version not recorded | Maintains the source repository and supports change tracking. |
| Node.js test runner and Playwright | Built-in runner; Playwright version not recorded | Supports backend checks and browser workflow checks included in the project. |
| Web browser | Browser version not recorded | Displays the application and supports browser-based access and print or download functions. |

Solana distinguishes Devnet, used for application development, from its production network. Its documentation notes that Devnet is subject to rate limits and possible ledger resets (Solana Foundation, n.d.). Consequently, Devnet transaction evidence should be identified as development evidence. Transaction signing is performed by the server's authority wallet, which requires development SOL for fees and account creation; ordinary student users interact through the website.

The database schema and program have different responsibilities. SQLite transactions coordinate local completion records and participation status, while the Solana program checks election state and account constraints for vote instructions. A blockchain transaction can succeed before the browser receives a response. The application therefore persists batch signatures and checks existing evidence during recovery instead of treating a missing response as proof that no vote was recorded.

## Hardware

The current workstation provides the local environment for running Node.js, the frontend development server, and the SQLite database. The processor, memory, and architecture in Table 2.2 were read from the workstation during manuscript preparation. These observations describe the available machine and should be confirmed as the hardware used for the project's actual development activities. They are not benchmarked minimum requirements.

| Hardware component | Observed specification or status | Role in the project |
| --- | --- | --- |
| Processor | Intel Core i5-8250U CPU @ 1.60 GHz; 8 logical processors reported | Runs application services, build commands, and development tools. |
| Memory | Approximately 8 GiB of installed physical memory reported by the operating system | Supports the operating system, browser, frontend process, and backend process. |
| System architecture | 64-bit, x64 | Provides the execution environment for the installed Node.js runtime. |
| Operating environment | Windows; operating-system release reported as 10.0.26300 | Hosts the local project folder and development commands. |
| Storage | Local storage is used; capacity and drive type were not verified | Stores source files, installed dependencies, SQLite data, and generated output. |
| Network connection | Internet access is required for Devnet operations; connection speed was not measured | Connects the application server to the configured Solana RPC endpoint. |

Voters and administrators access the system through a browser-capable computer or mobile device. The exact client-device models used in formal testing should be recorded with the eventual test results. A printer is optional for distributing paper voting-code tickets, because the application also provides PDF downloads. No separate physical blockchain server is required for the local prototype, since the server connects to the configured Solana network. Availability of the application server, local database, and internet connection remains necessary for the complete voting workflow.
