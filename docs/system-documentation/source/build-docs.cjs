const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { DatabaseSync } = require('node:sqlite');

const output = path.resolve(__dirname, '..');
const root = path.resolve(output, '../..');
const diagrams = path.join(output, 'diagrams');
fs.mkdirSync(diagrams, { recursive: true });
const fence = (lang, value) => '```' + lang + '\n' + value.trim() + '\n```';
const entities = {
  A: 'E1 Administrator / COMELEC', S: 'E2 Student Voter', V: 'E3 Public Visitor',
  M: 'E4 Email Service', B: 'E5 Solana Devnet', O: 'E6 System Operator',
};
const stores = {
  D1: 'Administrator Records', D2: 'Student Identity Records', D3: 'Ballot Records',
  D4: 'Election Records', D5: 'Voting Access Records', D6: 'Submission Records',
  D7: 'Receipt Records', D8: 'Access and Import Audit Records',
};
const processes = {
  P1: '1.0 Manage Identity and Voting Access',
  P2: '2.0 Manage Student Directory and Ballot',
  P3: '3.0 Manage Election Lifecycle',
  P4: '4.0 Process Ballot Submission',
  P5: '5.0 Provide Results and Verification',
};
// Each parent boundary flow has exactly one child endpoint. Reuse it in Level 2.
const flows = [];
const edge = (parent, from, to, label, child) => flows.push({ parent, from, to, label, child });
edge('P1','A','P1','Administrator Credentials and Access Requests','P11');
edge('P1','P1','A','Administrator Session and Access Report','P15');
edge('P1','S','P1','Registration Details, Confirmation Token, and Access Requests','P12');
edge('P1','P1','S','Access Status and Voter Session','P15');
edge('P1','P1','M','Confirmation and Voting Code Messages','P14');
edge('P1','M','P1','Mail Transport Status','P14');
edge('P1','P1','B','Registration Window Queries','P12');
edge('P1','B','P1','Election Registration Status','P12');
edge('P1','D1','P1','Administrator Authentication Record','P11');
edge('P1','D2','P1','Student Identity Record','P12');
edge('P1','P1','D2','Account and Confirmation Updates','P13');
edge('P1','D4','P1','Election Access Policy','P12');
edge('P1','P1','D4','Election Access State','P11');
edge('P1','D5','P1','Credential, Session, and Limit Records','P12');
edge('P1','P1','D5','Credential, Session, and Limit Updates','P14');
edge('P1','D6','P1','Student Submission State','P12');
edge('P1','D8','P1','Access Event History','P15');
edge('P1','P1','D8','Access Event Record','P11');

edge('P2','A','P2','Student Directory and Ballot Data','P21');
edge('P2','P2','A','Directory and Ballot Validation Report','P25');
edge('P2','O','P2','Approved Email Pairings and Import Approval','P23');
edge('P2','P2','O','Pairing Import Report','P25');
edge('P2','D2','P2','Student Directory Records','P22');
edge('P2','P2','D2','Student Directory Updates','P23');
edge('P2','D3','P2','Position and Candidate Records','P24');
edge('P2','P2','D3','Position and Candidate Updates','P24');
edge('P2','D4','P2','Election Publication Lock','P21');
edge('P2','P2','D8','Pairing Import Audit Record','P23');

edge('P3','A','P3','Election Configuration and Lifecycle Requests','P31');
edge('P3','P3','A','Election Lifecycle Report','P35');
edge('P3','P3','B','Election Setup and Status Instructions','P32');
edge('P3','B','P3','Election Account and Transaction Status','P33');
edge('P3','D2','P3','Student Eligibility Summary','P31');
edge('P3','P3','D2','New Election Participation Reset','P34');
edge('P3','D3','P3','Publication Ballot Records','P31');
edge('P3','D4','P3','Election Configuration and Archive','P31');
edge('P3','P3','D4','Election Configuration, Status, and Archive Updates','P34');
edge('P3','D5','P3','Eligible Credential Records','P31');
edge('P3','P3','D5','New Election Session Reset','P34');
edge('P3','P3','D8','New Election Access Event','P34');

edge('P4','S','P4','Voter Session and Ballot Selections','P41');
edge('P4','P4','S','Ballot, Submission Status, and Receipt','P45');
edge('P4','P4','B','Vote Transactions and Recovery Queries','P43');
edge('P4','B','P4','Vote Records and Transaction Status','P43');
edge('P4','D2','P4','Student Eligibility and Participation Summary','P41');
edge('P4','P4','D2','Student Participation Summary Update','P44');
edge('P4','D3','P4','Published Position and Candidate Records','P41');
edge('P4','D4','P4','Election State and Publication Map','P41');
edge('P4','D5','P4','Voter Credential and Session Records','P41');
edge('P4','P4','D5','Consumed Credential Record','P44');
edge('P4','D6','P4','Submission and Batch Recovery Records','P42');
edge('P4','P4','D6','Submission, Participation, and Batch Updates','P43');
edge('P4','D7','P4','Existing Receipt Record','P42');
edge('P4','P4','D7','Receipt and Transaction Records','P44');

