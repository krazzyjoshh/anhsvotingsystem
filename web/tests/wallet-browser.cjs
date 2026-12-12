// Browser-only disconnected-wallet safeguards. The isolated QA helper supplies
// chain-read fixtures. Actual signed payments are checked by server test:flow.
const assert = require('node:assert/strict');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
process.env.NODE_ENV = 'production';
const qa = require('../../server/tests/helpers/qa-app.cjs');
const security = require('../../server/src/registration-security');
let server, browser;
(async () => {
  qa.fixture({published:true});
  const added = qa.db.prepare("INSERT INTO students(lrn,first_name,last_name,grade,section,school_email) VALUES ('000000001001','Wallet','UI','Grade 7','A','wallet@school.example')").run();
  const code = security.issue(qa.db.prepare('SELECT * FROM students WHERE id=?').get(added.lastInsertRowid));
  const row = qa.db.prepare('SELECT id FROM voting_tokens WHERE student_id=?').get(added.lastInsertRowid);
  const token = require('../../server/src/voter-sessions').create(row.id,101,security.nullifier(code,101));
  server = qa.app.listen(0,'127.0.0.1');
  await new Promise(resolve=>server.once('listening',resolve));
  browser = await chromium.launch({channel:'msedge'});
  const page = await browser.newPage({viewport:{width:1365,height:900}});
  page.setDefaultTimeout(15000);
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.addInitScript(value=>{sessionStorage.setItem('voterToken',value);sessionStorage.setItem('selections',JSON.stringify({1:1}));},token);
  await page.goto(`http://127.0.0.1:${server.address().port}/vote/review`);
  await page.getByRole('heading',{name:'Review your vote',exact:true}).waitFor();
  const panel=page.getByRole('region',{name:'Solana wallet payment'});
  await panel.getByRole('heading',{name:'Wallet payment · devnet'}).waitFor();
  await panel.getByText(/0\.000001000 SOL, plus the RPC-quoted network fee/).waitFor();
  assert.match(await panel.innerText(),/Unavailable SOL/);
  assert.equal(await page.getByRole('button',{name:'Prepare wallet transaction'}).isDisabled(),true);
  assert.equal(qa.db.prepare('SELECT count(*) AS n FROM receipts').get().n,0);
  await panel.getByRole('button',{name:'Select Wallet',exact:true}).click();
  await page.getByRole('dialog').waitFor();
  assert.match(await page.getByRole('dialog').innerText(),/Phantom|Solflare|wallet/i);
  await page.keyboard.press('Escape');
  await page.setViewportSize({width:390,height:844});
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+2),true);
  assert.deepEqual(errors,[]);
  console.log('PASS Real Wallet Adapter UI: network/price shown, missing wallet blocks payment, no fake balance or receipt, wallet selector opens and mobile layout fits.');
})().catch(error=>{console.error(error.stack);process.exitCode=1;}).finally(async()=>{
  if(browser)await browser.close();
  if(server)await new Promise(resolve=>server.close(resolve));
  qa.close();
});
