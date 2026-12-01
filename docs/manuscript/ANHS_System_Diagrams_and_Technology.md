# ANHS Vote: System Diagrams, Software, and Hardware

This material describes the ANHS Vote implementation in the supplied project. The manuscript template places system diagrams and software and hardware descriptions under Chapter 2, Methodology. The descriptions below are based on the active React application in `web/`, the Node.js backend in `server/`, and the Anchor program referenced by the backend. Software documentation supports the technology descriptions; the project code supports their specific uses in ANHS Vote.

## System Overview

ANHS Vote is a browser-based student election system for Agusan National High School. Administrators maintain the voter directory, ballot positions, candidates, election settings, and voting access. Students use election-specific voting codes to open the ballot, review their selections, submit their votes, and receive a receipt. The public interface presents election information, permitted results, and receipt lookup. The backend connects the application to SQLite, an email transport, and the Solana blockchain.

The diagrams represent the current local implementation, including verified email access. Existing elections can retain their legacy printed-code policy. The local email feature's deployment to the hosted system has not been established by this review. The IPO diagram presents system operation; alignment with research objectives must be checked against the approved Statement of the Problem when available.

## System Diagrams

### Figure 1. Conceptual Framework of the Study

```mermaid
%%{init: {"theme":"base","themeVariables":{"fontFamily":"Arial","fontSize":"16px","primaryColor":"#eaf2fa","primaryBorderColor":"#315b80","primaryTextColor":"#172b3a","lineColor":"#526779"},"flowchart":{"htmlLabels":true,"curve":"linear","nodeSpacing":32,"rankSpacing":40}}}%%
flowchart LR
    I["<div style='width:240px;height:152px;text-align:left'><b>INPUT</b><br/>&bull; Eligible student records<br/>&bull; Positions and candidates<br/>&bull; Election settings and credentials<br/>&bull; Submitted ballot selections</div>"]
    P["<div style='width:240px;height:152px;text-align:left'><b>PROCESS</b><br/>&bull; Validate voter access<br/>&bull; Review and submit ballots<br/>&bull; Record blockchain transactions<br/>&bull; Generate receipts and tallies</div>"]
    O["<div style='width:240px;height:152px;text-align:left'><b>OUTPUT</b><br/>&bull; Recorded voting transactions<br/>&bull; Voting receipts<br/>&bull; Election results<br/>&bull; Participation and ledger reports</div>"]
    I --> P --> O
    classDef stage fill:#eaf2fa,stroke:#315b80,stroke-width:1.5px,color:#172b3a;
    class I,P,O stage;
```

The input consists of the eligible voter roster, ballot information, election settings, credentials, and students' submitted selections. The process validates access, accepts reviewed ballots, submits applicable blockchain transactions, and produces receipts and tallies. The output consists of transaction records, receipts, election results, and participation and ledger reports. An all-abstain submission produces a receipt without a voting transaction. The three stages contain the same number of items and use equal-sized boxes. A feedback arrow is unnecessary for this operational model.

### Figure 2. System Architecture

```mermaid
%%{init: {"theme":"base","themeVariables":{"fontFamily":"Arial","fontSize":"16px","primaryColor":"#eaf2fa","primaryBorderColor":"#315b80","primaryTextColor":"#172b3a","lineColor":"#526779"},"flowchart":{"curve":"linear","nodeSpacing":28,"rankSpacing":44}}}%%
flowchart TB
    U["Students, administrators,<br/>and public visitors"]
    F["React web interface<br/>HTML, CSS, JavaScript"]
    A["Node.js and Express API<br/>Validation and election logic"]
    D[("SQLite database<br/>Roster, credentials, and receipts")]
    M["Email transport<br/>Nodemailer and SMTP"]
    B["Solana Devnet<br/>Rust / Anchor voting program"]
    U <-->|Browser interaction| F
    F <-->|HTTP API requests and responses| A
    A <-->|Local record reads and writes| D
    A -->|Confirmation links and voting codes| M
    A <-->|Signed transactions and chain reads| B
```

The React interface communicates with the Express API. The backend applies validation and election rules, reads and writes SQLite records, sends email through Nodemailer, and communicates with Solana through an RPC connection. The configured backend wallet signs transactions; students use voting codes rather than connecting personal blockchain wallets. Vite prepares the frontend during development and production builds. In production, Express can serve the generated frontend files.

### Figure 3. Student Voting System Flowchart

