// Render the actual frontend with isolated fixture responses and export its DOM/CSS.
// Run from the repository root: node design/website-ui/export.cjs
// This never starts the API server or connects to the election database/blockchain.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { pathToFileURL } = require('node:url');
const { chromium } = require('../../.browser-tools/node_modules/playwright');
const root = path.resolve(__dirname, '../..');
const web = path.join(root, 'web');
const out = __dirname;
const title = 'SSLG Election 2026';
const explorer = 'https://explorer.solana.com/tx/DESIGN_SAMPLE_ONLY?cluster=devnet';
const metadata = { title, schoolYear: 'SY 2026-2027', periodStart: '2026-10-18T08:00', periodEnd: '2026-10-18T16:00', announcement: 'Exercise your right to vote. Contact COMELEC for assistance with your voting token.' };
const students = [
  ['Alex','Dela Cruz','Grade 10','Sampaguita','Male',1,1],
  ['Bianca','Ramos','Grade 10','Sampaguita','Female',1,0],
  ['Carlo','Torres','Grade 9','Rosal','Male',1,1],
  ['Daniella','Flores','Grade 11','STEM','Female',0,0],
  ['Elijah','Navarro','Grade 8','Orchid','Male',1,0],
].map(([first_name,last_name,grade,section,sex,active,has_voted],i) => ({id:i+1,lrn:'DEMO-'+String(i+1).padStart(6,'0'),first_name,last_name,given_name:'',grade,section,sex,active,has_voted}));
const positions = [
  ['President','Sofia Reyes','Miguel Santos'], ['Vice President','Isabella Cruz','Daniel Garcia'],
  ['Secretary','Amara Flores','Liam Aquino'], ['Treasurer','Elena Ramos','Lucas Torres'],
  ['Auditor','Rafael Lim','Gabriel Diaz'], ['Public Information Officer','Julia Mendoza','Noah Rivera'],
].map(([name,...people],index)=>({id:index+1,index,name,sort_order:index,candidates:people.map((full_name,i)=>({id:index*10+i+11,index:i,position_id:index+1,full_name,partylist:i?'Tindig':'Sulong',grade:'Grade 11',section:'STEM',photo_url:''}))}));
const sections = students.map(s=>({grade:s.grade,section:s.section,count:1})).filter((s,i,a)=>a.findIndex(x=>x.grade===s.grade&&x.section===s.section)===i);
const receipt = {receiptCode:'DEMO7K2P9X4R',electionId:1,signatures:['DESIGN_SAMPLE_ONLY'],explorers:[explorer]};
const tallies = () => positions.map((p,i)=>({index:i,name:p.name,candidates:p.candidates.map((c,j)=>({name:c.full_name,votes:j?348-i*5:522+i*5}))}));
const frames = [
 {slug:'01-public-results',route:'/',label:'Public results',heading:title},
 {slug:'02-admin-login',route:'/admin/login',label:'Admin login',heading:'Welcome back, Admin'},
 {slug:'03-admin-dashboard',route:'/admin',label:'Admin dashboard',heading:'Dashboard'},
 {slug:'04-students',route:'/admin/students',label:'Students',heading:'Students'},
 {slug:'05-add-student',route:'/admin/students',label:'Add student dialog',heading:'Students',action:'add-student'},
 {slug:'06-csv-upload',route:'/admin/students',label:'CSV upload dialog',heading:'Students',action:'csv'},
 {slug:'07-candidates',route:'/admin/candidates',label:'Candidates and positions',heading:'Candidates and Positions',draft:true},
 {slug:'08-add-candidate',route:'/admin/candidates',label:'Add candidate dialog',heading:'Candidates and Positions',draft:true,action:'add-candidate'},
 {slug:'09-tokens',route:'/admin/tokens',label:'Voting tokens',heading:'Tokens',draft:true},
 {slug:'10-blockchain',route:'/admin/blockchain',label:'Blockchain setup',heading:'Blockchain',draft:true},
 {slug:'11-ledger',route:'/admin/ledger',label:'On-chain ledger',heading:'On-chain Ledger'},
 {slug:'12-voter-token',route:'/vote',label:'Voter token login',heading:'ANHS Blockchain Voting'},
 {slug:'13-voter-welcome',route:'/vote/dashboard',label:'Voter dashboard',heading:'Welcome, Alex Dela Cruz'},
 {slug:'14-voter-ballot',route:'/vote/ballot?step=1',label:'Voter ballot',heading:'ANHS Blockchain Voting',ready:'.vote-option',action:'choose'},
 {slug:'15-voter-review',route:'/vote/review',label:'Ballot review',heading:'Review your vote'},
 {slug:'16-voter-receipt',route:'/vote/receipt',label:'Voting receipt',heading:'Your submission is complete.',ready:'.vote-receipt',receipt:true},
 {slug:'17-verify-receipt',route:'/verify',label:'Receipt verification',heading:'Verify receipt',action:'verify'},
 {slug:'18-token-print',route:'/admin/tokens/print',label:'Print voting tokens',ready:'.ticket',width:794,height:1123,media:'print'},
 {slug:'19-mobile-token',route:'/vote',label:'Mobile token login',heading:'ANHS Blockchain Voting',width:390,height:844},
 {slug:'20-mobile-ballot',route:'/vote/ballot?step=1',label:'Mobile ballot',heading:'ANHS Blockchain Voting',ready:'.vote-option',action:'choose',width:390,height:844},
];
const escaped = text => String(text).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');

