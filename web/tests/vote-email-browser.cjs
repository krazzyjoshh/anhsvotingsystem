const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || '../../.browser-tools/node_modules/playwright');
const origin = process.env.BROWSER_BASE_URL || 'http://127.0.0.1:4000';
(async () => {
  const browser = await chromium.launch({headless:true,channel:'msedge'});
  try {
    for (const width of [1280,390]) {
      const page = await browser.newPage({viewport:{width,height:900}});
      const errors=[];page.on('pageerror',e=>errors.push(e.message));
      let confirmed=false,started=false;
      await page.route('**/api/**',async route=>{
        const req=route.request(), pathname=new URL(req.url()).pathname;
        let data={};
        if(pathname==='/api/public/network') data={cluster:'devnet',commitment:'confirmed',programId:'6Bc1ffmXTpmTyhnKpjQbPNzZ6z5sgcZwEQvepgFAM5zV'};
        if(pathname.endsWith('/verification/start')) { assert.deepEqual(req.postDataJSON(),{studentId:'000000000101'});started=true;data={verificationId:'test-browser-id',maskedEmail:'a***@gmail.com',resendAt:Date.now()+60000,expiresAt:Date.now()+600000}; }
        if(pathname.endsWith('/verification/status')) data={status:confirmed?'confirmed':'pending'};
        if(pathname.endsWith('/verification/confirm')) { assert.equal(req.postDataJSON().token,'a'.repeat(64));assert.equal(req.postDataJSON().answer,'yes');data={status:'confirmed'}; }
        await route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(data)});
      });
      await page.goto(origin+'/vote');
      await page.getByLabel('Student ID',{exact:true}).fill('000000000101');
      assert.equal(await page.getByLabel('Enter your token',{exact:true}).count(),0);
      await page.getByRole('button',{name:'Continue',exact:true}).click();
      await page.getByText(/We sent a confirmation to/).waitFor();assert.ok(started);
      assert.equal(await page.getByRole('button',{name:/Resend email/}).isDisabled(),true);
      assert.equal(await page.getByLabel('Enter your token',{exact:true}).count(),0);
      confirmed=true;
      await page.getByLabel('Enter your token',{exact:true}).waitFor({timeout:10000});
      assert.equal(await page.locator('.vote-card.vote-token-card').count(),1);
      assert.equal(await page.locator('#voter-token').getAttribute('maxLength'),'32');
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth),true);
      const destination=path.resolve('.runtime/auth-flow-browser');fs.mkdirSync(destination,{recursive:true});
      await page.screenshot({path:path.join(destination,`vote-${width}.png`),fullPage:true});
      await page.goto(origin+'/register');await page.waitForURL('**/vote');
      await page.goto(origin+'/vote/confirm#'+'a'.repeat(64)+'?answer=yes');
      await page.getByText(/Email confirmed. Return/).waitFor();assert.equal(new URL(page.url()).hash,'');
      assert.deepEqual(errors,[]);await page.close();
    }
    console.log('PASS: desktop/mobile sequential Vote card, masked email, cooldown, confirmation, old URL redirect, and no browser errors.');
  } finally { await browser.close(); }
})().catch(e=>{console.error(e);process.exitCode=1;});