```mermaid
%%{init: {"theme":"base","themeVariables":{"fontFamily":"Arial","fontSize":"16px","primaryColor":"#eaf2fa","primaryBorderColor":"#315b80","primaryTextColor":"#172b3a","lineColor":"#526779"},"flowchart":{"curve":"linear","nodeSpacing":20,"rankSpacing":16,"padding":6,"wrappingWidth":260}}}%%
flowchart TB
    S([Start]) --> C["Enter issued voting code"]
    C --> V{"Valid access and<br/>election open?"}
    V -->|No| X["Display access message"]
    X --> C
    V -->|Yes| B["Select and review ballot"]
    B --> R["Confirm and submit ballot"]
    R --> T["Validate and process submission"]
    T --> N{"Submission<br/>complete?"}
    N -->|No| W["Retain pending state<br/>Resume original submission"]
    W --> T
    N -->|Yes| G["Consume credential and save receipt"]
    G --> E(["Display receipt / End"])
```

The flow begins with an issued voting code. Eligible students review and submit their ballots. Processing validates selections and submits or recovers applicable transaction batches. Pending submissions retain their state for resumption with the original selections. Completion consumes the credential and records a receipt. All-abstain ballots complete without a blockchain voting transaction. Invalid inputs produce validation messages before transaction processing.

### Figure 4. Context Data Flow Diagram

```mermaid
%%{init: {"theme":"base","themeVariables":{"fontFamily":"Arial","fontSize":"16px","primaryColor":"#eaf2fa","primaryBorderColor":"#315b80","primaryTextColor":"#172b3a","lineColor":"#526779"},"flowchart":{"curve":"linear","nodeSpacing":30,"rankSpacing":58}}}%%
flowchart LR
    A["Administrator / COMELEC"]
    S["Student voter"]
    P(("0<br/>ANHS Vote"))
    V["Public visitor"]
    M["Email service"]
    B["Solana Devnet"]
    A -->|Roster, ballot, and election settings| P
    P -->|Election status and audit reports| A
    S -->|Registration, confirmation, code, and ballot| P
    P -->|Access status, ballot, and receipt| S
    V -->|Results request or receipt code| P
    P -->|Permitted results and receipt lookup| V
    P -->|Confirmation links and voting codes| M
    M -->|Transport acceptance or failure| P
    P -->|Election, credential, and vote instructions| B
    B -->|Account data and transaction status| P
```

The context diagram treats the complete application as a single process. Administrators provide election and roster information and receive status and audit reports. Students provide registration and voting information and receive application responses, ballots, and receipts. Public visitors request results or receipt records. The email service handles outbound verification and code messages, while Solana processes blockchain instructions and supplies account and transaction information. SQLite is internal to the system and is therefore represented in the architecture and database diagrams rather than as an external entity here. Email transport acceptance indicates that the transport accepted a message; inbox arrival is a separate matter.

### Figure 5. Use Case Diagram

```mermaid
%%{init: {"theme":"base","themeVariables":{"fontFamily":"Arial","fontSize":"16px","primaryColor":"#eaf2fa","primaryBorderColor":"#315b80","primaryTextColor":"#172b3a","lineColor":"#526779"},"flowchart":{"curve":"linear","nodeSpacing":12,"rankSpacing":28,"padding":8}}}%%
flowchart LR
    A["Administrator / COMELEC"]
    S["Student voter"]
    V["Public visitor"]
    subgraph SYS["ANHS Vote System"]
        direction TB
        subgraph ADMIN["Administration"]
            direction TB
            A1(["Manage roster and ballot"])
            A2(["Publish and control election"])
            A3(["Manage voting access"])
            A4(["Inspect results and ledger"])
        end
        subgraph STUDENT["Student voting"]
            direction TB
            S1(["Register and verify email"])
            S2(["Request voting code"])
            S3(["Access and submit ballot"])
            S4(["View voting receipt"])
        end
        subgraph PUBLIC["Public information"]
            direction TB
            V1(["View election information"])
            V2(["View permitted results"])
            V3(["Look up voting receipt"])
        end
    end
    A --- A1
    A --- A2
    A --- A3
    A --- A4
    S --- S1
    S --- S2
    S --- S3
    S --- S4
    V --- V1
    V --- V2
    V --- V3
    A1 ~~~ A2
    A3 ~~~ A4
    S1 ~~~ S2
    S3 ~~~ S4
    V1 ~~~ V2
```

Administrators prepare and control elections, manage access, and inspect election evidence. Students obtain voting access, submit ballots, and view receipts. Visitors access public information and receipt lookup. Registration and email verification apply to verified-email mode. Associations identify available functions rather than their sequence. This UML-style view uses Mermaid flowchart shapes.

### Figure 6. Core Entity Relationship Diagram

