// Rebuild: node docs/lucidchart-style/source/build.cjs <tools-directory>
// Tools: @resvg/resvg-js, playwright-core, docx. No application data is opened.
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { createRequire } = require('node:module');
const { DatabaseSync } = require('node:sqlite');
const dep = createRequire(path.join(path.resolve(process.argv[2]), 'package.json'));
const { Resvg } = dep('@resvg/resvg-js');
const root = path.resolve(__dirname, '../../..');
const out = path.resolve(__dirname, '..');
for (const dir of ['png', 'svg', 'preview']) fs.mkdirSync(path.join(out, dir), { recursive: true });
const esc = s => String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
const C = { ink:'#203349', muted:'#60748a', line:'#657c92', blue:'#edf5ff', border:'#5680b2', green:'#edf8f2', gold:'#fff5dd', purple:'#f4f0ff' };
const manifest = [];
const captions = {};
const measure = (s, size) => [...String(s)].reduce((n,c) => n + (/W|M/.test(c)? .86 : /[il.,:;!' ]/.test(c)? .29 : /[A-Z_]/.test(c)? .66 : .56)*size,0);
function wrap(s,w,size) {
  return String(s).split('\n').flatMap(p => { const lines=[]; let line=''; for(const word of p.split(' ')){ if(line && measure(line+' '+word,size)>w){lines.push(line);line=word;}else line+=(line?' ':'')+word;}lines.push(line);return lines; });
}
class Drawing {
  constructor(name,w,h,title,subtitle) {
    Object.assign(this,{name,w,h,parts:[],labels:[]});
    this.add(`<rect width="${w}" height="${h}" fill="white"/>`);
    this.text('ANHS VOTE  /  SYSTEM DOCUMENTATION',48,40,w-96,15,'left',C.muted,true);
    this.text(title,48,83,w-96,32,'left',C.ink,true);
    this.text(subtitle,48,122,w-96,17,'left',C.muted);
    this.add(`<path d="M48 154H${w-48}" stroke="#dbe4ed"/>`);
    captions[name]={title,subtitle};
  }
  add(s){this.parts.push(s);}
  text(s,x,cy,w,size=20,align='center',color=C.ink,bold=false){
    const ls=wrap(s,w,size),lh=size*1.35, y=cy-(ls.length-1)*lh/2;
    const tx=align==='center'?x+w/2:x;
    this.add(`<text data-width="${w}" x="${tx}" y="${y}" text-anchor="${align==='center'?'middle':'start'}" font-family="Arial, sans-serif" font-size="${size}" font-weight="${bold?700:400}" fill="${color}">${ls.map((l,i)=>`<tspan x="${tx}" dy="${i?lh:0}">${esc(l)}</tspan>`).join('')}</text>`);
    this.labels.push({s,x,y,w,size});
  }
  box(x,y,w,h,label,kind='process',size=21){
    const fill=kind==='decision'?C.gold:kind==='terminal'?C.green:kind==='entity'?'#f5f7fa':C.blue;
    if(kind==='decision')this.add(`<polygon points="${x+w/2},${y} ${x+w},${y+h/2} ${x+w/2},${y+h} ${x},${y+h/2}" fill="${fill}" stroke="${C.border}" stroke-width="1.6"/>`);
    else if(kind==='io')this.add(`<polygon points="${x+20},${y} ${x+w},${y} ${x+w-20},${y+h} ${x},${y+h}" fill="${C.green}" stroke="${C.border}" stroke-width="1.6"/>`);
    else this.add(`<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${kind==='terminal'?h/2:kind==='entity'?0:10}" fill="${fill}" stroke="${C.border}" stroke-width="1.6"/>`);
    this.text(label,x+(kind==='decision'?w*.22:20),y+h/2+size*.32,w-(kind==='decision'?w*.44:40),size);
    return {x,y,w,h};
  }
  line(pts,label='',lx=0,ly=0,lw=160,arrow=true,dashed=false){
    this.add(`<polyline points="${pts.map(p=>p.join(',')).join(' ')}" fill="none" stroke="${C.line}" stroke-width="1.7"${arrow?' marker-end="url(#arrow)"':''}${dashed?' stroke-dasharray="7 5"':''}/>`);
    if(label)this.text(label,lx,ly,lw,16,'center',C.muted);
  }
  oval(x,y,w,h,s){this.add(`<ellipse cx="${x+w/2}" cy="${y+h/2}" rx="${w/2}" ry="${h/2}" fill="${C.blue}" stroke="${C.border}" stroke-width="1.6"/>`);this.text(s,x+w*.12,y+h/2+6,w*.76,20);}
  actor(x,y,s){this.add(`<g stroke="${C.ink}" stroke-width="2" fill="none"><circle cx="${x}" cy="${y}" r="17"/><path d="M${x} ${y+17}v60m-32-38h64m-32 38l-27 38m27-38l27 38"/></g>`);this.text(s,x-120,y+150,240,20,'center',C.ink,true);}
  store(x,y,w,h,s){this.add(`<path d="M${x+w} ${y}H${x}V${y+h}H${x+w} M${x+52} ${y}V${y+h}" fill="white" stroke="${C.border}" stroke-width="1.6"/>`);const a=s.indexOf(' ');this.text(s.slice(0,a),x+4,y+h/2+5,44,16,'center',C.muted,true);this.text(s.slice(a+1),x+65,y+h/2+5,w-78,18);}
  save(){
    const svg=`<svg xmlns="http://www.w3.org/2000/svg" width="${this.w}" height="${this.h}" viewBox="0 0 ${this.w} ${this.h}"><defs><marker id="arrow" markerWidth="10" markerHeight="8" refX="9" refY="4" orient="auto" markerUnits="userSpaceOnUse"><path d="M0 0L9 4L0 8Z" fill="${C.line}"/></marker></defs>${this.parts.join('\n')}</svg>`;
    fs.writeFileSync(path.join(out,'svg',this.name+'.svg'),svg);
    const width=Math.round(this.w*2);
    fs.writeFileSync(path.join(out,'png',this.name+'.png'),new Resvg(svg,{fitTo:{mode:'width',value:width},font:{loadSystemFonts:true}}).render().asPng());
    fs.writeFileSync(path.join(out,'preview',this.name+'.png'),new Resvg(svg,{fitTo:{mode:'width',value:1200},font:{loadSystemFonts:true}}).render().asPng());
    manifest.push({name:this.name,title:captions[this.name].title,width:width,height:this.h*2});
  }
}
// Development model: an explicit proposal, not an invented project history.
{
  const d=new Drawing('01-development-model',1600,870,'Software development model','Proposed iterative and incremental model • Confirm against the approved research methodology.');
  const stages=[['01  Requirements','Eligibility, election rules,\nusers and acceptance criteria'],['02  Design','Interfaces, data model,\nAPI and blockchain boundary'],['03  Implement','Build one usable increment\nof the election system'],['06  Operate and improve','Monitor, maintain, back up\nand refine the next increment'],['05  Review and release','Review with school users;\ndeploy an accepted increment'],['04  Test','Check access, vote recovery,\nreceipts and result behavior']];
  const pos=[[70,240],[610,240],[1150,240],[70,540],[610,540],[1150,540]];
  stages.forEach(([title,body],i)=>{const [x,y]=pos[i];d.box(x,y,380,150,'');d.text(title,x+20,y+47,340,24,'center',C.ink,true);d.text(body,x+20,y+103,340,19);});
  d.line([[450,315],[610,315]]);d.line([[990,315],[1150,315]]);d.line([[1340,390],[1340,540]]);d.line([[1150,615],[990,615]]);d.line([[610,615],[450,615]]);d.line([[260,540],[260,450],[35,450],[35,200],[260,200],[260,240]],'Next iteration',45,473,185);
  d.text('Suggested increments: 1  Administration and ballot   →   2  Verified access   →   3  Voting and recovery   →   4  Results and reporting',70,770,1460,20);
  d.save();
}
function flow(name,title,sub,rows,branches=[],extras=()=>{}){
  const step=145,x=420,w=480,top=205,h=92,H=top+rows.length*step+100;
  const d=new Drawing(name,1400,H,title,sub);
  rows.forEach(([kind,s],i)=>{const y=top+i*step;d.box(x,y,w,h,s,kind,20);if(i<rows.length-1)d.line([[660,y+h],[660,y+step]],kind==='decision'?'Yes':'',680,y+h+28,60);});
  branches.forEach(([i,s,target])=>{const cy=top+i*step+46;d.box(1030,cy-42,320,84,s,'terminal',18);d.line([[900,cy],[1030,cy]],'No',922,cy-15,80);if(target!==undefined){const ty=top+target*step+24;d.line([[1190,cy-42],[1190,ty-35],[950,ty-35],[950,ty],[900,ty]],'Retry',1200,ty+6,100);}});
  extras(d,top,step);d.save();
}
flow('02-admin-flowchart','System flowchart — Administrator','Preparation, publication and election completion; a closed election is not reopened.',[
  ['terminal','Start'],['io','Enter administrator credentials'],['decision','Valid login?'],['process','Manage students, positions and candidates'],['process','Prepare eligible access and election settings'],['process','Publish election; verify blockchain setup'],['decision','Publication complete?'],['process','Open voting after credential checks'],['process','Close voting at the end of the election'],['process','Inspect results and ledger; archive election'],['terminal','End / prepare the next election']
],[[2,'Show login error',1],[6,'Keep publication plan; resume',5]]);
flow('03-student-access-flowchart','System flowchart — Student access','Email mode is the default for new elections; legacy elections may retain printed voting codes.',[
  ['terminal','Start: obtain an election voting code'],['decision','Email access mode?'],['process','Register using school identity and approved email'],['decision','Eligible and registration permitted?'],['process','Confirm the single-use email verification link'],['io','Receive election-specific voting code'],['process','Enter code while the election is open'],['decision','Valid, unused code and active student?'],['terminal','Create voter session; continue to ballot']
],[[3,'Show access status; contact administrator'],[7,'Show access error; retry when eligible']],(d,t,s)=>{
  d.box(55,t+s-3,275,98,'Receive assigned legacy printed code','io',19);
  d.line([[420,t+s+46],[330,t+s+46]],'No',338,t+s+23,70);
  d.line([[192,t+s+95],[192,t+6*s+46],[420,t+6*s+46]],'Legacy path',55,t+5*s+45,120);
});
flow('04-voting-flowchart','System flowchart — Ballot submission','Abstentions produce no vote instruction; all-abstain ballots still consume access and receive a receipt.',[
  ['terminal','Continue from a valid voter session'],['io','Choose a candidate or abstain for each position'],['decision','Confirm reviewed ballot?'],['process','Validate eligibility; lock the original ballot'],['decision','Any candidate selections?'],['process','Submit or reconcile Solana transaction batches'],['decision','All applicable batches confirmed?'],['process','Consume access; save participation and receipt'],['io','Display receipt and transaction references'],['terminal','End']
],[[2,'Return to ballot review',1],[6,'Pending; resume the original ballot',5]],(d,t,s)=>{
  d.line([[420,t+4*s+46],[210,t+4*s+46],[210,t+7*s+46],[420,t+7*s+46]],'No: all abstain',55,t+4*s+15,220);
  d.text('An existing completed receipt is returned on a repeated submission request.',55,t+8*s+40,290,18,'left',C.muted);
});
// Canonical summarized DFD. Each external boundary pair is reused in context and Level 1.
const external={A:'Administrator / COMELEC',S:'Student Voter',V:'Public Visitor',M:'Email Service',B:'Solana Devnet',O:'System Operator'};
const stores={D1:'Administrator records',D2:'Student identity records',D3:'Ballot records',D4:'Election records',D5:'Voting access records',D6:'Submission records',D7:'Receipt records',D8:'Access and import audits'};
const groups=[
  {id:'1.0',title:'Manage identity and voting access',pairs:[['A','Credentials / access requests','Session / access status'],['S','Registration / access details','Access status / voter session'],['M','Mail transport status','Confirmation / code messages'],['B','Registration window status','Registration window queries'],['D1','Authentication records',''],['D2','School identity records','Account / confirmation updates'],['D4','Access policy','Access settings'],['D5','Credential / session records','Credential / session updates'],['D6','Submission state',''],['D8','Access event history','Access event record']]},
  {id:'2.0',title:'Manage directory and ballot',pairs:[['A','Directory / ballot data','Validation report'],['O','Approved email pairings','Pairing import report'],['D2','Student records','Student / pairing updates'],['D3','Position / candidate records','Ballot updates'],['D4','Publication lock',''],['D8','','Import audit record']]},
  {id:'3.0',title:'Manage election lifecycle',pairs:[['A','Settings / lifecycle requests','Election lifecycle report'],['B','Election / transaction status','Election setup instructions'],['D2','Eligibility summary','Participation reset'],['D3','Publication ballot records',''],['D4','Settings / archive records','Election / archive updates'],['D5','Eligible credentials','New election session reset'],['D8','','New election access event']]},
  {id:'4.0',title:'Process ballot submission',pairs:[['S','Voter session / ballot','Submission status / receipt'],['B','Vote / transaction status','Vote transactions / queries'],['D2','Eligibility / participation','Participation summary'],['D3','Published ballot records',''],['D4','Election state / ballot map',''],['D5','Credential / session','Consumed credential'],['D6','Submission / batch records','Submission / batch updates'],['D7','Existing receipt','Receipt / transaction records']]},
  {id:'5.0',title:'Provide results and verification',pairs:[['A','Results / audit requests','Results / audit report'],['V','Results / receipt requests','Public information / receipt status'],['B','Tallies / signature status','Results / signature queries'],['D2','Participation counts',''],['D3','Ballot summary',''],['D4','Election / archive records',''],['D5','Access totals',''],['D7','Receipt records','']]}
];
{
 const d=new Drawing('05-dfd-context',1800,1300,'Data flow diagram — Context (Level 0)','One system process; databases are internal. Labels summarize the same boundary exchanges used in Level 1.');
 d.box(700,230,400,880,'0\nANHS Vote\n\nSchool election system','process',28);
 [['A',70,230],['S',70,535],['V',70,840],['M',1430,230],['B',1430,535],['O',1430,840]].forEach(([id,x,y])=>{
   d.box(x,y,300,120,external[id],'entity',22);
   const inputs=groups.flatMap(g=>g.pairs.filter(p=>p[0]===id).map(p=>p[1])).filter(Boolean).join('\n');
   const outputs=groups.flatMap(g=>g.pairs.filter(p=>p[0]===id).map(p=>p[2])).filter(Boolean).join('\n');
   const left=x<700, x1=left?370:1100,x2=left?700:1430,lx=left?385:1115;
   d.line(left?[[x1,y+36],[x2,y+36]]:[[x2,y+36],[x1,y+36]]);
   d.line(left?[[x2,y+84],[x1,y+84]]:[[x1,y+84],[x2,y+84]]);
   d.text(inputs,lx,y-18,x2-x1-30,id==='B'?13:14,'center',C.muted);
   d.text(outputs,lx,y+160,x2-x1-30,id==='B'?13:14,'center',C.muted);
 });d.save();
}
// Readable process panels: repeated store/entity IDs denote the same logical node.
for(const [sheet,gs] of groups.map((g,i)=>[i+1,[g]])){
 let y=220;const row=155, gaps=100;
 const total=gs.reduce((sum,g)=>sum+g.pairs.length*row+gaps,0);
 const d=new Drawing(`06${String.fromCharCode(96+sheet)}-dfd-level-1`,1800,220+total+60,`Data flow diagram — Level 1 / Sheet ${sheet} of 5`,'Gane–Sarson notation • Repeated IDs denote the same entity or store; arrows represent data, not execution order.');
 for(const g of gs){
   const ph=g.pairs.length*row-35;d.box(700,y,400,ph,'');d.text(g.id,725,y+48,350,30,'center',C.ink,true);d.text(g.title,730,y+ph/2,340,28,'center',C.ink,true);
   g.pairs.forEach(([id,input,output],i)=>{
     const py=y+i*row+25, left=!!external[id],x=left?50:1450,w=300;
     if(left)d.box(x,py,w,92,external[id],'entity',20);else d.store(x,py,w,92,id+' '+stores[id]);
     const near=left?350:1100,far=left?700:1450,lx=left?365:1115;
     if(input)d.line(left?[[near,py+30],[far,py+30]]:[[far,py+30],[near,py+30]],input,lx,py+13,320);
     if(output)d.line(left?[[far,py+68],[near,py+68]]:[[near,py+68],[far,py+68]],output,lx,py+103,320);
   });y+=g.pairs.length*row+gaps;
 }d.save();
}
// UML: actor association lines do not imply control flow. Split for readability.
function useSheet(name,title,actors,lists,note){
 const d=new Drawing(name,1600,1250,title,note);d.add(`<rect x="310" y="210" width="980" height="940" rx="3" fill="none" stroke="#b5c4d3" stroke-width="1.5"/>`);d.text('ANHS Vote',340,240,900,22,'left',C.ink,true);
 actors.forEach((a,i)=>{const x=i?1450:150;d.actor(x,580,a);lists[i].forEach((s,j)=>{const yy=300+j*135;const bx=i?880:380;d.oval(bx,yy,340,86,s);d.line(i?[[1430,625],[1340,625],[1340,yy+43],[1220,yy+43]]:[[170,625],[260,625],[260,yy+43],[380,yy+43]],'',0,0,0,false);});});d.save();
}
useSheet('07a-use-case-admin-student','Use case diagram — Administrator and student',['Administrator / COMELEC','Student Voter'],[
 ['Authenticate administrator','Manage students and ballot','Control voting access','Publish / open / close election','View reports and archive'],
 ['Register and verify email','Request permitted code resend','Open voter session','Review and submit ballot','Receive voting receipt']
],'Primary user capabilities • Authentication and election-state checks apply where required.');
useSheet('07b-use-case-external','Use case diagram — Public and supporting actors',['Public Visitor','System Operator'],[
 ['View election information','View permitted results','Look up a receipt'],['Import approved email pairings']
],'Supporting use cases • Students and administrators can also use public information and receipt lookup.');
// Email and chain are secondary actors, on their own sheet to preserve association readability.
useSheet('07c-use-case-services','Use case diagram — External services',['Email Service','Solana Devnet'],[
 ['Send confirmation message','Deliver voting code'],['Read registration window','Publish / change election state','Record selected votes','Read tallies / transaction status']
],'Service actors participate through the backend. Selected-vote recording applies when the ballot has candidate selections.');
// Use SQLite introspection against the supplied schema-only snapshot.
const db=new DatabaseSync(':memory:');db.exec(fs.readFileSync(path.join(root,'docs/system-documentation/implemented-schema.sqlite.sql'),'utf8'));
const names=db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all().map(x=>x.name);
const tables=Object.fromEntries(names.map(name=>[name,{cols:db.prepare(`PRAGMA table_info("${name}")`).all(),fks:db.prepare(`PRAGMA foreign_key_list("${name}")`).all()}]));
const represented=new Set();const relationships=[];
function table(d,name,x,y,w=460,reference=false){
 const t=tables[name];assert(t,name);if(!reference)represented.add(name);
 const cols=reference?t.cols.filter(c=>c.pk):t.cols; const rh=29, hh=74,h=hh+cols.length*rh+15;
 d.add(`<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="7" fill="white" stroke="${C.border}" stroke-width="1.6"/><path d="M${x+7} ${y}H${x+w-7}Q${x+w} ${y} ${x+w} ${y+7}V${y+hh}H${x}V${y+7}Q${x} ${y} ${x+7} ${y}" fill="${C.blue}"/>`);
 d.text(name,x+18,y+30,w-36,22,'left',C.ink,true);d.text(reference?'REFERENCE COPY • key fields only':'IMPLEMENTED SQLITE TABLE',x+18,y+56,w-36,12,'left',C.muted);
 const indexes=db.prepare(`PRAGMA index_list("${name}")`).all().filter(i=>i.unique);
 const uniqueSingles=new Set(indexes.filter(i=>!i.partial).flatMap(i=>{const cc=db.prepare(`PRAGMA index_info("${i.name}")`).all();return cc.length===1?cc.map(c=>c.name):[];}));
 cols.forEach((c,i)=>{const yy=y+hh+22+i*rh,fk=t.fks.some(f=>f.from===c.name),tags=[c.pk?'PK':'',fk?'FK':'',uniqueSingles.has(c.name)&&!c.pk?'UQ':''].filter(Boolean).join('/');if(i%2)d.add(`<rect x="${x+1}" y="${yy-21}" width="${w-2}" height="${rh}" fill="#f8fafc"/>`);d.text(tags,x+12,yy,66,12,'left',C.muted,true);d.text(c.name,x+82,yy,w-180,16,'left');d.text(c.type+(c.notnull||c.pk?'':' ?'),x+w-91,yy,80,12,'left',C.muted);});
 return {x,y,w,h};
}
// Crow's foot marks: child is always zero-to-many or zero-to-one, parent is one or optional one.
function relation(d,parent,child,pts,optional=false,single=false,label=''){
 d.line(pts,'',0,0,0,false);const mark=(p,towards,kind,opt)=>{
  const dx=Math.sign(towards[0]-p[0]),dy=Math.sign(towards[1]-p[1]);const v=(a,b)=>[p[0]+dx*a-dy*b,p[1]+dy*a+dx*b];
  const seg=(a,b)=>d.line([a,b],'',0,0,0,false);
  if(kind==='many'){seg(v(0,-8),v(16,0));seg(v(0,8),v(16,0));seg(p,v(16,0));}else seg(v(8,-8),v(8,8));
  if(opt){const p1=v(26,0);d.add(`<circle cx="${p1[0]}" cy="${p1[1]}" r="5" fill="white" stroke="${C.line}" stroke-width="1.6"/>`);}else seg(v(18,-8),v(18,8));
 };
 mark(pts[0],pts[1],'one',optional);mark(pts.at(-1),pts.at(-2),single?'one':'many',true);
 relationships.push({parent,child,label});
}
const erd=(name,h,title,sub='Physical schema • PK = primary key; FK = foreign key; UQ = single-column unique; ? = nullable. Crow’s foot = many; circle = optional.')=>new Drawing(name,1800,h,title,sub);
{
 const d=erd('08-erd-identity-ballot',1240,'Entity relationship diagram — Identity and ballot');
 table(d,'students',50,220);table(d,'student_accounts',670,220);table(d,'email_confirmations',1290,220);
 table(d,'positions',50,900);table(d,'candidates',670,820);
 relation(d,'students','student_accounts',[[510,295],[670,295]],false,true,'student_id');
 relation(d,'student_accounts','email_confirmations',[[1130,295],[1290,295]],false,false,'account_id');
 relation(d,'students','candidates',[[510,450],[580,450],[580,900],[670,900]],true,true,'student_id');
 relation(d,'positions','candidates',[[510,975],[670,975]],false,false,'position_id');
 d.text('student_accounts.student_id and candidates.student_id are unique. Candidate → student is optional; candidate → position is required.',50,1170,1700,17,'left',C.muted);d.save();
}
{
 const d=erd('09-erd-email-access',1130,'Entity relationship diagram — Email voting credentials');
 table(d,'students',50,240,460,true);table(d,'voting_credentials',670,240);table(d,'credential_sessions',1290,240);table(d,'credential_batches',1290,710);
 relation(d,'students','voting_credentials',[[510,330],[670,330]],false,false,'student_id');
 relation(d,'voting_credentials','credential_sessions',[[1130,330],[1290,330]],false,true,'token_id');
 relation(d,'voting_credentials','credential_batches',[[1130,450],[1205,450],[1205,800],[1290,800]],false,false,'token_id');
 d.text('UNIQUE(student_id, election_id) applies to voting_credentials. credential_batches PK = (election_id, token_id, batch_index).',50,1040,1700,18,'left',C.muted);d.save();
}
{
 const d=erd('10-erd-legacy-access',1080,'Entity relationship diagram — Legacy voting codes');
 table(d,'students',50,240,460,true);table(d,'voting_tokens',670,240);table(d,'voter_sessions',1290,240);table(d,'submission_batches',1290,680);
 relation(d,'students','voting_tokens',[[510,330],[670,330]],true,false,'student_id');
 relation(d,'voting_tokens','voter_sessions',[[1130,330],[1290,330]],false,true,'token_id');
 relation(d,'voting_tokens','submission_batches',[[1130,420],[1205,420],[1205,770],[1290,770]],false,false,'token_id');
 d.text('submission_batches PK = (election_id, token_id, batch_index). Legacy tokens allow a nullable student reference.',50,995,1700,18,'left',C.muted);d.save();
}
{
 const d=erd('11-erd-submissions-receipts',1150,'Entity relationship diagram — Submissions and receipts');
 table(d,'students',50,240,460,true);table(d,'vote_submissions',670,240);table(d,'vote_participation',1290,240);table(d,'positions',1290,660,460,true);
 table(d,'receipts',50,750);table(d,'receipt_transactions',670,750);
 relation(d,'students','vote_submissions',[[510,330],[670,330]],false,false,'student_id');
 relation(d,'vote_submissions','vote_participation',[[1130,330],[1290,330]],false,false,'student_id + election_id');
 relation(d,'positions','vote_participation',[[1520,660],[1520,416]],false,false,'position_id');
 relation(d,'receipts','receipt_transactions',[[510,840],[670,840]],false,false,'receipt_id');
 d.text('Composite PKs: vote_submissions (student_id, election_id); vote_participation (student_id, election_id, position_id); receipt_transactions (receipt_id, signature).',50,1090,1700,16,'left',C.muted);d.save();
}
{
 const d=erd('12-erd-admin-configuration',1300,'Entity relationship diagram — Administration and configuration');
 table(d,'admins',50,230);table(d,'access_events',670,230);table(d,'election_archive',1290,230);
 table(d,'settings',50,650);table(d,'pairing_imports',670,650);table(d,'rate_limits',1290,800);table(d,'schema_migrations',50,960);
 relation(d,'admins','access_events',[[510,310],[670,310]],true,false,'admin_id');
 d.text('Only declared foreign keys are drawn. election_id fields do not reference an elections table; active election state is stored in settings and on-chain.',50,1200,1700,17,'left',C.muted);d.save();
}
assert.deepEqual([...represented].sort(),names);
const fkCount=Object.values(tables).reduce((n,t)=>n+new Set(t.fks.map(f=>f.id)).size,0);
assert.equal(relationships.length,fkCount);
const schedule=[
 ['Scope and requirements',1,2,'Planning'],['Process, database and interface design',2,3,'Design'],
 ['Increment 1: administration and ballot',3,5,'Build'],['Increment 2: accounts and voting access',5,7,'Build'],
 ['Increment 3: voting, chain and recovery',7,9,'Build'],['Increment 4: results and reporting',9,10,'Build'],
 ['Continuous testing and review',3,11,'Test'],['Acceptance and recovery exercises',10,11,'Test'],
 ['Deployment and operator handover',12,12,'Release'],['Documentation and revisions',1,12,'Documentation']
];
{
 const d=new Drawing('13-gantt-chart',1800,1120,'Gantt chart — Proposed 12-week development schedule','Relative weeks; no historical dates, completion percentages or actual staffing are implied.');
 const x=600,y=270,cw=90,rh=65,colors={Planning:'#5680b2',Design:'#8d79bd',Build:'#4d96a7',Test:'#69a380',Release:'#d39b46',Documentation:'#9daab8'};
 d.text('Activity',60,225,500,21,'left',C.ink,true);
 for(let i=0;i<12;i++){d.text('W'+(i+1),x+i*cw,225,cw,19,'center',C.ink,true);d.add(`<path d="M${x+i*cw} 250V${y+rh*10}" stroke="#e2e8ef"/>`);}
 schedule.forEach(([task,a,b,phase],i)=>{const yy=y+i*rh;d.add(`<rect x="50" y="${yy}" width="1650" height="${rh}" fill="${i%2?'#f5f8fb':'white'}"/>`);d.text(task,65,yy+39,510,20,'left');d.add(`<rect x="${x+(a-1)*cw+5}" y="${yy+14}" width="${(b-a+1)*cw-10}" height="36" rx="5" fill="${colors[phase]}"/>`);});
 d.text('Milestones: W5 admin and ballot review  •  W7 access review  •  W9 vote-recovery review  •  W11 acceptance  •  W12 handover',60,980,1650,19,'left',C.muted);
 d.text('Each increment includes design refinement, implementation, tests and review. Testing overlaps development; releases depend on accepted results.',60,1030,1650,18,'left',C.muted);d.save();
}
fs.writeFileSync(path.join(out,'project-schedule.csv'),'Activity,Start week,End week,Phase\n'+schedule.map(r=>r.join(',')).join('\n')+'\n');
fs.writeFileSync(path.join(out,'schema-verification.json'),JSON.stringify({schema:'../system-documentation/implemented-schema.sqlite.sql',tables:names,tableCount:names.length,declaredForeignKeyCount:fkCount,drawnRelationships:relationships,allTablesRepresented:true,source:'schema-only in-memory SQLite introspection'},null,2));
fs.writeFileSync(path.join(out,'manifest.json'),JSON.stringify(manifest,null,2));
db.close();
console.log(`Created ${manifest.length} SVG/PNG pairs; ${names.length} tables; ${fkCount} declared foreign-key relationships.`);
module.exports={out,root,dep,manifest,captions,schedule};
fs.writeFileSync(path.join(out,'manifest.json'),JSON.stringify({manifest,captions,schedule,tableCount:names.length,foreignKeyCount:fkCount,relationships},null,2));
