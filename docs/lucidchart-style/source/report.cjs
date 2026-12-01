// node docs/lucidchart-style/source/report.cjs <tools-directory>
const fs=require('node:fs'),path=require('node:path');
const {pathToFileURL}=require('node:url');
const {createRequire}=require('node:module');
const out=path.resolve(__dirname,'..'),root=path.resolve(out,'../..');
const dep=createRequire(path.join(path.resolve(process.argv[2]),'package.json'));
const {manifest,captions,schedule,relationships,tableCount,foreignKeyCount}=JSON.parse(fs.readFileSync(path.join(out,'manifest.json'),'utf8'));
const esc=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
const software=[
 ['Microsoft Windows 11 Pro','64-bit; detected workstation OS','Operating system used to run the local project and development tools.'],
 ['Node.js / npm','24.11.0 / 11.6.1; detected locally','Runs the Express backend and development scripts; npm installs packages and executes builds and tests.'],
 ['React / React DOM','19.3.0; web lockfile','Builds the voter, administrator and public interfaces. The active frontend is web/.'],
 ['React Router DOM','7.18.4; web lockfile','Handles browser navigation between public, voter and administrator pages.'],
 ['Vite / React plugin','8.3.2 / 6.1.2; web lockfile','Provides the frontend development server and production bundle.'],
 ['Express','5.2.1; server lockfile','Defines HTTP routes, middleware, authentication checks and election API responses.'],
 ['SQLite / node:sqlite','Built into the installed Node.js runtime','Stores students, accounts, ballot data, access sessions, submission recovery and receipts in a local database file.'],
 ['JavaScript / JSX / HTML / CSS','Project source formats','Implement server logic, component markup, browser page structure and styling.'],
 ['Solana Devnet','Configured development network; service, not a package version','Executes the deployed election program and supplies election state, selected-vote records and tallies. The server wallet signs transactions.'],
 ['Rust / Cargo','Rust 2021 edition; workspace minimum Rust 1.89.0','Source language and build tooling for the Solana program. This is a source requirement, not a detected local compiler version.'],
 ['Anchor','anchor-lang 1.1.2; server @anchor-lang/core 1.2.0','Program framework and backend client for election setup, credential registration and voting instructions.'],
 ['Nodemailer / SMTP','10.6.0; server lockfile','Sends confirmation links and voting credentials. Local development also supports an email catcher; the actual SMTP provider is configuration dependent.'],
 ['bcryptjs','3.0.3; server lockfile','Hashes and verifies administrator and student account passwords.'],
 ['jsonwebtoken / Node crypto','9.0.3 / built-in module','Supports signed access tokens, random credentials, credential hashing and submission fingerprints.'],
 ['csv-parse','7.0.3; server lockfile','Parses student roster and approved-email pairing CSV files.'],
 ['jsPDF','4.2.1; web lockfile','Exports printable voting-code tickets for legacy access mode.'],
 ['dotenv','18.0.5; server lockfile','Loads local runtime configuration such as database, email and blockchain settings.'],
 ['concurrently','10.0.5; root lockfile','Starts the backend and frontend together during development.'],
 ['Git','2.56.0.windows.2; detected locally','Tracks source history and supports transferring source changes between development environments.'],
 ['Visual Studio Code','Editor identified by the supplied IDE context; version unverified','Used for inspecting and editing project source and SQL documentation.'],
 ['Google Chrome','157.0.8103.79; installed executable','Browser available on this workstation; used to render and verify this documentation. Voter and administrator access require a suitable modern browser.'],
 ['Deployment tooling','Docker, DockHosting and alwaysdata documented in repository','Alternative deployment paths are supplied. The live hosting provider and allocated server resources were not verified.'],
];
const hardware=[
 ['Development / local administration computer','Intel Core i5-8250U CPU @ 1.60 GHz','Runs source editing, Node.js, frontend builds and local application processes.'],
 ['Physical memory','8,494,747,648 bytes (about 7.91 GiB usable)','Detected system memory; this is an observed specification, not a tested minimum.'],
 ['Project storage','C: volume: 254,896,238,592 bytes (about 237.39 GiB)','Holds the project, development dependencies and local files. This is volume capacity, not free space or a verified physical drive model.'],
 ['Voter / administrator devices','Browser-capable computer, tablet or smartphone','Operational device category. Specific voter models, counts and specifications were not supplied.'],
 ['Network equipment','Internet connection through router, modem or mobile data','Provides access to the hosted application; the backend needs Solana RPC and email connectivity. Exact equipment was not inventoried.'],
 ['Hosting and backup storage','Persistent application storage and a separate backup location','Needed for hosted operation and recovery. The allocated server CPU, RAM, storage and actual backup device were not established.'],
 ['Printer (optional)','Any suitable printer for generated PDF tickets','Relevant to legacy printed-code distribution. An actual printer was not detected or claimed.'],
];
const description={
 '01-development-model':'The proposed model develops the system in small, usable increments. Each increment refines requirements and design, implements functionality, tests access and election behavior, and obtains review before release. Suggested increments cover administration and ballot setup, verified access, voting and recovery, and results. The repository does not establish which formal methodology the team historically followed.',
 '02-admin-flowchart':'The administrator authenticates, prepares the student directory and ballot, configures access, publishes the election, opens and closes voting, and reviews or archives results. Failed login and incomplete publication have explicit recovery paths. A closed election is followed by a new election cycle.',
 '03-student-access-flowchart':'The access policy selects verified email credentials or an existing legacy printed code. New email registration requires eligible school records and a permitted registration window. A valid unused code and open election are required before a voter session can access the ballot. Existing verified accounts can request permitted code resends through the account workflow.',
 '04-voting-flowchart':'The voter chooses a candidate or abstains for every position, reviews the ballot, and confirms it. The backend fixes the original ballot for retries, reconciles applicable transaction batches, and finalizes participation and a receipt. An all-abstain ballot completes without a chain voting transaction. Repeated completed requests return the existing receipt.',
 '05-dfd-context':'The context diagram presents ANHS Vote as one process exchanging data with the administrator, student, public visitor, email service, Solana Devnet and local system operator. The operator represents the approved-email import utility; it is not another implemented browser login role. SQLite is inside the system boundary.',
 '08-erd-identity-ballot':'School identity is stored in students. Student accounts have a unique student reference, email confirmations belong to an account, and candidates belong to a position. A candidate may optionally reference a student; a partial unique index limits that student reference to one candidate record.',
 '09-erd-email-access':'Email credentials belong to a student and election, with one credential per student/election pair. Their sessions are optional one-to-one records, and transaction batches provide submission recovery. The token_id name in these two child tables references voting_credentials, not voting_tokens.',
 '10-erd-legacy-access':'Legacy voting_tokens retain their separate session and submission-batch tables. A legacy token may have a nullable student reference. This is the implemented compatibility path and should not be confused with the email credential tables.',
 '11-erd-submissions-receipts':'A submission is keyed by student and election. Participation records have a composite foreign key to that submission and a separate foreign key to positions. Receipts have child transaction references. No foreign key connects receipts to a submission or credential table, so no such relationship is drawn.',
 '12-erd-admin-configuration':'Access events may reference an administrator. Settings, election archives, import audits, rate limits and schema migrations have no further declared foreign keys. There is no local elections table: election_id fields are not automatically foreign keys to election_archive.',
 '13-gantt-chart':'The proposed schedule spans 12 relative weeks and is a planning example. Reviews at the end of increments guide later work; tests and documentation overlap implementation. No dates, staffing, actual progress or completed acceptance results have been invented.',
};
for(const m of manifest){if(m.name.startsWith('06'))description[m.name]='This sheet decomposes one of five Level 1 processes. Named arrows represent data exchanges with external entities or internal stores. Repeated IDs refer to the same logical entity or store across sheets. Context labels are assembled from these same external exchanges. Stores group related physical SQLite tables; they do not represent extra databases.';if(m.name.startsWith('07'))description[m.name]='The UML use cases show actor associations with the implemented application capabilities. The administrator and student are separate application roles; public access and supporting services are shown separately. Associations describe participation and do not represent execution order. Required validation and interrupted-submission behavior are detailed in the flowcharts.';}
const notes=[
 'Model and schedule status: proposed. The user supplied no development dates or mandatory development model. Confirm these items before presenting them as historical methodology.',
 'Scope: active web/ frontend, server/ API, chain/programs/voting-system program, and the supplied implemented-schema.sqlite.sql after migrations 001–003. Earlier frontend copies and the normalized proposal are excluded.',
 'ERD coverage: all 22 implemented tables and 15 declared foreign-key constraints appear across five domain sheets. Repeated student and position boxes labeled REFERENCE COPY display keys only; their full definitions appear in the identity sheet.',
 'Unique constraints: voting_credentials(student_id, election_id); receipts(election_id, token_hash); candidates.student_id WHERE NOT NULL; students.approved_email WHERE NOT NULL. Composite primary keys are shown by multiple PK fields. The ERD omits default values and CHECK expressions; consult the SQL snapshot for the exact DDL.',
 'Versions are local observations, lockfile versions or explicit source requirements, not claims about the latest software releases. Hardware descriptions distinguish detected equipment from operational device categories.',
 'The blockchain deployment uses Devnet. The inspected code does not establish cryptographic ballot secrecy; public instruction data can expose selections. Public receipt responses omit student identity and selections. No capacity benchmarks or live-host verification were performed for this document.',
];
const sources=[
 ['Project overview and requirements','../../README.md'],['Backend dependencies','../../server/package.json'],['Backend locked versions','../../server/package-lock.json'],['Frontend dependencies','../../web/package.json'],['Frontend locked versions','../../web/package-lock.json'],
 ['Implemented database snapshot','../system-documentation/implemented-schema.sqlite.sql'],['Migration definitions','../../server/migrations/'],['Student registration and confirmation','../../server/src/routes/student.js'],['Voter sessions and submission','../../server/src/routes/voter.js'],['Administrator operations','../../server/src/routes/admin.js'],['Election publication and lifecycle','../../server/src/routes/blockchain.js'],['SQLite connection','../../server/src/database.js'],['Mail transport','../../server/src/mail.js'],['Rust and Anchor program','../../chain/programs/voting-system/'],['Rust workspace requirements','../../chain/Cargo.toml']
];
function htmlTable(headers,rows){return '<table><thead><tr>'+headers.map(x=>'<th>'+esc(x)+'</th>').join('')+'</tr></thead><tbody>'+rows.map(r=>'<tr>'+r.map(x=>'<td>'+esc(x)+'</td>').join('')+'</tr>').join('')+'</tbody></table>';}
function mdTable(headers,rows){return '| '+headers.join(' | ')+' |\n| '+headers.map(()=> '---').join(' | ')+' |\n'+rows.map(r=>'| '+r.map(s=>s.replaceAll('|','/')).join(' | ')+' |').join('\n');}
const intro='ANHS Vote is a browser-based student election system for Agusan National High School. Its React interface connects to a Node.js/Express API, SQLite operational records, an email transport and a Rust/Anchor voting program on Solana Devnet. Administrators prepare elections and voting access; students submit ballots and obtain receipts; public visitors view permitted results and verify receipts.';
const model=description['01-development-model'];
const diagramHtml=manifest.map((m,i)=>`<section class="figure ${m.width>m.height?'wide':'tall'}"><div class="figure-title">Figure ${i+1}. ${esc(m.title)}</div><img src="svg/${m.name}.svg" alt="${esc(m.title)}"><p>${esc(description[m.name])}</p><div class="downloads"><a href="png/${m.name}.png">Full-resolution PNG</a> · <a href="svg/${m.name}.svg">Vector SVG</a></div></section>`).join('\n');
const html=`<!doctype html><html lang="en"><head><meta charset="utf-8"><title>ANHS Vote — Software Development Model and System Diagrams</title><style>
*{box-sizing:border-box}body{font:15px/1.55 Arial,sans-serif;color:#203349;background:#eaf0f6;margin:0}main{max-width:1250px;margin:25px auto}.page,.figure{background:white;margin:0 0 25px;padding:42px 50px}h1{font-size:32px;line-height:1.2}h2{font-size:24px;margin-top:28px}h3{font-size:19px}.kicker{color:#60748a;font-size:13px;letter-spacing:1px}.meta{color:#60748a}table{width:100%;border-collapse:collapse;font-size:13px}th,td{border:1px solid #d6e1ec;padding:9px;text-align:left;vertical-align:top}th{background:#edf5ff}tr:nth-child(even){background:#f8fafc}a{color:#315f97}.figure img{width:100%;max-height:1450px;object-fit:contain}.figure-title{font-size:20px;font-weight:700}.figure p{font-size:14px;color:#52687f}.downloads{font-size:13px}.note{padding:15px 20px;border-left:3px solid #5680b2;background:#f3f7fc}.source-list{columns:2}li{margin-bottom:9px}
@page{size:A4 portrait;margin:14mm}@page wide{size:A3 landscape;margin:12mm}@page tall{size:A3 portrait;margin:12mm}@media print{body{background:white;font-size:11pt}main{max-width:none;margin:0}.page{padding:0;margin:0;break-after:page}.figure{padding:0;margin:0;break-after:page;break-inside:avoid}.figure.wide{page:wide;height:270mm}.figure.tall{page:tall;height:393mm}.figure img{height:calc(100% - 45mm);max-height:none;display:block}.figure-title{font-size:13pt}.figure p{font-size:10pt;margin:4mm 0}.downloads{display:none}table{font-size:9pt}th,td{padding:5px}tr{break-inside:avoid}h2,h3{break-after:avoid}.source-list{columns:1}}
</style></head><body><main><section class="page"><div class="kicker">AGUSAN NATIONAL HIGH SCHOOL</div><h1>ANHS Vote<br>Software Development Model<br>and System Diagrams</h1><p class="meta">PNG and vector SVG images included</p><p>${intro}</p><h2>Software Development Model</h2><p>${model}</p><div class="note">The development model and 12-week Gantt chart are proposed planning artifacts. Actual dates and historical methodology were not supplied.</div><h2>Included diagrams</h2><p>Development model; administrator and student system flowcharts; context and Level 1 DFDs; use cases; five physical ERD sheets; and a Gantt chart. The ERD covers all ${tableCount} implemented tables and ${foreignKeyCount} declared foreign-key constraints.</p><h2>Reading the images</h2><p>Flowcharts use terminals, activities, input/output parallelograms and decision diamonds. DFDs use numbered processes, external entities and open-ended stores. Use cases use actors, ovals and a system boundary. ERDs use physical field names and crow’s-foot cardinalities. SVG copies preserve sharpness when resized; PNG files are rendered at twice the drawing dimensions.</p></section><section class="page"><h2>Software</h2><p>Names, versions and uses are based on the repository and inspected workstation.</p>${htmlTable(['Software / technology','Version / evidence','Use in ANHS Vote'],software)}</section><section class="page"><h2>Hardware</h2><p>The first three entries describe the current development workstation, observed through Windows system inventory. Other entries describe operational hardware roles where exact equipment was not established.</p>${htmlTable(['Hardware','Observed specification / category','Purpose and status'],hardware)}<h2>Methodology and interpretation notes</h2><ul>${notes.map(n=>'<li>'+esc(n)+'</li>').join('')}</ul></section>${diagramHtml}<section class="page"><h2>Source register</h2><p>Project-local evidence supports this implementation-specific report. No student records, application secrets or wallet files were read to build it.</p><ul class="source-list">${sources.map(([label,target])=>`<li><a href="${target}">${esc(label)}</a><br><small>${esc(target)}</small></li>`).join('')}</ul><h2>Declared foreign-key register</h2>${htmlTable(['Parent table','Child table','Child foreign-key field(s)'],relationships.map(r=>[r.parent,r.child,r.label]))}<h2>Rebuild</h2><p>See source/README.md. Diagram source and report source are supplied alongside the images.</p></section></main></body></html>`;
fs.writeFileSync(path.join(out,'ANHS_Vote_Development_and_Diagrams.html'),html);
const md='# ANHS Vote — Software Development Model and System Diagrams\n\n'+intro+'\n\n## Software Development Model\n\n'+model+'\n\nThe model and 12-week Gantt chart are proposed; actual project dates and methodology were not supplied.\n\n## Software\n\n'+mdTable(['Software','Version / evidence','Use'],software)+'\n\n## Hardware\n\n'+mdTable(['Hardware','Specification / category','Purpose and status'],hardware)+'\n\n## Diagrams\n\n'+manifest.map((m,i)=>`### Figure ${i+1}. ${m.title}\n\n![${m.title}](png/${m.name}.png)\n\n${description[m.name]}\n\n[Vector SVG](svg/${m.name}.svg)`).join('\n\n')+'\n\n## Interpretation notes\n\n'+notes.map(n=>'- '+n).join('\n')+'\n\n## Project sources\n\n'+sources.map(([l,t])=>`- [${l}](${t})`).join('\n')+'\n';
fs.writeFileSync(path.join(out,'ANHS_Vote_Development_and_Diagrams.md'),md);
fs.writeFileSync(path.join(out,'project-schedule.csv'),'Activity,Start week,End week,Phase\n'+schedule.map(r=>r.map(v=>'"'+String(v).replaceAll('"','""')+'"').join(',')).join('\n')+'\n');
async function main(){
 const {chromium}=dep('playwright-core');
 const browser=await chromium.launch({executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true});
 try{
  const page=await browser.newPage();const validation=[];
  for(const m of manifest){
   await page.goto(pathToFileURL(path.join(out,'svg',m.name+'.svg')).href);
   const issues=await page.evaluate(()=>{const root=document.documentElement, vb=root.viewBox.baseVal;return [...document.querySelectorAll('text')].flatMap(t=>{const b=t.getBBox(), allowed=Number(t.dataset.width);return b.width>allowed+4||b.x<0||b.y<0||b.x+b.width>vb.width||b.y+b.height>vb.height?[{text:t.textContent,width:b.width,allowed,box:{x:b.x,y:b.y,width:b.width,height:b.height}}]:[];});});
   validation.push({name:m.name,issues});
  }
  fs.writeFileSync(path.join(out,'layout-validation.json'),JSON.stringify({tables:tableCount,foreignKeys:foreignKeyCount,images:validation},null,2));
  if(validation.some(v=>v.issues.length))throw Error('Text overflow detected; inspect layout-validation.json');
  await page.goto(pathToFileURL(path.join(out,'ANHS_Vote_Development_and_Diagrams.html')).href);
  await page.evaluate(()=>Promise.all([...document.images].map(i=>i.decode())));
  const pdfBytes=await page.pdf({printBackground:true,preferCSSPageSize:true,tagged:true});
  let pdfPath=path.join(out,'ANHS_Vote_Development_and_Diagrams.pdf');
  try { fs.writeFileSync(pdfPath,pdfBytes); }
  catch(error) {
   if(!['EBUSY','EPERM'].includes(error.code))throw error;
   pdfPath=path.join(out,'ANHS_Vote_Development_and_Diagrams_Clean.pdf');
   fs.writeFileSync(pdfPath,pdfBytes);
  }
  console.log('PDF saved: '+pdfPath);
 }finally{await browser.close();}
 const {Document,Packer,Paragraph,TextRun,Table,TableRow,TableCell,ImageRun,HeadingLevel}=dep('docx');
 const p=s=>new Paragraph({children:[new TextRun({text:s,size:22})],spacing:{after:180}});
 const h=(s,level=HeadingLevel.HEADING_1)=>new Paragraph({text:s,heading:level,spacing:{before:240,after:160}});
 const dt=(headers,rows)=>new Table({rows:[headers,...rows].map((r,i)=>new TableRow({children:r.map(s=>new TableCell({children:[new Paragraph({children:[new TextRun({text:s,bold:!i,size:18})]})],shading:!i?{fill:'EDF5FF'}:undefined}))}))});
 const sections=[{children:[h('ANHS Vote — Software Development Model and System Diagrams'),p(intro),h('Software Development Model'),p(model),p('The model and 12-week Gantt chart are proposed. Actual project dates and historical methodology were not supplied.'),h('Software'),dt(['Software','Version / evidence','Use'],software),h('Hardware'),dt(['Hardware','Specification / category','Purpose and status'],hardware),h('Interpretation notes'),...notes.map(p)]}];
 for(const [i,m] of manifest.entries()){
   const landscape=m.width>m.height;const pw=landscape?23811:16838,ph=landscape?16838:23811;
   const maxW=(pw-1440)/15,maxH=(ph-3000)/15,scale=Math.min(maxW/m.width,maxH/m.height);
   sections.push({properties:{page:{size:{width:pw,height:ph},margin:{top:720,bottom:720,left:720,right:720}}},children:[h(`Figure ${i+1}. ${m.title}`),new Paragraph({children:[new ImageRun({data:fs.readFileSync(path.join(out,'png',m.name+'.png')),type:'png',transformation:{width:Math.round(m.width*scale),height:Math.round(m.height*scale)}})]}),p(description[m.name])]});
 }
 const doc=new Document({sections,creator:'ANHS Vote documentation',title:'Software Development Model and System Diagrams',styles:{default:{document:{run:{font:'Arial',size:22}}}}});
 fs.writeFileSync(path.join(out,'ANHS_Vote_Development_and_Diagrams.docx'),await Packer.toBuffer(doc));
 console.log(`Built HTML, Markdown, PDF and Word reports. Validated ${manifest.length} images with no text overflow.`);
}
main().catch(e=>{console.error(e);process.exitCode=1;});