async function main() {
 for (const dir of ['screens','references','assets/fonts','assets/branding','source/web/src']) fs.mkdirSync(path.join(out,dir),{recursive:true});
 const { createServer } = await import(pathToFileURL(require.resolve('vite',{paths:[web]})).href);
 const react = (await import(pathToFileURL(require.resolve('@vitejs/plugin-react',{paths:[web]})).href)).default;
 const server = await createServer({configFile:false,root:web,plugins:[react()],logLevel:'error',server:{host:'127.0.0.1',port:0,strictPort:false,open:false}});
 let browser;
 try {
  await server.listen();
  const origin = 'http://127.0.0.1:'+server.httpServer.address().port;
  browser = await chromium.launch({channel:'msedge',headless:true});
  const context = await browser.newContext({viewport:{width:1440,height:1000},timezoneId:'Asia/Manila',locale:'en-PH',deviceScaleFactor:1});
  const localFontCss=fs.readFileSync(path.join(out,'assets/fonts/plus-jakarta-sans.css'),'utf8');
  await context.route('https://fonts.googleapis.com/**',route=>route.fulfill({status:200,contentType:'text/css',body:localFontCss}));
  const resources = new Map(), pending = new Set(), misses = [], errors = [], manifest = [];
  context.on('response', response => {
   const type=response.request().resourceType();
   if(!['stylesheet','font'].includes(type)||!response.ok())return;
   const task=response.body().then(buffer=>resources.set(response.url(),{buffer,type:response.headers()['content-type']||'application/octet-stream'})).catch(()=>{}).finally(()=>pending.delete(task));
   pending.add(task);
  });
  let current;
  await context.route('**/api/**', async route=>{
   const url=new URL(route.request().url()), p=url.pathname.replace(/^\/api/,''), draft=!!current.draft;
   const published=!draft, usedTokens=draft?0:900;
   let data;
   if(p==='/admin/me')data={id:1,email:'design-demo@example.invalid'};
   else if(p==='/admin/stats')data={students:1240,activeStudents:1200,voted:usedTokens,turnout:draft?0:75,positions:6,candidates:12,tokens:1200,usedTokens,status:draft?'pending':'open',published};
   else if(p==='/admin/results')data={published,title,status:draft?0:1,tokensRegistered:1200,electionAddress:'DESIGN_SAMPLE_ELECTION',positions:published?tallies():[],archivedElections:[]};
   else if(p==='/admin/election/settings')data={...metadata,published};
   else if(p==='/admin/students')data={students,sections};
   else if(p==='/admin/election')data={positions,published,status:draft?'pending':'open'};
   else if(p==='/admin/tokens')data={sections,unused:draft?1200:300,tokens:students.map((s,i)=>({...s,code:['A7B2C9D4','K8M3N6P2','R4T7V2W8','X3Y6Z9A2','B4C7D2E5'][i],student_active:s.active,used:draft?0:s.has_voted}))};
   else if(p==='/admin/blockchain')data={published,chainStatus:draft?0:1,totalTokens:1200,tokensRegistered:published?1200:null,positions:6,tokens:1200,wallet:'DESIGN_SAMPLE_WALLET',programId:'DESIGN_SAMPLE_PROGRAM',electionAddress:'DESIGN_SAMPLE_ELECTION',balance:2.4,balanceLamports:2400000000,estimate:{publish:.08,allVoters:.4,perVoter:.00033},job:{running:false,error:'',step:'',done:0,total:0}};
   else if(p==='/admin/ledger')data={electionId:1,address:'DESIGN_SAMPLE_ELECTION',status:'open',tokensRegistered:1200,published:true,legacyReceipts:0,positions:tallies().map(p=>({...p,totalVotes:p.candidates.reduce((n,c)=>n+c.votes,0)})),receipts:[{receipt_code:receipt.receiptCode,created_at:'2026-10-18 01:45:00',kind:'onchain',transactions:[{signature:'DESIGN_SAMPLE_ONLY',explorer}]},{receipt_code:'DEMO8N3Q6Y2S',created_at:'2026-10-18 01:46:00',kind:'abstain',transactions:[]}]};
   else if(p==='/public/status')data={...metadata,published:true,status:'open',students:1240,activeStudents:1200,tokensRegistered:1200,votesCast:900,turnoutPercent:75};
   else if(p==='/public/results')data={published:true,status:'open',resultsVisible:true,title,positions:tallies(),electionAddress:'DESIGN_SAMPLE_ELECTION',programId:'DESIGN_SAMPLE_PROGRAM'};
   else if(p.startsWith('/public/receipt/'))data={valid:true,createdAt:'2026-10-18 01:45:00',kind:'onchain',explorers:[explorer]};
   else if(p==='/vote/me')data={title,student:{fullName:'Alex Dela Cruz',grade:'Grade 10',section:'Sampaguita'}};
   else if(p==='/vote/ballot')data={title,positions};
   else {misses.push({screen:current.slug,path:p});return route.fulfill({status:404,contentType:'application/json',body:JSON.stringify({error:'No fixture for '+p})});}
   return route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(data)});
  });
  const page=await context.newPage();
  page.on('pageerror',error=>errors.push({screen:current?.slug,message:error.message}));
  await page.addInitScript(({receipt,selections})=>{
   localStorage.setItem('adminToken','local-design-fixture');
   sessionStorage.setItem('voterToken','local-voter-fixture');
   sessionStorage.setItem('selections',JSON.stringify(selections));
   const isReceipt=location.pathname==='/vote/receipt';
   if(isReceipt)sessionStorage.setItem('receipt',JSON.stringify(receipt));else sessionStorage.removeItem('receipt');
   if(location.pathname==='/vote')sessionStorage.removeItem('voterToken');
   sessionStorage.removeItem('submissionStarted');
   const NativeDate=Date;
   class CaptureDate extends NativeDate { constructor(...args){super(...(args.length?args:['2026-10-18T01:45:00.000Z']));} static now(){return new NativeDate('2026-10-18T01:45:00.000Z').getTime();} }
   window.Date=CaptureDate;
  },{receipt,selections:Object.fromEntries(positions.map(p=>[p.id,p.candidates[0].id]))});
  const assetCache=new Map();
  async function asset(url) {
   if(url.startsWith('data:'))return url;
   if(assetCache.has(url))return assetCache.get(url);
   let value=resources.get(url);
   if(!value) {
    const parsed=new URL(url);
    if(parsed.origin===origin){const relative=decodeURIComponent(parsed.pathname).replace(/^\//,'');const file=path.resolve(web,'public',relative);if(!file.startsWith(path.join(web,'public')+path.sep))throw new Error('Asset outside public: '+url);value={buffer:fs.readFileSync(file),type:file.endsWith('.png')?'image/png':'application/octet-stream'};}
    else if(['fonts.googleapis.com','fonts.gstatic.com'].includes(parsed.hostname)){const response=await context.request.get(url,{timeout:20000});if(!response.ok())throw new Error('Unable to embed font '+response.status());value={buffer:await response.body(),type:response.headers()['content-type']||'font/woff2'};}
    else throw new Error('Unexpected external resource: '+url);
   }
   if(/font|woff/.test(value.type)||new URL(url).hostname==='fonts.gstatic.com') {
    const name=crypto.createHash('sha256').update(value.buffer).digest('hex').slice(0,16)+'.woff2';fs.writeFileSync(path.join(out,'assets/fonts',name),value.buffer);
   }
   const data='data:'+value.type.split(';')[0]+';base64,'+value.buffer.toString('base64');assetCache.set(url,data);return data;
  }
  async function inlineCss(css,base) {
   for(const match of [...css.matchAll(/url\(\s*(['"]?)([^)'"\s]+)\1\s*\)/g)]){
    if(match[2].startsWith('data:')||match[2].startsWith('#'))continue;
    css=css.replaceAll(match[0],'url("'+await asset(new URL(match[2],base).href)+'")');
   }
   return css;
  }
  let embeddedCss;
  for(const frame of frames) {
   current=frame;
   const viewport={width:frame.width||1440,height:frame.height||1000};await page.setViewportSize(viewport);await page.emulateMedia({media:frame.media||'screen'});
   await page.goto(origin+frame.route,{waitUntil:'networkidle',timeout:60000});
   if(frame.ready)await page.locator(frame.ready).first().waitFor();else await page.getByRole('heading',{name:frame.heading,exact:true}).first().waitFor();
   if(frame.action==='add-student')await page.getByRole('button',{name:'Add student',exact:true}).click();
   if(frame.action==='csv')await page.getByRole('button',{name:'CSV upload',exact:true}).click();
   if(frame.action==='add-candidate')await page.getByRole('button',{name:'Add candidate',exact:true}).click();
   if(['add-student','csv','add-candidate'].includes(frame.action))await page.locator('dialog[open]').waitFor();
   if(frame.action==='choose')await page.locator('.vote-option').first().click();
   if(frame.action==='verify') {await page.getByLabel('Receipt code',{exact:true}).fill(receipt.receiptCode);await page.getByRole('button',{name:'Verify',exact:true}).click();await page.getByRole('heading',{name:'Valid receipt code',exact:true}).waitFor();}
   await page.waitForFunction(()=>!document.querySelector('.admin-session-loading,.vote-loading,.is-spinning'));
   await page.mouse.move(0,0);
   await page.evaluate(async()=>{if(document.activeElement instanceof HTMLElement)document.activeElement.blur();await document.fonts.ready;await Promise.all([...document.images].map(img=>img.decode()));});
   await Promise.all([...pending]);
   if(!embeddedCss) {
    embeddedCss='';
    const sheets=await page.locator('head style,head link[rel="stylesheet"]').evaluateAll(elements=>elements.map(e=>({href:e.tagName==='LINK'?e.href:null,css:e.tagName==='STYLE'?e.textContent:null})));
    for(const sheet of sheets) {
     let css=sheet.css;
     if(css===null) {const cached=resources.get(sheet.href);if(cached)css=cached.buffer.toString('utf8');else {const response=await context.request.get(sheet.href,{timeout:20000});if(!response.ok())throw new Error('Stylesheet fetch failed');css=await response.text();}}
     embeddedCss+=await inlineCss(css,sheet.href||origin+'/')+'\n';
    }
    fs.writeFileSync(path.join(out,'source/website-styles.css'),embeddedCss);
   }
   const snapshot=await page.evaluate(()=>{
    const doc=document.documentElement.cloneNode(true),body=doc.querySelector('body');
    doc.querySelectorAll('script,link,head style').forEach(el=>el.remove());
    for(const el of doc.querySelectorAll('*'))for(const attr of [...el.attributes])if(/^on/i.test(attr.name))el.removeAttribute(attr.name);
    const realInputs=[...document.querySelectorAll('input,textarea,select')],clonedInputs=[...doc.querySelectorAll('input,textarea,select')];
    realInputs.forEach((input,i)=>{const clone=clonedInputs[i];if(input instanceof HTMLInputElement){if(input.type!=='password'&&input.type!=='file')clone.setAttribute('value',input.value);if(input.checked)clone.setAttribute('checked','');else clone.removeAttribute('checked');}else if(input instanceof HTMLTextAreaElement)clone.textContent=input.value;else [...clone.options].forEach((opt,j)=>{if(input.options[j].selected)opt.setAttribute('selected','');else opt.removeAttribute('selected');});});
    const images=[...document.images].map(img=>({src:img.currentSrc||img.src}));
    // A modal's native top layer is runtime state. Recreate its measured box and
    // backdrop as DOM elements, preserving the app's exact computed appearance.
    const dialogs=[...document.querySelectorAll('dialog[open]')];
    dialogs.forEach(dialog=>{
     const clone=doc.querySelector('#'+CSS.escape(dialog.id));const box=dialog.getBoundingClientRect(),style=getComputedStyle(dialog),backdropStyle=getComputedStyle(dialog,'::backdrop');
     const replacement=document.createElement('div');replacement.innerHTML=clone.innerHTML;replacement.className=dialog.className;replacement.id=dialog.id;replacement.setAttribute('role','dialog');replacement.setAttribute('open','');
     Object.assign(replacement.style,{position:'fixed',inset:'auto',left:box.x+'px',top:box.y+'px',width:box.width+'px',height:box.height+'px',margin:'0',transform:'none',zIndex:'1001'});
     const backdrop=document.createElement('div');backdrop.setAttribute('data-website-dialog-backdrop','');Object.assign(backdrop.style,{position:'fixed',inset:'0',background:backdropStyle.backgroundColor,backdropFilter:backdropStyle.backdropFilter,zIndex:'1000'});
     clone.replaceWith(replacement);body.appendChild(backdrop);
    });
    return {html:doc.outerHTML,images,fonts:[...document.fonts].map(f=>({family:f.family,weight:f.weight,status:f.status})),bodyFont:getComputedStyle(document.body).fontFamily,productFont:getComputedStyle(document.querySelector('.admin-shell,.admin-login-page,.admin-content,.vote-page')||document.body).fontFamily,dimensions:{width:document.documentElement.scrollWidth,height:document.documentElement.scrollHeight},text:document.body.innerText};
   });
   let html=snapshot.html;
   for(const {src} of snapshot.images)html=html.replaceAll('src="'+escaped(src.replace(origin,''))+'"','src="'+await asset(src)+'"').replaceAll('src="'+escaped(src)+'"','src="'+await asset(src)+'"');
   html=html.replace('</head>','<style data-actual-website-styles>'+embeddedCss.replaceAll('</style','<\/style')+'</style></head>');
   // Preserve computed state for progress and radio controls in static HTML.
   fs.writeFileSync(path.join(out,'screens',frame.slug+'.html'),'<!doctype html>\n'+html);
   await page.screenshot({path:path.join(out,'references',frame.slug+'.png'),fullPage:true,animations:'disabled'});
   const record={...frame,viewport,rendered:snapshot.dimensions,fonts:snapshot.fonts,productFont:snapshot.productFont,html:'screens/'+frame.slug+'.html',reference:'references/'+frame.slug+'.png',source:'Actual unmodified web/src React application, fixture API only',sha256:crypto.createHash('sha256').update(html).digest('hex')};
   manifest.push(record);console.log(JSON.stringify({captured:frame.slug,width:snapshot.dimensions.width,height:snapshot.dimensions.height,font:snapshot.productFont,loadedFonts:snapshot.fonts.filter(f=>f.status==='loaded').length}));
  }
  if(errors.length||misses.length)throw new Error(JSON.stringify({errors,misses}));
  // Validate every portable HTML screen against the actual browser rendering.
  const comparisonPage=await browser.newPage({deviceScaleFactor:1,timezoneId:'Asia/Manila',locale:'en-PH'});
  const comparisons=[];
  for(const frame of manifest) {
   await comparisonPage.setViewportSize(frame.viewport);await comparisonPage.emulateMedia({media:frame.media||'screen'});
   await comparisonPage.goto(pathToFileURL(path.join(out,frame.html)).href,{waitUntil:'load'});
   await comparisonPage.evaluate(async()=>{await document.fonts.ready;await Promise.all([...document.images].map(img=>img.decode()));});
   const portable=await comparisonPage.screenshot({fullPage:true,animations:'disabled'}),original=fs.readFileSync(path.join(out,frame.reference));
   const pixels=await comparisonPage.evaluate(async({a,b})=>{
    async function read(data){const image=new Image();image.src='data:image/png;base64,'+data;await image.decode();const canvas=document.createElement('canvas');canvas.width=image.width;canvas.height=image.height;const ctx=canvas.getContext('2d');ctx.drawImage(image,0,0);return {width:image.width,height:image.height,bytes:ctx.getImageData(0,0,image.width,image.height).data};}
    const x=await read(a),y=await read(b);if(x.width!==y.width||x.height!==y.height)return {sameSize:false,original:[x.width,x.height],exported:[y.width,y.height]};let changed=0,maxDelta=0;for(let i=0;i<x.bytes.length;i+=4){let delta=0;for(let c=0;c<3;c++)delta=Math.max(delta,Math.abs(x.bytes[i+c]-y.bytes[i+c]));if(delta>2)changed++;maxDelta=Math.max(maxDelta,delta);}return {sameSize:true,changedPixels:changed,totalPixels:x.width*x.height,changedPercent:Number((changed/(x.width*x.height)*100).toFixed(5)),maxDelta};
   },{a:original.toString('base64'),b:portable.toString('base64')});
   const native=await comparisonPage.evaluate(()=>({scripts:document.scripts.length,images:[...document.images].every(img=>img.src.startsWith('data:')),textNodes:(()=>{const walker=document.createTreeWalker(document.body,NodeFilter.SHOW_TEXT);let count=0;while(walker.nextNode())if(walker.currentNode.textContent.trim())count++;return count;})()}));
   comparisons.push({slug:frame.slug,...pixels,...native});
   const comparisonFile=path.join(out,'references',frame.slug+'-export-check.png');
   if(!pixels.sameSize||pixels.changedPercent>0.1)fs.writeFileSync(comparisonFile,portable);
   else if(fs.existsSync(comparisonFile))fs.unlinkSync(comparisonFile);
  }
  const sourceFiles=[];
  function copySource(dir,relative=''){for(const entry of fs.readdirSync(dir,{withFileTypes:true})){const rel=path.join(relative,entry.name);if(entry.isDirectory())copySource(path.join(dir,entry.name),rel);else if(/\.(jsx?|css)$/.test(entry.name)){const source=path.join(dir,entry.name),destination=path.join(out,'source/web/src',rel);fs.mkdirSync(path.dirname(destination),{recursive:true});fs.copyFileSync(source,destination);sourceFiles.push({path:'web/src/'+rel.replaceAll('\\','/'),sha256:crypto.createHash('sha256').update(fs.readFileSync(source)).digest('hex')});}}}
  copySource(path.join(web,'src'));fs.copyFileSync(path.join(web,'index.html'),path.join(out,'source/web/index.html'));
  for(const name of ['agusan-national-high-school.png','deped-seal.png','SOURCES.md'])fs.copyFileSync(path.join(web,'public/branding',name),path.join(out,'assets/branding',name));
  fs.writeFileSync(path.join(out,'screens.json'),JSON.stringify(manifest,null,2)+'\n');fs.writeFileSync(path.join(out,'source-files.json'),JSON.stringify(sourceFiles,null,2)+'\n');
  fs.writeFileSync(path.join(out,'validation.json'),JSON.stringify({screens:manifest.length,sourceErrors:errors,unmatchedAPIRequests:misses,comparisons},null,2)+'\n');
  const gallery='<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>ANHS actual website UI</title><style>body{font:15px Arial;margin:0;background:#edf2fa;color:#132343}header{padding:30px 40px;background:white;border-bottom:1px solid #dbe4f3}h1{margin:0 0 12px}p{max-width:950px;line-height:1.6}main{padding:30px;display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:24px}article{background:white;padding:20px;border-radius:12px}img{width:100%;height:390px;object-fit:contain;background:#f4f7fc}a{color:#2864f4}h2{font-size:18px}small{color:#62718b}@media(max-width:800px){main{grid-template-columns:1fr}}</style></head><body><header><h1>ANHS Vote / Actual website UI</h1><p>Captured from the existing React pages and original CSS. This collection replaces the earlier design concept. Names and counts use fixture data; the interface is the actual website. PNG images are visual references only. Import the HTML files to create editable layers.</p><a href="README.md">Figma handoff instructions</a></header><main>'+manifest.map(f=>'<article><h2>'+escaped(f.label)+'</h2><small>'+escaped(f.route)+' · '+f.viewport.width+' px</small><a href="'+f.html+'"><img src="'+f.reference+'" alt="'+escaped(f.label)+'"></a><p><a href="'+f.html+'">Open actual HTML screen</a> · <a href="'+f.reference+'">Reference screenshot</a></p></article>').join('')+'</main></body></html>';
  fs.writeFileSync(path.join(out,'preview.html'),gallery);
  console.log(JSON.stringify({done:manifest.length,differing:comparisons.filter(c=>!c.sameSize||c.changedPercent>0.1),resources:assetCache.size}));
 } finally {if(browser)await browser.close();await server.close();}
}
main().catch(error=>{console.error(error);process.exitCode=1;});