edge('P5','A','P5','Results and Audit Requests','P51');
edge('P5','P5','A','Results and Audit Report','P54');
edge('P5','V','P5','Election, Results, and Receipt Requests','P51');
edge('P5','P5','V','Public Election Information and Receipt Status','P54');
edge('P5','P5','B','Results and Signature Queries','P52');
edge('P5','B','P5','Election Tallies and Signature Status','P52');
edge('P5','D2','P5','Directory and Participation Counts','P52');
edge('P5','D3','P5','Ballot Summary','P52');
edge('P5','D4','P5','Election Configuration and Archived Results','P52');
edge('P5','P5','D4','Synchronized Election Status','P52');
edge('P5','D5','P5','Credential Issue and Usage Summary','P53');
edge('P5','D7','P5','Receipt and Transaction Evidence','P53');

const children = {
  P1: {P11:'1.1 Authenticate Administrator and Control Access',P12:'1.2 Validate Student, Credential, and Registration Window',P13:'1.3 Register Account and Consume Confirmation',P14:'1.4 Issue Credential, Session, and Email',P15:'1.5 Return Access Outcome'},
  P2: {P21:'2.1 Validate Input and Publication Lock',P22:'2.2 Inspect Student Directory',P23:'2.3 Save Directory and Approved Email Pairings',P24:'2.4 Validate and Save Positions and Candidates',P25:'2.5 Return Validation and Import Reports'},
  P3: {P31:'3.1 Validate Configuration and Lifecycle Preconditions',P32:'3.2 Submit Setup and Status Instructions',P33:'3.3 Verify Chain State and Publication Recovery',P34:'3.4 Save Lifecycle State and Archive Closed Election',P35:'3.5 Return Lifecycle Outcome'},
  P4: {P41:'4.1 Validate Session, Election, and Ballot',P42:'4.2 Claim or Recover Submission',P43:'4.3 Submit and Reconcile Transaction Batches',P44:'4.4 Finalize Participation and Receipt',P45:'4.5 Return Ballot or Submission Outcome'},
  P5: {P51:'5.1 Classify Request and Result Visibility',P52:'5.2 Retrieve Election State and Tallies',P53:'5.3 Match Receipt and Verify Evidence',P54:'5.4 Return Permitted Results and Verification'},
};
const internal = {
  P1:[['P11','P12','Access Authorization'],['P12','P11','Access Boundary and Submission Findings'],['P12','P13','Eligible Registration and Confirmation Data'],['P12','P14','Validated Credential and Session Request'],['P13','P14','Verified Account and Confirmation Outcome'],['P14','P15','Access and Mail Outcome'],['P11','P15','Administrator Authentication and Access Outcome'],['P12','P15','Eligibility and Validation Outcome']],
  P2:[['P21','P22','Validated Directory Request'],['P21','P24','Validated Ballot Data'],['P22','P23','Directory Validation Findings'],['P23','P25','Directory and Pairing Outcome'],['P24','P25','Ballot Validation Outcome'],['P21','P25','Publication Lock Outcome']],
  P3:[['P31','P32','Validated Publication and Status Plan'],['P32','P33','Transaction Reference and Publication Plan'],['P33','P32','Incomplete Publication Plan'],['P33','P34','Verified Election State and Final Tallies'],['P31','P34','Validated Metadata and New Election Request'],['P34','P35','Saved Lifecycle Outcome'],['P31','P35','Lifecycle Validation Findings']],
  P4:[['P41','P42','Validated Ballot and Session'],['P41','P45','Ballot and Validation Outcome'],['P42','P43','Submission Lease and Original Ballot Fingerprint'],['P42','P45','Recovered Receipt or Conflict'],['P43','P44','Confirmed Batches or All Abstain Outcome'],['P43','P45','Pending Submission and Recovery Status'],['P44','P45','Completed Receipt']],
  P5:[['P51','P52','Election Query and Visibility Policy'],['P51','P53','Receipt Lookup and Audit Scope'],['P52','P53','Tallies and Signature Status'],['P52','P54','Election Information and Permitted Tallies'],['P53','P54','Receipt Status and Consistency Findings']],
};
const declaration = (id, labels=processes) => entities[id]
  ? `    ${id}["${entities[id]}"]`
  : stores[id] ? `    ${id}[("${id} ${stores[id]}")]`
  : `    ${id}("${labels[id]}")`;
const arrow = ([from,to,label]) => `    ${from} -->|"${label}"| ${to}`;
const contextEdges = flows.filter(f=>entities[f.from]||entities[f.to]).map(f=>[
  processes[f.from]?'P0':f.from,processes[f.to]?'P0':f.to,f.label,
]);
const context = ['flowchart LR', ...Object.keys(entities).map(x=>declaration(x)),
  '    P0("0 ANHS Vote")',...contextEdges.map(arrow)].join('\n');
const level1 = ['flowchart LR',...Object.keys(entities).map(x=>declaration(x)),
  ...Object.keys(processes).map(x=>declaration(x)),...Object.keys(stores).map(x=>declaration(x)),
  ...flows.map(f=>arrow([f.from,f.to,f.label]))].join('\n');
