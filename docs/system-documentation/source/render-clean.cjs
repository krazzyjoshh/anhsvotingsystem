const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),assert=require('node:assert/strict');
const {createRequire}=require('node:module');
const depRoot=path.resolve(process.argv[2]);
const external=createRequire(path.join(depRoot,'package.json'));
const {Resvg}=external('@resvg/resvg-js');
const base=path.resolve(__dirname,'..');
let helper=fs.readFileSync(path.join(__dirname,'render-png.cjs'),'utf8');
helper=helper.slice(0,helper.indexOf('const manifest=[];'));
helper=helper.replace("out=path.join(dir,'png')","out=path.join(dir,'png-clean')");
helper=helper.replace("path.join(dir,'source/png-work')","path.join(dir,'source/clean-work')");
helper=helper.replace("    this.text(subtitle,38,78,w-76,{size:16,align:'left'});",'');
helper=helper.replace("    this.svg.push(`<path d=\"M38 119 H${w-38}\" stroke=\"#d6e0e8\" stroke-width=\"1.2\"/>`);",'');
helper=helper.replace("    this.text(legend,38,h-62,w-76,{size:14,align:'left'});",'');
helper=helper.replace("    this.text('ANHS Vote  |  300 DPI  |  Documentation baseline: 23 November 2026',38,h-30,w-76,{size:14,align:'left',color:palette.muted});",'');
helper+='\nconst manifest=[];({Drawing,measure,wrap,palette,manifest,withDpi,stores,processes});';
const api=vm.runInNewContext(helper,{require,process,__dirname,Buffer,console});
const {Drawing,measure,wrap,palette,manifest,withDpi,stores,processes}=api;
const out=path.join(base,'png-clean'),work=path.join(base,'source/clean-work');
const clean=(name,w,h,title)=>new Drawing(name,w,h,title,'','');

function diamond(d,id,x,y,w,h,label){
  d.svg.push(`<polygon points="${x+w/2},${y} ${x+w},${y+h/2} ${x+w/2},${y+h} ${x},${y+h/2}" fill="${palette.decision}" stroke="${palette.storeStroke}" stroke-width="1.8"/>`);
  d.shapes.push({id,x,y,w,h});const lines=wrap(label,w*.59,18);d.text(label,x+w*.205,y+(h-lines.length*23.4)/2,w*.59,{size:18,owner:id});
}
function flowchart(name,title,items,loops){
  const W=1900,x=850,w=480,gap=34;let y=120;
  const nodes=items.map(([id,type,label])=>{const h=type==='decision'?100:type==='terminal'?60:84;const n={id,type,label,x,y,w,h};y+=h+gap;return n;});
  const H=y+30;assert(W>H);
  const d=clean(name,W,H,title),byId=Object.fromEntries(nodes.map(n=>[n.id,n]));
  for(const n of nodes){if(n.type==='decision')diamond(d,n.id,n.x,n.y,n.w,n.h,n.label);else d.rect(n.id,n.x,n.y,n.w,n.h,n.type==='terminal'?'output':'process',n.label,{size:18});}
  for(let i=0;i<nodes.length-1;i++){
    const a=nodes[i],b=nodes[i+1];d.arrow('next'+i,[[x+w/2,a.y+a.h],[x+w/2,b.y]],{label:a.type==='decision'?'Yes':'',labelBox:a.type==='decision'?{x:x+w/2+15,y:a.y+a.h+5,w:65}:null});
  }
  loops.forEach(([from,to,outer],i)=>{const a=byId[from],b=byId[to],lane=outer?380:650;d.arrow('return'+i,[[x,a.y+a.h/2],[lane,a.y+a.h/2],[lane,b.y+b.h/2],[x,b.y+b.h/2]],{label:'No',labelBox:{x:lane+35,y:a.y+a.h/2-29,w:70}});});
  d.save();
}
flowchart('01_Admin_Flowchart','ANHS Vote | Admin Flowchart',[
  ['start','terminal','Start'],['login','process','Enter Admin Login'],['validLogin','decision','Valid Login?'],['dashboard','process','Admin Dashboard'],['setup','process','Manage Student Directory and Ballot'],['validData','decision','Valid Data?'],['publish','process','Publish / Resume Election'],['published','decision','Publication Complete?'],['voting','process','Open / Close Voting'],['closed','decision','Election Closed?'],['results','process','View Results and Verification'],['logout','decision','Log Out?'],['end','terminal','End']
],[['validLogin','login'],['validData','setup'],['published','publish'],['closed','voting'],['logout','dashboard',true]]);
flowchart('02_Student_Flowchart','ANHS Vote | Student Flowchart',[
  ['start','terminal','Start'],['code','process','Enter Voting Code'],['validCode','decision','Valid Code?'],['status','process','Check Election Status'],['open','decision','Election Open?'],['ballot','process','Select Candidates or Abstain'],['confirm','decision','Confirm Ballot?'],['submit','process','Submit / Resume Ballot'],['complete','decision','Submission Complete?'],['receipt','process','View Receipt'],['end','terminal','End']
],[['validCode','code'],['open','status'],['confirm','ballot'],['complete','submit']]);

