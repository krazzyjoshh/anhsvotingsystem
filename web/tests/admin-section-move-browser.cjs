const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE || '../../.browser-tools/node_modules/playwright');
const origin=process.env.BROWSER_BASE_URL || 'http://127.0.0.1:4000';
(async()=>{
  const browser=await chromium.launch({headless:true,channel:'msedge'});
  try{
    for(const width of [1280,390]){
      const context=await browser.newContext({viewport:{width,height:1000}});
      await context.addInitScript(()=>localStorage.setItem('adminToken','test-admin'));
      const calls=[],errors=[];let domain='*',blocked=true,protocol='receipt-v2';
      await context.route('**/api/**',async route=>{
        const req=route.request(),url=new URL(req.url()),p=url.pathname;
        calls.push({path:p,method:req.method(),body:req.postData()?req.postDataJSON():null});
        let data={};
        if(p==='/api/admin/me')data={id:1,email:'admin@example.invalid'};
        else if(p==='/api/admin/stats')data={students:1,activeStudents:1,voted:0,turnout:0,positions:1,candidates:1,tokens:1,usedTokens:0,status:'pending',published:false,protocol};
        else if(p==='/api/admin/results')data={published:false,positions:[]};
        else if(p==='/api/admin/election/settings')data={title:'Election',schoolYear:'2026-2027',periodStart:'',periodEnd:'',announcement:'',published:false};
        else if(p==='/api/admin/students')data={students:[{id:1,lrn:'STUDENT-101',first_name:'Ana',last_name:'Cruz',grade:'Grade 7',section:'A',sex:'Female',school_email:'ana@gmail.com',active:1,registration_blocked:blocked?1:0,has_voted:0,email_verified_at:null}],sections:[{grade:'Grade 7',section:'A'}],missingEmails:0,total:1,page:1,pageSize:50,totalPages:1};
        else if(p==='/api/admin/students/1/active'){blocked=false;data={active:true};}
        else if(p==='/api/admin/voters/email-settings'){if(req.method()==='POST')domain=req.postDataJSON().domain;data={domain,emailAvailable:true};}
        else if(p==='/api/admin/voters/school-emails/preview')data={added:1,unchanged:0,total:1};
        else if(p==='/api/admin/voters/school-emails/import')data={added:1,unchanged:0,total:1};
        else if(p==='/api/admin/tokens')data={tokens:[{id:1,student_id:1,code:'A'.repeat(32),first_name:'Ana',last_name:'Cruz',grade:'Grade 7',section:'A',student_active:1,state:'ACTIVE',used:0}],unused:1,sections:[{grade:'Grade 7',section:'A'}],total:1,page:1,pageSize:50,totalPages:1};
        else if(p==='/api/admin/voters/students/1/regenerate')data={ok:true,token:'B'.repeat(32)};
        else if(p==='/api/admin/voters/students/1/revoke')data={ok:true};
        else if(p==='/api/admin/blockchain')data={published:false,protocol,cluster:'devnet',wallet:'authority-public-key',programId:'program-public-key',balance:1,balanceLamports:1e9,positions:1,tokens:1,totalTokens:1,job:{running:false,done:0,total:0},estimate:{publish:0.001,perVoter:0.001,allVoters:0.001},feePayer:{address:'relayer-public-key',balance:0.09999,lowBalance:true}};
        else if(p==='/api/admin/voters/protocol'){protocol='receipt-v2';data={protocol};}
        else if(p==='/api/admin/ledger')data={electionId:101,status:'pending',positions:[],receipts:[],legacyReceipts:0,tokensRegistered:0,published:false};
        else if(p==='/api/admin/ledger/audit')data={actions:[{id:1,actor:'admin',action:'ADMIN_REVOKE',subject_id:1,created_at:'2026-12-06'}]};
        if(p==='/api/admin/voters/export')return route.fulfill({status:200,contentType:'text/csv',body:'LRN,Token\nSTUDENT-101,TEST-ONLY'});
        await route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(data)});
      });
      const page=await context.newPage();page.on('pageerror',e=>errors.push(e.message));page.on('dialog',dialog=>dialog.accept());
      await page.goto(origin+'/admin/registration');await page.waitForURL('**/admin/students');
      await page.getByRole('heading',{name:'Students',exact:true}).waitFor();
      assert.equal(await page.getByRole('button',{name:/^Delete(?: all)?$/}).count(),0);
      assert.equal(await page.getByRole('button',{name:'Edit email',exact:true}).count(),0);
      assert.equal(await page.getByRole('dialog',{name:'Edit email',exact:true}).count(),0);
      assert.equal(await page.locator('a[href="/admin/registration"]').count(),0);
      await page.getByRole('button',{name:'Unblock',exact:true}).click();await page.getByRole('button',{name:'Set inactive',exact:true}).waitFor();
      await page.getByRole('button',{name:'Email settings',exact:true}).click();
      await page.getByLabel('Allowed email providers').selectOption('gmail');await page.getByRole('button',{name:'Save email settings',exact:true}).click();
      await page.getByRole('dialog',{name:'Email settings',exact:true}).getByText(/Email settings saved/).waitFor();await page.keyboard.press('Escape');
      assert.ok(calls.some(c=>c.path==='/api/admin/voters/email-settings'&&c.body?.domain==='gmail.com'));
      const downloaded=page.waitForEvent('download');await page.getByRole('button',{name:'Export report',exact:true}).click();await downloaded;
      await page.getByRole('button',{name:'CSV upload',exact:true}).click();await page.getByRole('button',{name:'Complete missing emails',exact:true}).click();
      await page.getByLabel('School email CSV',{exact:true}).setInputFiles({name:'emails.csv',mimeType:'text/csv',buffer:Buffer.from('LRN,SchoolEmail\nSTUDENT-101,ana@gmail.com')});
      await page.getByRole('button',{name:'Preview school emails',exact:true}).click();await page.getByRole('button',{name:'Import missing school emails',exact:true}).click();
      await page.getByText('1 missing school email(s) completed. 0 unchanged.').waitFor();await page.keyboard.press('Escape');
      await page.goto(origin+'/admin/tokens');await page.getByRole('heading',{name:'Tokens',exact:true}).waitFor();
      await page.getByRole('cell',{name:'A'.repeat(32),exact:true}).waitFor();
      assert.equal(await page.getByRole('button',{name:/^(Replace(?: token)?|Revoke)$/}).count(),0);
      assert.equal(await page.getByRole('columnheader',{name:'Actions',exact:true}).count(),0);
      await page.getByLabel('Generate mode',{exact:true}).selectOption('name');
      assert.equal(await page.getByRole('button',{name:'Replace token',exact:true}).count(),0);
      assert.equal(await page.getByRole('button',{name:'Generate',exact:true}).count(),1);
      assert.ok(!calls.some(c=>/\/(regenerate|revoke)$/.test(c.path)));
      protocol='legacy';await page.goto(origin+'/admin/blockchain');await page.getByRole('button',{name:'Enable wallet voting',exact:true}).click();
      await page.getByText(/Wallet voting enabled for this unpublished election/).waitFor();assert.equal(await page.getByRole('button',{name:'Enable wallet voting',exact:true}).count(),0);
      await page.getByText('relayer-public-key',{exact:true}).waitFor();
      assert.equal(await page.getByText(/Low or unavailable fee payer balance|School relayer needs funding|Relayer balance could not be checked/).count(),0);
      await page.goto(origin+'/admin/ledger');await page.getByRole('heading',{name:'Recent audit actions',exact:true}).waitFor();await page.getByText('ADMIN_REVOKE',{exact:true}).waitFor();
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);assert.deepEqual(errors,[]);
      assert.ok(!calls.some(c=>c.path.startsWith('/api/admin/registration')));
      const folder=path.resolve('.runtime/admin-section-move-browser');fs.mkdirSync(folder,{recursive:true});await page.screenshot({path:path.join(folder,`ledger-${width}.png`),fullPage:true});
      await context.close();
    }
    console.log('PASS: desktop/mobile Students has no Edit email, Tokens has no Replace/Revoke controls, generation remains available, and other admin sections work.');
  }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