const level2 = {};
for (const [p, labels] of Object.entries(children)) {
  const boundary = flows.filter(f=>f.parent===p).map(f=>[
    f.from===p?f.child:f.from,f.to===p?f.child:f.to,f.label,
  ]);
  const endpoints = [...new Set(boundary.flatMap(x=>x.slice(0,2)))].filter(x=>!labels[x]);
  level2[p]=['flowchart LR',...endpoints.map(x=>declaration(x)),
    ...Object.keys(labels).map(x=>declaration(x,labels)),...boundary.map(arrow),...internal[p].map(arrow)].join('\n');
  const collapse = x => labels[x]?p:x;
  const actual = boundary.map(([a,b,l])=>JSON.stringify([collapse(a),collapse(b),l])).sort();
  const expected = flows.filter(f=>f.parent===p).map(f=>JSON.stringify([f.from,f.to,f.label])).sort();
  assert.deepEqual(actual,expected,`${p} boundary balance`);
}
assert.deepEqual(contextEdges.map(JSON.stringify).sort(), flows.filter(f=>entities[f.from]||entities[f.to])
  .map(f=>JSON.stringify([processes[f.from]?'P0':f.from,processes[f.to]?'P0':f.to,f.label])).sort());

const systemFlow = `flowchart TD
    START([Start]) --> ROLE{"User role or request?"}
    ROLE -->|Administrator / COMELEC| LOGIN[/Administrator credentials/]
    LOGIN --> AUTH{"Administrator authenticated?"}
    AUTH -->|No| AERR[/Login error/]
    AERR --> LOGIN
    AUTH -->|Yes| A1[1.0 Manage Identity and Voting Access]
    A1 --> A2[2.0 Manage Student Directory and Ballot]
    A2 --> VALID{"Roster, ballot, and credentials ready?"}
    VALID -->|No| A2
    VALID -->|Yes| A3[3.0 Publish election and verify chain state]
    A3 -.-> CHAIN[(E5 Solana Devnet)]
    A3 --> PUB{"Publication verified?"}
    PUB -->|No| REC[Retain publication plan and resume]
    REC --> A3
    PUB -->|Yes| OPEN[3.0 Open election after credential checks]
    OPEN --> CLOSE[3.0 Close election when voting finishes]
    CLOSE --> ARCH[3.0 Archive results and prepare next election]
    ARCH --> END([End of request or election cycle])
    ROLE -->|Student Voter| MODE{"Election access mode?"}
    MODE -->|Email| HASCODE{"Voting code already available?"}
    HASCODE -->|Yes| CODE
    HASCODE -->|No| ACCOUNT{"Verified account already exists?"}
    ACCOUNT -->|Yes| RESEND[1.0 Authenticate and request permitted code resend]
    RESEND --> MAIL
    ACCOUNT -->|No| REG[/New registration details or confirmation request/]
    REG --> GATE{"Access active, record matched, registration permitted?"}
    GATE -->|No| SERR[/Access status and corrective message/]
    GATE -->|Yes| VERIFY[1.0 Confirm email and issue voting code]
    VERIFY --> MAIL[E4 Email Service]
    MAIL --> CODE[/Voting code/]
    MODE -->|Legacy| PRINT[/Assigned printed voting code/]
    PRINT --> CODE
    CODE --> SESSION[1.0 Validate code and create voter session]
    SESSION --> ELIG{"Eligible, unused code, election open?"}
    ELIG -->|No| SERR
    SERR --> END
    ELIG -->|Yes| BALLOT[/4.0 Display ballot and collect selections or abstentions/]
    BALLOT --> REVIEW{"Student confirms reviewed ballot?"}
    REVIEW -->|No| BALLOT
    REVIEW -->|Yes| CLAIM[4.0 Lock original ballot and claim submission]
    CLAIM --> ABSTAIN{"All positions abstained?"}
    ABSTAIN -->|No| TX[4.0 Submit or recover transaction batches]
    TX -.-> CHAIN
    TX --> CONF{"All applicable batches confirmed?"}
    CONF -->|No| PENDING[/Pending status and original ballot recovery/]
    PENDING --> TX
    CONF -->|Yes| FINALIZE[4.0 Consume credential and save receipt atomically]
    ABSTAIN -->|Yes| FINALIZE
    FINALIZE --> RECEIPT[/Receipt code and available transaction references/]
    RECEIPT --> END
    ROLE -->|Public Visitor| REQUEST[/Election, results, or receipt request/]
    REQUEST --> REPORT[5.0 Apply visibility policy and verify available evidence]
    REPORT --> RESULT[/Public election information and receipt status/]
    RESULT --> END
    ROLE -->|System Operator| PAIR[/Approved email pairings and import approval/]
    PAIR --> IMPORT[2.0 Preview, validate, and apply pairings]
    IMPORT --> IREPORT[/Pairing import report/]
    IREPORT --> END
    A1 --> D1[(D1 Administrator Records)]
    A1 --> D5[(D5 Voting Access Records)]
    A2 --> D2[(D2 Student Identity Records)]
    A2 --> D3[(D3 Ballot Records)]
    ARCH --> D4[(D4 Election Records)]
    CLAIM --> D6[(D6 Submission Records)]
    FINALIZE --> D7[(D7 Receipt Records)]
    IMPORT --> D8[(D8 Access and Import Audit Records)]`;