// A single use-case sheet, with exactly two actors.
{
  const d=clean('04_Use_Case_Admin_Student',2180,1480,'ANHS Vote | Use Case Diagram');
  d.boundary(340,120,1540,1305,'ANHS Vote');
  d.actor('admin',40,155,200,1230,'Admin');d.actor('student',1950,155,190,1230,'Student');
  const rows=[170,350,530,710,1090];
  const admin=['Log In','Manage Student Directory','Manage Ballot','Manage Election Lifecycle','View Reports'];
  const student=['Register Account','Verify Email','Open Voter Session','Submit Ballot','View Receipt'];
  rows.forEach((y,i)=>{
    d.oval('a'+i,410,y,410,90,admin[i]);d.arrow('aa'+i,[[240,y+45],[410,y+45]],{endMark:null});
    d.oval('s'+i,1370,y,410,90,student[i]);d.arrow('sa'+i,[[1780,y+45],[1950,y+45]],{endMark:null});
  });
  d.oval('validation',1370,890,410,90,'Validate Ballot');
  d.arrow('include',[[1575,800],[1575,890]],{dashed:true,endMark:'openArrow',label:'«include»',labelBox:{x:1590,y:825,w:145}});
  d.oval('recovery',900,710,290,90,'Recover Submission');
  d.arrow('extend',[[1190,755],[1370,755]],{dashed:true,endMark:'openArrow',label:'«extend»',labelBox:{x:1200,y:722,w:160}});
  d.oval('results',900,1280,410,90,'View Election Results');
  d.arrow('ar',[[240,1325],[900,1325]],{endMark:null});d.arrow('sr',[[1310,1325],[1950,1325]],{endMark:null});
  d.save();
}

