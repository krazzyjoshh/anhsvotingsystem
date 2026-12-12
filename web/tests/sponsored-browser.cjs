const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE || '../../.browser-tools/node_modules/playwright');
const origin=process.env.BROWSER_BASE_URL || 'http://127.0.0.1:4000';
(async()=>{
  const browser=await chromium.launch({headless:true,channel:'msedge'});
  const output=path.resolve('.runtime/sponsored-browser');fs.mkdirSync(output,{recursive:true});
  try{
    for(const width of [1280,390])for(const scenario of ['submit','timeout-reload']){
      const context=await browser.newContext({viewport:{width,height:900}}),page=await context.newPage();
      const errors=[],walletRequests=[];let posts=0,checks=0,confirmed=false;
      const receipt={receiptCode:'AAD8A074C3081C6BA2',electionId:123,kind:'sponsored-sol',signatures:['test-chain-signature'],explorers:['https://explorer.solana.com/tx/test-chain-signature?cluster=devnet']};
      page.on('pageerror',error=>errors.push(error.message));
      await context.addInitScript(()=>{
        if(!sessionStorage.getItem('browserFixtureInitialized')){
          sessionStorage.setItem('browserFixtureInitialized','1');
          sessionStorage.setItem('voterToken','browser-test-session');
          sessionStorage.setItem('selections',JSON.stringify({1:11}));
        }
      });
      await page.route('**/api/**',async route=>{
        const request=route.request(),url=new URL(request.url());let status=200,data={};
        if(url.pathname.includes('/wallet/'))walletRequests.push(url.pathname);
        if(url.pathname==='/api/vote/me')data={title:'School election',student:{fullName:'Test Student',grade:'Grade 7',section:'A'}};
        else if(url.pathname==='/api/vote/ballot')data={title:'School election',positions:[{id:1,name:'President',candidates:[{id:11,full_name:'Test Candidate'}]}]};
        else if(url.pathname==='/api/vote/submit'){
          posts++;assert.deepEqual(request.postDataJSON(),{selections:{1:11}});
          if(scenario==='timeout-reload'){await route.abort('failed');return;}
          data={state:'pending'};
        }else if(url.pathname==='/api/vote/submission'){
          checks++;data=confirmed?{state:'confirmed',receipt}:{state:'pending'};
        }else if(url.pathname==='/api/vote/receipt')data=receipt;
        else if(url.pathname==='/api/public/receipt/'+receipt.receiptCode)data={valid:true,createdAt:'2026-12-06 00:00:00',signature:receipt.signatures[0],...receipt};
        else if(url.pathname!=='/api/vote/logout')throw Error('Unexpected browser API: '+url.pathname);
        await route.fulfill({status,contentType:'application/json',body:JSON.stringify(data)});
      });
      await page.goto(origin+'/vote/review');
      await page.getByRole('button',{name:'Submit vote',exact:true}).waitFor();
      assert.equal(await page.getByRole('button',{name:'Edit',exact:true}).isEnabled(),true);
      assert.equal(await page.getByText(/Select Wallet|Wallet payment|Treasury payment|RPC wallet balance|SOL/).count(),0);
      await page.screenshot({path:path.join(output,`review-${width}-${scenario}.png`),fullPage:true});
      await page.getByRole('button',{name:'Submit vote',exact:true}).click();
      await page.getByRole('button',{name:'Check vote status',exact:true}).waitFor();
      assert.equal(await page.getByRole('button',{name:'Edit',exact:true}).isDisabled(),true);
      if(scenario==='timeout-reload'){
        await page.reload();await page.getByRole('button',{name:'Check vote status',exact:true}).waitFor();
        assert.equal(await page.evaluate(()=>JSON.parse(sessionStorage.getItem('selections'))[1]),11);
      }
      confirmed=true;
      await page.getByRole('button',{name:'Check vote status',exact:true}).click();
      await page.waitForURL('**/vote/receipt');await page.getByText(receipt.receiptCode,{exact:true}).waitFor();
      assert.equal(await page.getByText('test-chain-signature',{exact:true}).count(),0);
      assert.equal(await page.locator('a[target="_blank"]').count(),0);
      assert.equal(posts,1,'Pending recovery must not create another vote');assert.ok(checks>0);
      assert.deepEqual(walletRequests,[]);assert.deepEqual(errors,[]);
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth),true);
      await page.screenshot({path:path.join(output,`receipt-${width}-${scenario}.png`),fullPage:true});
      await page.getByRole('link',{name:'/verify',exact:true}).click();
      await page.getByLabel('Receipt code',{exact:true}).fill(receipt.receiptCode);
      await page.getByRole('button',{name:'Verify',exact:true}).click();
      await page.getByRole('heading',{name:'Valid receipt code',exact:true}).waitFor();
      assert.equal(await page.getByText('test-chain-signature',{exact:true}).count(),0);
      assert.equal(await page.locator('a[target="_blank"]').count(),0);
      assert.deepEqual(errors,[]);
      await context.close();
    }
    console.log('PASS: desktop/mobile sponsored submission, receipt, no student wallet calls, timeout/reload recovery, single submission and no page errors.');
  }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