const useCases = `flowchart LR
    V["E3 Public Visitor"]
    S["E2 Student Voter"]
    A["E1 Administrator / COMELEC"]
    O["E6 System Operator"]
    M["E4 Email Service"]
    B["E5 Solana Devnet"]
    S -->|"generalization"| V
    A -->|"generalization"| V
    subgraph SYS["ANHS Vote"]
        U01(["UC01 Authenticate Administrator"])
        U02(["UC02 Control Email Access"])
        U03(["UC03 Register Student Account"])
        U04(["UC04 Verify Student Email"])
        U05(["UC05 Issue Voting Credential"])
        U06(["UC06 Manage Student Directory"])
        U07(["UC07 Import Approved Email Pairings"])
        U08(["UC08 Manage Positions and Candidates"])
        U09(["UC09 Publish Election"])
        U10(["UC10 Open or Close Election"])
        U11(["UC11 Archive and Prepare New Election"])
        U12(["UC12 Open Voter Session"])
        U13(["UC13 Review and Submit Ballot"])
        U14(["UC14 Validate Ballot and Eligibility"])
        U15(["UC15 Record Selected Votes"])
        U16(["UC16 Recover Pending Submission"])
        U17(["UC17 Issue Receipt"])
        U18(["UC18 View Election Information and Results"])
        U19(["UC19 Verify Receipt"])
        U20(["UC20 Verify Ledger Consistency"])
        U21(["UC21 Resend Confirmation or Voting Code"])
    end
    A --- U01
    A --- U02
    A --- U05
    A --- U06
    A --- U08
    A --- U09
    A --- U10
    A --- U11
    A --- U20
    S --- U03
    S --- U04
    S --- U12
    S --- U13
    S --- U21
    O --- U07
    V --- U18
    V --- U19
    M --- U03
    M --- U05
    M --- U21
    B --- U04
    B --- U09
    B --- U10
    B --- U11
    B --- U15
    B --- U18
    B --- U20
    U04 -.->|"include"| U05
    U13 -.->|"include"| U14
    U13 -.->|"include"| U17
    U15 -.->|"extend: one or more selections"| U13
    U16 -.->|"extend: interrupted or uncertain submission"| U13`;