```mermaid
%%{init: {"theme":"base","themeVariables":{"fontFamily":"Arial","fontSize":"15px","primaryColor":"#eaf2fa","primaryBorderColor":"#315b80","primaryTextColor":"#172b3a","lineColor":"#526779"},"er":{"layoutDirection":"LR"}}}%%
erDiagram
    direction LR
    students ||--o| student_accounts : has
    students ||--o{ voting_credentials : receives
    students |o--o| candidates : identifies
    positions ||--o{ candidates : contains
    students ||--o{ vote_submissions : initiates
    vote_submissions ||--o{ vote_participation : records
    positions ||--o{ vote_participation : concerns

    students {
        INTEGER id PK
        TEXT lrn UK
        TEXT approved_email UK
        INTEGER active
    }
    student_accounts {
        INTEGER id PK
        INTEGER student_id FK,UK
        TEXT email UK
        INTEGER verified_at
    }
    voting_credentials {
        INTEGER id PK
        INTEGER student_id FK
        INTEGER election_id
        TEXT code_hash UK
    }
    positions {
        INTEGER id PK
        TEXT name
        INTEGER sort_order
    }
    candidates {
        INTEGER id PK
        INTEGER position_id FK
        INTEGER student_id FK,UK
        TEXT full_name
    }
    vote_submissions {
        INTEGER student_id PK,FK
        INTEGER election_id PK
        TEXT ballot_hash
        TEXT state
    }
    vote_participation {
        INTEGER student_id PK,FK
        INTEGER election_id PK,FK
        INTEGER position_id PK,FK
    }
```

The ERD shows selected core tables and columns. Each student can have one account and multiple election-specific credentials. Each position can have multiple candidates; candidate-to-student references are optional and unique when populated. Submissions use a student-and-election composite key, while participation uses student, election, and position. Credentials additionally enforce one record per student and election. Supporting receipt, session, confirmation, batch, and administrative tables are outside this core diagram.

## Software Used in the System

### Node.js and Express

Node.js provides the runtime that executes the JavaScript backend outside the browser. Its official documentation describes an event-driven runtime for network applications (Node.js, n.d.). ANHS Vote specifies Node.js 24 with npm. The backend uses Express 5 to define HTTP endpoints and apply middleware, consistent with Express's routing and API capabilities (Express.js, n.d.). In this system, those endpoints handle administrator authentication, student registration, voter access, election management, ballot submission, and public information requests. The implementation is located in `server/src/index.js` and `server/src/routes/`.

### React, HTML, CSS, and JavaScript

React provides a component-based approach to constructing interactive interfaces (React, n.d.). ANHS Vote uses React 19 to implement the public election page, registration forms, voting screens, receipt lookup, and administration pages. HTML and JSX describe the interface structure, CSS controls its presentation, and JavaScript handles interaction and API communication. React Router organizes navigation between application pages. The active frontend is located in `web/src/`.

### Vite

Vite provides a development server and a build command for preparing frontend assets (Vite, n.d.). The project declares Vite 8 with the React plugin. During local development, its configuration serves the interface on port 5173 and forwards `/api` requests to the backend on port 4000. The production build produces the frontend files in `web/dist/`; Vite is a development and build tool rather than the production database or voting service.

### SQLite

SQLite is an embedded SQL database engine that accesses database files without a separate database server process (SQLite, n.d.). ANHS Vote accesses SQLite through Node.js's built-in `node:sqlite` module. It stores administrator and student records, candidates, positions, credentials, sessions, submission state, receipt metadata, and application settings. Foreign keys and uniqueness constraints support the implemented relationships and participation rules. The connection wrapper is in `server/src/database.js`, while the schema and migrations are in `server/src/schema.js` and `server/migrations/`.

### Solana Devnet, Rust, and Anchor

Solana Devnet provides a publicly accessible environment for application development and testing (Solana, n.d.). The project defaults to its Devnet RPC endpoint. Anchor supports the development of Solana programs and interaction with their interfaces (Anchor, n.d.). ANHS Vote's program is written in Rust with Anchor and includes instructions for creating elections, adding positions and candidates, registering credential identities, changing election status, and casting votes. The backend uses `@anchor-lang/core` and the program's interface definition to communicate with it. The program maintains candidate tallies and prevents reuse of a registered voting identity for the same position. Its public transaction instructions can expose selections; receipt lookup and independent transaction confirmation are separate checks.

### Supporting Libraries and Services

Nodemailer supports outbound email delivery from Node.js (Nodemailer, n.d.). In the verified-email mode, ANHS Vote uses it with SMTP to send confirmation links and voting codes. The project also uses `bcryptjs` for password hashing, `jsonwebtoken` for signed access tokens, and Node.js cryptographic functions for credential hashing and related checks. The `csv-parse` library handles roster imports. The frontend uses `jsPDF` to generate printable voting-code tickets for legacy access mode. These supporting uses are established by the project imports and call sites.