// Core business DFD: implementation transport details are retained for voting.
const pnames={P1:processes.P1,P2:processes.P2,P3:processes.P3,P4:processes.P4,P5:processes.P5};
const actors={A:'Admin',S:'Student',B:'Solana Devnet'};
const f=[];
function e(parent,from,to,label,child){f.push({parent,from,to,label,child});}
e('P1','A','P1','Admin Credentials');e('P1','P1','A','Access Status');e('P1','S','P1','Registration and Access Details');e('P1','P1','S','Voter Session');e('P1','D1','P1','Admin Record');e('P1','D2','P1','Student Record');e('P1','P1','D2','Account Updates');e('P1','D5','P1','Access Records');e('P1','P1','D5','Access Updates');
e('P2','A','P2','Student and Ballot Data');e('P2','P2','A','Validation Report');e('P2','D2','P2','Student Records');e('P2','P2','D2','Student Updates');e('P2','D3','P2','Ballot Records');e('P2','P2','D3','Ballot Updates');
e('P3','A','P3','Election Settings');e('P3','P3','A','Election Status');e('P3','D4','P3','Election Records');e('P3','P3','D4','Election Updates');e('P3','P3','D8','Lifecycle Audit');
e('P4','S','P4','Ballot and Voter Session','P41');e('P4','P4','S','Submission Status and Receipt','P45');
e('P4','D5','P4','Credential and Session','P41');e('P4','P4','D5','Used Credential','P44');
e('P4','D6','P4','Submission and Batch Records','P42');e('P4','P4','D6','Submission and Batch Updates','P43');
e('P4','D7','P4','Existing Receipt','P42');e('P4','P4','D7','Receipt Record','P44');
e('P4','B','P4','Transaction Status','P43');e('P4','P4','B','Vote Transactions and Status Queries','P43');
e('P5','A','P5','Result Request');e('P5','P5','A','Results');e('P5','S','P5','Result or Receipt Request');e('P5','P5','S','Results or Receipt Status');e('P5','D4','P5','Election Results');e('P5','D7','P5','Receipt Record');
const childLabels={P41:'4.1 Validate Session, Election, and Ballot',P42:'4.2 Claim or Recover Submission',P43:'4.3 Submit and Reconcile Transaction Batches',P44:'4.4 Finalize Participation and Receipt',P45:'4.5 Return Ballot or Submission Outcome'};
const internal4=[['P41','P42','Validated Ballot'],['P42','P43','Claimed Submission'],['P43','P44','Confirmed Batch Outcome'],['P44','P45','Completed Receipt'],['P41','P45','Validation Outcome'],['P42','P45','Recovered Receipt or Conflict'],['P43','P45','Pending Submission Status']];
function node(d,id,x,y,w,h,copy=false){
  if(stores[id])d.rect(id+'_'+x+'_'+y,x,y,w,h,'store',id+' '+stores[id],{size:16});
  else if(actors[id]){d.rect(id+'_'+x+'_'+y,x,y,w,h,'entity',actors[id],{size:18});if(copy)d.svg.push(`<path d="M${x+6} ${y}V${y+h}" stroke="${palette.entityStroke}" stroke-width="1.3"/>`);}
  else d.process(id,x,y,w,h,pnames[id]||childLabels[id]||deepLabels[id]);
}
{
  const heights={P1:390,P2:260,P3:260,P4:520,P5:260};let yy=120;
  const W=2380,H=1990,d=clean('05_DFD_Level_1',W,H,'ANHS Vote | DFD Level 1');const seen={};
  for(const p of Object.keys(pnames)){
    const ff=f.filter(r=>r.parent===p),rh=heights[p],left=[...new Set(ff.flatMap(r=>[r.from,r.to]).filter(id=>id==='A'||id==='S'))],right=[...new Set(ff.flatMap(r=>[r.from,r.to]).filter(id=>id!==p&&id!=='A'&&id!=='S'))];
    d.process(p,840,yy,440,rh-20,pnames[p]);
    const drawPeer=(id,side,i,count)=>{
      const cy=yy+(i+.5)*(rh-20)/count,x=side==='left'?40:1910,w=side==='left'?250:420,h=86;
      node(d,id,x,cy-h/2,w,h,!!seen[id]);seen[id]=true;
      const conn=ff.filter(r=>r.from===id||r.to===id);assert(conn.length<=2);
      conn.forEach((r,k)=>{const py=cy+(conn.length===1?0:k===0?-22:22),input=r.to===p;
        let pts;if(side==='left')pts=input?[[x+w,py],[840,py]]:[[840,py],[x+w,py]];else pts=input?[[x,py],[1280,py]]:[[1280,py],[x,py]];
        const bx=side==='left'?310:1300,bw=side==='left'?510:590;
        d.arrow(p+'_'+id+'_'+k,pts,{label:r.label,labelBox:{x:bx,y:py-23,w:bw}});
      });
    };
    left.forEach((id,i)=>drawPeer(id,'left',i,left.length));right.forEach((id,i)=>drawPeer(id,'right',i,right.length));yy+=rh+32;
  }
  assert(yy<H);d.save();
}