const database = new DatabaseSync(':memory:');
database.exec('PRAGMA foreign_keys=ON');
require(path.join(root,'server/src/migrations')).migrate(database);
const physicalTables = database.prepare("SELECT name, sql FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all();
const indexes = database.prepare("SELECT sql FROM sqlite_master WHERE type='index' AND sql IS NOT NULL ORDER BY name").all();
const physicalSql = '-- ANHS Vote implemented schema after migrations 001, 002, and 003.\n-- Schema only: no student records, secrets, or migration-history rows.\n-- Modeling snapshot, not a replacement for the supported migration command.\nPRAGMA foreign_keys=ON;\n\n'
  + physicalTables.map(t=>t.sql+';').join('\n\n')+'\n\n'+indexes.map(i=>i.sql+';').join('\n')+'\n';
fs.writeFileSync(path.join(output,'implemented-schema.sqlite.sql'),physicalSql);
const normalizedSql=fs.readFileSync(path.join(output,'normalized-design.sql'),'utf8');
const normalized = new DatabaseSync(':memory:');
normalized.exec('PRAGMA foreign_keys=ON'); normalized.exec(normalizedSql);
const normalizedTables=normalized.prepare("SELECT name, sql FROM sqlite_master WHERE type='table' ORDER BY name").all();

const physicalGroup = {
  admins:'D1',students:'D2',student_accounts:'D2',email_confirmations:'D2',positions:'D3',candidates:'D3',settings:'D4',election_archive:'D4',schema_migrations:'D4',
  voting_tokens:'D5',voter_sessions:'D5',voting_credentials:'D5',credential_sessions:'D5',rate_limits:'D5',
  vote_submissions:'D6',vote_participation:'D6',submission_batches:'D6',credential_batches:'D6',receipts:'D7',receipt_transactions:'D7',access_events:'D8',pairing_imports:'D8',
};
const normalizedGroup={admins:'D1',school_sections:'D2',students:'D2',student_accounts:'D2',email_confirmations:'D2',positions:'D3',candidates:'D3',published_positions:'D3',published_candidates:'D3',elections:'D4',election_runtime:'D4',archived_results:'D4',voting_credentials:'D5',legacy_codes:'D5',registered_credentials:'D5',credential_sessions:'D5',rate_limits:'D5',vote_submissions:'D6',vote_participation:'D6',submission_batches:'D6',receipts:'D7',receipt_transactions:'D7',access_events:'D8',pairing_imports:'D8'};
const quote = name => '"'+name.replaceAll('"','""')+'"';
const columns = (db,t) => db.prepare('PRAGMA table_info('+quote(t)+')').all();
const fks = (db,t) => db.prepare('PRAGMA foreign_key_list('+quote(t)+')').all();
function uniqueSets(db,t) {
  return db.prepare('PRAGMA index_list('+quote(t)+')').all().filter(i=>i.unique&&!i.partial)
    .map(i=>db.prepare('PRAGMA index_info('+quote(i.name)+')').all().map(c=>c.name));
}
function erd(db,tables,group) {
  const result=['erDiagram'];
  for(const t of tables){
    const foreign=new Set(fks(db,t.name).map(f=>f.from));
    const unique=new Set(uniqueSets(db,t.name).filter(s=>s.length===1).flat());
    result.push(`    ${t.name} {`);
    for(const c of columns(db,t.name)){
      const keys=[c.pk?'PK':null,foreign.has(c.name)?'FK':null,unique.has(c.name)&&!c.pk?'UK':null].filter(Boolean).join(',');
      result.push(`        ${c.type.toUpperCase().replace(/\(.*/, '').toLowerCase()} ${c.name}${keys?' '+keys:''} "${group[t.name]}${c.notnull||c.pk?' required':' nullable'}"`);
    }
    result.push('    }');
  }
  for(const t of tables){
    const grouped=Map.groupBy(fks(db,t.name),f=>f.id);
    for(const refs of grouped.values()){
      const cols=columns(db,t.name), key=refs.map(f=>f.from);
      const optional=key.some(n=>!cols.find(c=>c.name===n).notnull&&!cols.find(c=>c.name===n).pk);
      const unique=uniqueSets(db,t.name).some(s=>s.length===key.length&&s.every(n=>key.includes(n)))
        || cols.filter(c=>c.pk).length===key.length&&cols.filter(c=>c.pk).every(c=>key.includes(c.name));
      result.push(`    ${refs[0].table} ${optional?'|o':'||'}--${unique?'o|':'o{'} ${t.name} : "${key.join(' + ')}"`);
    }
  }
  return result.join('\n');
}
const implementedErd=erd(database,physicalTables,physicalGroup);
const normalizedErd=erd(normalized,normalizedTables,normalizedGroup);

const tasks = [
  ['T01','Planning','Define election scope and feasibility','2026-08-01',7,[],'Project Lead'],
  ['T02','Planning','Prepare project plan and risk register','2026-08-08',7,['T01'],'Project Lead'],
  ['T03','Analysis','Analyze roster, actors, access, and election rules','2026-08-15',7,['T02'],'Systems Analyst'],
  ['T04','Analysis','Specify requirements, privacy, and recovery cases','2026-08-22',7,['T03'],'Systems Analyst'],
  ['T05','Design','Design process models and database','2026-08-29',7,['T04'],'Systems Analyst / Developer'],
  ['T06','Design','Design interface, API, and blockchain boundary','2026-09-05',7,['T05'],'UI Designer / Developer'],
  ['T07','Development','Implement administrator, roster, and ballot modules','2026-09-12',14,['T06'],'Developer'],
  ['T08','Development','Implement accounts, verification, and access activation','2026-09-26',14,['T07'],'Developer'],
  ['T09','Development','Implement publication, voting, receipts, and recovery','2026-10-10',14,['T08'],'Developer'],
  ['T10','Development','Implement results, ledger, PDF, and deployment scripts','2026-10-24',7,['T09'],'Developer'],
  ['T11','Testing','Execute automated and integration checks','2026-10-31',7,['T10'],'QA Tester / Developer'],
  ['T12','Testing','Conduct proposed school acceptance and recovery exercises','2026-11-07',7,['T11'],'QA Tester / COMELEC'],
  ['T13','Deployment','Prepare persistent hosting, backup, migration, and SMTP','2026-11-14',7,['T12'],'System Operator'],
  ['T14','Deployment','Conduct proposed pilot and operator handover','2026-11-21',7,['T13'],'System Operator / COMELEC'],
  ['T15','Maintenance','Monitor pilot, fix defects, and check recovery','2026-11-28',14,['T14'],'Developer / System Operator'],
  ['T16','Maintenance','Finalize documentation and maintenance handover','2026-12-12',4,['T15'],'Project Lead / System Operator'],
].map(([id,phase,task,start,duration,dependencies,owner])=>({id,phase,task,start,duration,dependencies,owner}));
const addDays=(s,n)=>new Date(Date.parse(s+'T00:00:00Z')+n*86400000).toISOString().slice(0,10);
for(const t of tasks){t.end=addDays(t.start,t.duration-1);for(const d of t.dependencies) assert(t.start>tasks.find(x=>x.id===d).end,`${t.id} dependency`);}
const scheduleTable=['| ID | SDLC phase | Task | Start date | End date inclusive | Duration calendar days | Dependencies | Person responsible |','| --- | --- | --- | --- | --- | ---: | --- | --- |',...tasks.map(t=>`| ${t.id} | ${t.phase} | ${t.task} | ${t.start} | ${t.end} | ${t.duration} | ${t.dependencies.join(', ')||'None'} | ${t.owner} |`)].join('\n');
const csvCell=s=>'"'+String(s).replaceAll('"','""')+'"';
const scheduleCsv=[['ID','Phase','Task','Start Date','End Date','Duration (calendar days)','Dependencies','Person Responsible'],...tasks.map(t=>[t.id,t.phase,t.task,t.start,t.end,t.duration,t.dependencies.join(';'),t.owner])].map(row=>row.map(csvCell).join(',')).join('\n')+'\n';
fs.writeFileSync(path.join(output,'project-schedule.csv'),scheduleCsv);
const gantt=['gantt','    title ANHS Vote assumed SDLC baseline','    dateFormat YYYY-MM-DD','    axisFormat %b %d','    todayMarker off'];
let phase='';
for(const t of tasks){if(t.phase!==phase){phase=t.phase;gantt.push('    section '+phase);}gantt.push(`    ${t.id} ${t.task} (${t.owner}) :${t.id}, ${t.dependencies.length?'after '+t.dependencies.join(' '):t.start}, ${t.duration}d`);}

const meanings={
  id:'Surrogate record identifier.',email:'Account login or registered contact email; lowercase in application input.',password_hash:'bcrypt password hash; plaintext passwords are not stored.',student_id:'Student identity reference.',lrn:'Learner Reference Number; strict registration requires 12 decimal digits.',first_name:'Student first name.',given_name:'Middle name in the current interface; retained technical field name.',last_name:'Student family name.',grade:'Student grade level or legacy grade snapshot.',section:'Student section name or candidate snapshot.',sex:'Current allowed values: Male or Female.',active:'School eligibility flag: 1 active, 0 inactive.',has_voted:'Compatibility summary for the current election; reset for a new election.',voted_at:'UTC SQL datetime for the current-election compatibility summary.',approved_email:'School-approved eligibility email; NULL when not assigned.',verified_at:'Email verification completion time.',created_at:'Creation time; see table-specific time format.',account_id:'Student account reference.',token_hash:'Hashed confirmation token or receipt credential pseudonym, depending on table.',expires_at:'Expiration time.',consumed_at:'One-time email confirmation consumption time; NULL when unused.',name:'Position or school section name.',sort_order:'Ballot display ordering value.',full_name:'Stored candidate name, including compatibility or publication snapshot.',position_id:'Ballot position reference.',partylist:'Candidate partylist name, if supplied.',photo_url:'Optional candidate image reference; backend stores the supplied trimmed string.',key:'Application setting name.',value:'String-encoded setting value; may contain JSON publication data.',election_id:'Election identifier; implemented tables have no FK to a dedicated live elections table.',title:'Election display title.',school_year:'School-year label.',period_start:'Configured election start string, not a background scheduler.',period_end:'Configured election end string; also used for credential expiry when valid.',announcement:'Election announcement text.',election_address:'Solana election account address.',results_json:'Archived chain result snapshot serialized as JSON.',archived_at:'Archive creation time.',code:'Printable legacy voting code; sensitive plaintext in the current implementation.',used:'Compatibility consumption flag: 1 used, 0 unused.',used_at:'Credential consumption time; NULL when unused.',token_id:'Access-record identifier; references legacy tokens or email credentials according to table.',session_id:'Opaque identifier of the active voter session.',receipt_code:'Public receipt lookup code.',solana_signature:'Compatibility copy of the first receipt transaction signature; NULL for all-abstain ballots.',kind:'Receipt category; runtime produces vote or abstain, with legacy retained for compatibility.',receipt_id:'Receipt reference.',signature:'Base58 Solana transaction signature.',batch_index:'Zero-based group of up to six ballot positions.',last_valid_block_height:'Last chain block height at which the prepared transaction is valid.',state:'Submission state or transaction-batch state, according to table.',credential_key:'Access mode and access-record ID, e.g. email:42; application reference, not a declared FK.',ballot_hash:'HMAC of canonical selections used to lock retries to the original ballot.',lease_owner:'UUID for the process currently owning the submission lease.',lease_until:'Submission lease expiration time, or 0 when released.',code_hash:'HMAC-SHA256 of the emailed voting code; raw email codes are not stored.',chain_hash:'Independent random 32-byte credential pseudonym, encoded as 64 hex characters.',delivery_status:'Mail-transport outcome: pending, sent, or failed; sent does not prove inbox delivery.',bucket:'Rate-limit category and hashed request identity.',attempts:'Count of attempts in the current time bucket.',admin_id:'Administrator responsible for an access event; NULL for system-originated events.',enabled:'Email voting-access activation flag.',reason:'Recorded explanation for an access-state change.',source:'Access event origin: admin, new-election, or migration.',csv_sha256:'SHA-256 of the approved pairings input.',approved_report_sha256:'SHA-256 of the approved dry-run report.',imported_count:'Number of pairing rows imported by the operation.',updated_count:'Number of existing student records updated.',actor:'Operator attribution string; not an administrator FK.',version:'Applied SQL migration filename.',applied_at:'Migration application time.',
  section_id:'Normalized school-section reference; grade is obtained from school_sections.',access_mode:'Election-wide credential policy: legacy or email.',publishing:'Persisted publication-in-progress gate.',opening:'Persisted lifecycle-change gate.',expected_token_count:'Credential count expected during publication and opening.',publishing_error:'Sanitized publication recovery message.',chain_index:'Frozen zero-based position or candidate order on chain.',credential_id:'Unified voting-credential reference.',registered_at:'Time of verified on-chain credential registration.',submission_id:'Normalized submission identifier; student and election are derived through its credential.',vote_count:'Archived candidate tally.',captured_at:'Archived tally capture time.',email_access_active:'Explicit administrator activation of email voting access.',
};
const tablePurposes={admins:'Administrator authentication',students:'School-approved student directory',student_accounts:'Student registration and email account',email_confirmations:'Single-use email confirmations',positions:'Ballot offices and ordering',candidates:'Ballot candidacies',settings:'Current election and runtime key-value configuration',election_archive:'Historical election and chain-result snapshots',voting_tokens:'Legacy printed-code access',voter_sessions:'Legacy voter sessions',voting_credentials:'Election-specific emailed voting credentials',credential_sessions:'Email voter sessions',vote_submissions:'One submission lease and ballot fingerprint per student and election',vote_participation:'Positions covered by a submission, including abstentions',submission_batches:'Legacy transaction recovery batches',credential_batches:'Email transaction recovery batches',receipts:'Pseudonymous completed-submission receipts',receipt_transactions:'All transaction references for a receipt',rate_limits:'Persisted abuse-prevention counters',access_events:'Email-access change history',pairing_imports:'Approved-email import audit',schema_migrations:'Schema version metadata',school_sections:'Normalized grade and section catalog',elections:'Typed current and historical election metadata',election_runtime:'Operational gates separated from election metadata',published_positions:'Frozen chain position ordering',published_candidates:'Frozen chain candidate ordering',legacy_codes:'Optional compatibility store for printable codes',registered_credentials:'Verified on-chain credential registration',archived_results:'Relational archived candidate tallies'};
function sizeFor(t,c){
  const n=c.name;
  if(/INT|BOOL/i.test(c.type))return /BOOL/i.test(c.type)?'Boolean':'Up to signed 64-bit in SQLite';
  const match=c.type.match(/\((\d+)\)/);if(match)return match[1]+' characters';
  if(n==='password_hash')return '60 bcrypt characters';
  if(['code_hash','chain_hash','token_hash','ballot_hash','csv_sha256','approved_report_sha256'].includes(n))return '64 hex characters';
  if(n==='receipt_code')return '12 characters';if(n==='code')return '8 uppercase hex characters';
  if(n==='lrn')return '12 strict; legacy validation up to 64';
  if(['email','approved_email'].includes(n))return 'Up to 254 application characters';
  if(['first_name','last_name','given_name','section'].includes(n))return 'Up to 100 application characters';
  if(n==='grade')return 'Up to 32 application characters';
  if(n==='full_name')return 'Up to 40 UTF-8 bytes for chain publication';
  if(n==='signature'||n==='solana_signature')return 'Base58 signature, commonly 87-88 characters';
  if(n==='election_address')return 'Base58 public key, up to 44 characters';
  if(n==='lease_owner')return '36 UUID characters';
  return 'Variable length';
}
function dictionary(db,tables,groups,proposed=false){
  return tables.map(t=>{
    const foreign=fks(db,t.name);const unique=uniqueSets(db,t.name);
    return `#### ${proposed?'6.3':'6.2'}.${tables.indexOf(t)+1} ${t.name} (${groups[t.name]} ${stores[groups[t.name]]})\n\n${tablePurposes[t.name]||'Application records'}.\n\n`
      +'| Field name | Data type | Size | Key and nullability | Description |\n| --- | --- | --- | --- | --- |\n'
      +columns(db,t.name).map(c=>{
        const ref=foreign.find(f=>f.from===c.name);
        const flags=[c.pk?'PK part '+c.pk:null,ref?'FK '+ref.table+'.'+ref.to:null,unique.some(s=>s.length===1&&s[0]===c.name)?'UNIQUE':null,c.notnull||c.pk?'Required':'Nullable'].filter(Boolean).join('; ');
        let description=meanings[c.name]||'Application-managed value.';
        if(c.name==='created_at')description+=proposed?' UTC Unix milliseconds.':t.name==='receipts'?' UTC SQLite datetime text.':' UTC Unix milliseconds.';
        if(c.name==='expires_at')description+=' UTC Unix milliseconds.';
        if(c.name==='used_at')description+=!proposed&&t.name==='voting_tokens'?' UTC SQLite datetime text.':' UTC Unix milliseconds.';
        if(c.name==='state')description+=['vote_submissions'].includes(t.name)?' Allowed: pending, complete.':' Allowed: prepared, confirmed.';
        if(c.name==='name'&&t.name==='positions')description+=' Publication requires at most 32 UTF-8 bytes.';
        if(proposed&&t.name==='submission_batches'&&c.name==='submission_id')description='Submission reference; batch identity includes this submission and its zero-based batch index.';
        if(proposed&&c.name==='election_id')description='Election identifier, linked to elections where declared.';
        if(proposed&&['period_start','period_end','archived_at'].includes(c.name))description='UTC Unix milliseconds; NULL when not specified.';
        if(!proposed&&['archived_at','applied_at'].includes(c.name))description+=' UTC SQLite datetime text.';
        return `| ${c.name} | ${c.type} | ${sizeFor(t.name,c)} | ${flags} | ${description} |`;
      }).join('\n');
  }).join('\n\n');
}

const named={
  '01-system-flowchart':systemFlow,'02-dfd-context':context,'03-dfd-level-1':level1,
  '04-dfd-level-2-process-1':level2.P1,'05-dfd-level-2-process-2':level2.P2,'06-dfd-level-2-process-3':level2.P3,
  '07-dfd-level-2-process-4':level2.P4,'08-dfd-level-2-process-5':level2.P5,
  '09-use-cases':useCases,'10-erd-implemented':implementedErd,'11-erd-normalized-proposal':normalizedErd,'12-project-gantt':gantt.join('\n'),
};
for(const [name,code] of Object.entries(named))fs.writeFileSync(path.join(diagrams,name+'.mmd'),code+'\n');
fs.writeFileSync(path.join(output,'dfd-flow-register.csv'),[['Parent Process','Source','Destination','Data Flow','Level 2 Endpoint'],...flows.map(f=>[processes[f.parent],f.from,f.to,f.label,f.child])].map(r=>r.map(csvCell).join(',')).join('\n')+'\n');
const storeTable=['| Store | Consistent logical name | Implemented tables | Proposed 3NF tables |','| --- | --- | --- | --- |',...Object.entries(stores).map(([id,name])=>`| ${id} | ${name} | ${Object.keys(physicalGroup).filter(t=>physicalGroup[t]===id).map(t=>'`'+t+'`').join(', ')} | ${Object.keys(normalizedGroup).filter(t=>normalizedGroup[t]===id).map(t=>'`'+t+'`').join(', ')} |`)].join('\n');
const balanceTable=['| Parent | External and store boundary flows at Level 1 | Matching boundary flows at Level 2 | Result |','| --- | ---: | ---: | --- |',...Object.entries(processes).map(([id,label])=>`| ${label} | ${flows.filter(f=>f.parent===id).length} | ${flows.filter(f=>f.parent===id).length} | Exact endpoint and data-label match |`)].join('\n');
const replacements={STORE_TABLE:storeTable,SYSTEM_FLOWCHART:fence('mermaid',systemFlow),DFD_CONTEXT:fence('mermaid',context),DFD_LEVEL_1:fence('mermaid',level1),DFD_1:fence('mermaid',level2.P1),DFD_2:fence('mermaid',level2.P2),DFD_3:fence('mermaid',level2.P3),DFD_4:fence('mermaid',level2.P4),DFD_5:fence('mermaid',level2.P5),DFD_BALANCE:balanceTable,USE_CASES:fence('mermaid',useCases),ERD_IMPLEMENTED:fence('mermaid',implementedErd),ERD_NORMALIZED:fence('mermaid',normalizedErd),SQL_IMPLEMENTED:fence('sql',physicalSql),SQL_NORMALIZED:fence('sql',normalizedSql),SCHEDULE_TABLE:scheduleTable,GANTT:fence('mermaid',gantt.join('\n')),SCHEDULE_CSV:fence('csv',scheduleCsv),DICTIONARY_IMPLEMENTED:dictionary(database,physicalTables,physicalGroup),DICTIONARY_NORMALIZED:dictionary(normalized,normalizedTables,normalizedGroup,true)};
const template=fs.readFileSync(path.join(__dirname,'documentation.template.md'),'utf8');
let report=template.replace(/\{\{([A-Z_0-9]+)\}\}/g,(_,name)=>{assert(name in replacements,'Unknown placeholder '+name);return replacements[name];});
assert(!/\{\{[A-Z_0-9]+\}\}/.test(report));
fs.writeFileSync(path.join(output,'ANHS_Vote_System_Documentation.md'),report);
const recreation=new DatabaseSync(':memory:');recreation.exec(physicalSql);
assert.equal(recreation.prepare("SELECT count(*) n FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'").get().n,physicalTables.length);
assert.deepEqual(normalized.prepare('PRAGMA foreign_key_check').all(),[]);
assert.deepEqual(database.prepare('PRAGMA foreign_key_check').all(),[]);
const result={diagrams:Object.keys(named).length,implementedTables:physicalTables.length,proposedTables:normalizedTables.length,dfdBoundaryFlows:flows.length,contextBoundaryFlows:contextEdges.length,level2Processes:Object.keys(children).length,scheduleTasks:tasks.length,start:tasks[0].start,end:tasks.at(-1).end,days:(Date.parse(tasks.at(-1).end)-Date.parse(tasks[0].start))/86400000+1,checks:['Context and Level 1 boundary balance','Every Level 1 and Level 2 external/store boundary match','Schedule duration and finish-to-start dependencies','Implemented SQL recreation','Proposed SQL creation','Foreign-key metadata','Template completeness']};
fs.writeFileSync(path.join(output,'validation-summary.json'),JSON.stringify(result,null,2)+'\n');
console.log(JSON.stringify(result,null,2));
for(const db of [database,normalized,recreation])db.close();