| Software or technology | Role in ANHS Vote | Project evidence |
| --- | --- | --- |
| Node.js 24 and npm | Backend execution and package management | `README.md`; root and server package files |
| Express 5 | HTTP API and middleware | `server/package.json`; `server/src/index.js` |
| React 19 and React Router | Interactive pages and navigation | `web/package.json`; `web/src/App.jsx` |
| HTML, JSX, CSS, JavaScript | Page structure, styling, and interaction | `web/index.html`; `web/src/` |
| Vite 8 and React plugin | Development server and frontend build | `web/package.json`; `web/vite.config.js` |
| SQLite through `node:sqlite` | Persistent application records | `server/src/database.js`; SQL migrations |
| Solana Devnet | Blockchain execution and account reads | `server/src/chain.js` |
| Rust and Anchor | Voting program and client integration | `chain/programs/voting-system/`; `server/src/chain.js` |
| Nodemailer and SMTP | Email confirmation and voting-code delivery | `server/src/mail.js`; student routes |
| `bcryptjs`, JWT, and Node crypto | Password hashes, access tokens, credential checks | Authentication and credential modules |
| `csv-parse` and `jsPDF` | Roster imports and legacy code-ticket PDFs | Administrator routes; `web/src/token-pdf.js` |

Version numbers above describe the major versions specified in the project. They are not claims about the newest available releases. Git is used for project version control. Deployment documentation provides alwaysdata and Docker/DockHosting options; the selected live hosting configuration was not independently checked for this manuscript.

## Hardware Requirements

The system requires computing devices for development and administration, browser-capable devices for voters, and network access to its backend and external services. Windows system information was used to inspect the workstation containing the supplied project. The following specifications describe that workstation; they are not performance-tested minimum requirements.

| Component | Detected workstation specification |
| --- | --- |
| Processor | Intel Core i5-8250U CPU at 1.60 GHz |
| System-reported physical memory | Approximately 7.9 GiB |
| Project drive capacity | Approximately 237.4 GiB on the C: volume |
| Operating system | Microsoft Windows 11 Pro, 64-bit |
| Installed Node.js runtime | Version 24.11.0 |

The hardware roles for development and operation are described below. The inspected workstation can host local development tools and administration in the same environment. Voters access the application through a suitable browser-capable device.

| Hardware | Use in the system | Requirement |
| --- | --- | --- |
| Development computer | Runs Node.js, npm, source editing, frontend builds, and local testing | Required for development; capacity must support the development tools |
| Administrator computer | Provides browser access to roster, ballot, access, and election controls | Required for administration; may be the development computer during local use |
| Voter computer, tablet, or smartphone | Displays the browser interface for voting and receipts | One suitable browser-capable device per active user session |
| Application server or hosting resources | Runs the Node.js application and retains SQLite records | Required for hosted access; persistent writable database storage is necessary |
| Router, modem, or mobile connection | Provides access to the hosted app, SMTP service, and Solana RPC | Network access is required for online operation; the backend needs access to external services |
| Backup storage | Holds recoverable copies of application data and configuration | Required for an operational backup procedure; stored separately from the active database |
| Printer | Prints legacy voting-code tickets | Optional and relevant only to printed-code distribution |

The workstation specifications above were obtained directly from the current environment. Any additional development computers, hosting allocations, and test devices should be documented from the equipment actually used. The project does not establish benchmarked minimum memory, storage, bandwidth, or concurrent-voter capacity; those values require appropriate performance testing.

## References

Anchor. (n.d.). *Introduction*. https://www.anchor-lang.com/docs

Express.js. (n.d.). *Express: Fast, unopinionated, minimalist web framework for Node.js*. https://expressjs.com/

Node.js. (n.d.). *About Node.js*. https://nodejs.org/en/about

Nodemailer. (n.d.). *Nodemailer*. https://nodemailer.com/

React. (n.d.). *React*. https://react.dev/

Solana. (n.d.). *Clusters and public RPC endpoints*. https://solana.com/docs/references/clusters

SQLite. (n.d.). *About SQLite*. https://www.sqlite.org/about.html

Vite. (n.d.). *Getting started*. https://vite.dev/guide/

## Preparation and Verification Notes

All diagram labels were checked against the current project source and migration definitions. The IPO contains exactly three equal-sized stages, two forward arrows, and no feedback connection. Its list items contain no more than six words each. The ERD shows declared relationships and explicitly identifies its partial scope. The descriptions distinguish local application storage from blockchain records, issued voting codes from personal wallets, and locally implemented features from confirmed hosted deployment. Workstation information was obtained from Windows system inventory and `node --version`. No survey results, performance statistics, hardware benchmarks, research objectives, or project dates were invented.