// Decomposition sheets reuse the exact parent boundary labels and directions.
const deepLabels={P431:'4.3.1 Prepare or Recover Batch',P432:'4.3.2 Submit Batch',P433:'4.3.3 Reconcile Transaction',P434:'4.3.4 Save Batch Outcome'};
function decomposition(name,title,parent,labels,boundary,internal,order){
  const allLabels={...pnames,...childLabels,...deepLabels};
  let x=38;const pos={},col=200,gap=48;
  for(const id of order){const edges=boundary.filter(r=>r.child===id),w=Math.max(2,edges.length)*col;pos[id]={x,w,edges};x+=w+gap;}
  const W=x-gap+38,py=460,ph=126,arcs=internal.map(([a,b,label],i)=>({a,b,label,i,left:Math.min(order.indexOf(a),order.indexOf(b)),right:Math.max(order.indexOf(a),order.indexOf(b))}));
  arcs.sort((a,b)=>(a.right-a.left)-(b.right-b.left)||a.i-b.i);arcs.forEach((a,i)=>a.y=py+ph+70+i*64);
  const H=Math.max(950,arcs.at(-1).y+70),d=clean(name,W,H,title),seen={};
  for(const id of order){const p=pos[id];d.process(id,p.x,py,p.w,ph,labels[id]);
    p.edges.forEach((r,i)=>{const other=r.from===parent?r.to:r.from,xx=p.x+i*col,port=xx+16;
      if(actors[other]||stores[other])node(d,other,xx+4,140,col-8,106,!!seen[other]);else d.process(other,xx+4,140,col-8,106,allLabels[other]);seen[other]=true;
      const incoming=r.to===parent;d.arrow('boundary_'+id+'_'+i,incoming?[[port,246],[port,py]]:[[port,py],[port,246]],{label:r.label,labelBox:{x:xx+30,y:290,w:col-38}});
    });
  }
  const ports={};for(const id of order){const idx=order.indexOf(id),p=pos[id],end=arcs.filter(a=>a.a===id||a.b===id).map(a=>({a,other:a.a===id?a.b:a.a}));const left=end.filter(e=>order.indexOf(e.other)<idx).sort((a,b)=>order.indexOf(b.other)-order.indexOf(a.other)||a.a.y-b.a.y);const right=end.filter(e=>order.indexOf(e.other)>idx).sort((a,b)=>order.indexOf(b.other)-order.indexOf(a.other)||b.a.y-a.a.y);[...left,...right].forEach((e,i,a)=>ports[e.a.i+'_'+id]=p.x+25+(i+1)*(p.w-50)/(a.length+1));}
  for(const a of arcs){const xa=ports[a.i+'_'+a.a],xb=ports[a.i+'_'+a.b];d.arrow('internal_'+a.i,[[xa,py+ph],[xa,a.y],[xb,a.y],[xb,py+ph]],{label:a.label,labelBox:{x:Math.min(xa,xb)+10,y:a.y-47,w:Math.abs(xb-xa)-20}});}
  d.save();
}
decomposition('06_DFD_Level_2','ANHS Vote | DFD Level 2 — Ballot Submission','P4',childLabels,f.filter(r=>r.parent==='P4'),internal4,['P41','P42','P43','P44','P45']);
const deepBoundary=[
  {from:'P42',to:'P43',label:'Claimed Submission',child:'P431'},
  {from:'B',to:'P43',label:'Transaction Status',child:'P433'},
  {from:'P43',to:'B',label:'Vote Transactions and Status Queries',child:'P432'},
  {from:'P43',to:'D6',label:'Submission and Batch Updates',child:'P434'},
  {from:'P43',to:'P44',label:'Confirmed Batch Outcome',child:'P434'},
  {from:'P43',to:'P45',label:'Pending Submission Status',child:'P434'}
];
const parent43=[...f.filter(r=>r.child==='P43').map(r=>({...r,from:r.from==='P4'?'P43':r.from,to:r.to==='P4'?'P43':r.to})),...internal4.filter(([a,b])=>a==='P43'||b==='P43').map(([from,to,label])=>({from,to,label}))];
const sig=a=>a.map(r=>[r.from,r.to,r.label].join('|')).sort();assert.deepEqual(sig(parent43),sig(deepBoundary));
decomposition('07_DFD_Level_3','ANHS Vote | DFD Level 3 — Transaction Processing','P43',deepLabels,deepBoundary,[['P431','P432','Prepared Batch'],['P432','P433','Transaction Reference'],['P433','P434','Transaction Outcome'],['P431','P434','Saved Batch or All-Abstain Outcome']],['P431','P432','P433','P434']);

fs.writeFileSync(path.join(work,'clean-manifest.json'),JSON.stringify({images:manifest,dfdBoundaryFlows:f.length,level2BoundaryFlows:10,level3BoundaryFlows:deepBoundary.length},null,2));
console.log('Clean diagrams complete: '+manifest.length);
