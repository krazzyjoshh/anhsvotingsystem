const { test, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const jwt = require('jsonwebtoken');
process.env.VOTE_CONFIRMATION_ORIGIN = 'https://vote.example.org';
const qa = require('./helpers/qa-app.cjs');
const { db, settings, mailbox } = qa;
const security = require('../src/registration-security');
const server = qa.app.listen(0,'127.0.0.1');
const ready = new Promise(resolve => server.once('listening',resolve));
const admin = jwt.sign({sub:1,role:'admin'},process.env.JWT_SECRET);
let token, other;
async function request(path,body,method='POST',auth) {
  await ready;
  const response = await fetch(`http://127.0.0.1:${server.address().port}/api${path}`,{method,
    headers:{'Content-Type':'application/json','X-ANHS-Request':'1',...(auth?{Authorization:`Bearer ${auth}`}:{})},
    ...(body === undefined ? {} : {body:JSON.stringify(body)})});
  return { status:response.status, data:await response.json() };
}
const post = (path,body) => request('/vote/verification'+path,body);
function linkToken(index=mailbox.length-1) { return mailbox[index].text.match(/#([a-f0-9]{64})/)[1]; }
async function start() { const result=await post('/start',{studentId:'000000000101'}); assert.equal(result.status,200,JSON.stringify(result));return result.data; }
async function confirm() { const row=await start(); assert.equal((await post('/confirm',{token:linkToken(),answer:'yes'})).status,200); return row; }
beforeEach(() => {
  qa.fixture({published:true});
  db.prepare("INSERT INTO students(id,lrn,first_name,last_name,grade,section,school_email) VALUES (1,'000000000101','Ana','Cruz','Grade 7','Rizal','ana@gmail.com'),(2,'000000000102','Ben','Cruz','Grade 7','Rizal','ben@gmail.com')").run();
  token=security.issue(db.prepare('SELECT * FROM students WHERE id=1').get(),'admin');
  other=security.issue(db.prepare('SELECT * FROM students WHERE id=2').get(),'admin');
});
after(async () => { await new Promise(resolve=>server.close(resolve));qa.close(); });
test('full flow: admin address, hashed expiring link, cross-device confirmation, own token and verified session',async()=>{
  const row=await start(), secret=linkToken();
  assert.equal(row.maskedEmail,'a***@gmail.com');assert.equal(mailbox[0].to,'ana@gmail.com');
  const stored=db.prepare('SELECT * FROM vote_email_verifications').get();
  assert.notEqual(stored.confirmation_token_hash,secret);assert.equal(stored.confirmation_token_hash,crypto.createHash('sha256').update(secret).digest('hex'));
  assert.equal(stored.expires_at-stored.created_at,600000);
  assert.equal((await post('/status',{verificationId:row.verificationId})).data.status,'pending');
  assert.equal((await post('/confirm',{token:secret,answer:'yes'})).status,200);
  assert.equal((await post('/status',{verificationId:row.verificationId})).data.status,'confirmed');
  const login=await request('/vote/login',{token,verificationId:row.verificationId});assert.equal(login.status,200,JSON.stringify(login));
  assert.equal(db.prepare('SELECT email_confirmed FROM voter_sessions').get().email_confirmed,1);
  assert.ok(db.prepare('SELECT email_verified_at FROM students WHERE id=1').get().email_verified_at);
  assert.equal((await request('/vote/me',undefined,'GET',login.data.token)).status,200);
  assert.equal((await request('/vote/login',{token,verificationId:row.verificationId})).status,401);
});
test('unknown, inactive and blocked IDs receive a generic error without email',async()=>{
  for (const id of ['unknown',"' OR 1=1 --"]){assert.equal((await post('/start',{studentId:id})).data.error,'Student ID not found or not eligible to vote');}
  db.prepare('UPDATE students SET active=0 WHERE id=1').run();assert.equal((await post('/start',{studentId:'000000000101'})).status,400);assert.equal(mailbox.length,0);
});
test('already voted is rejected before sending email',async()=>{db.prepare('UPDATE students SET has_voted=1 WHERE id=1').run();assert.equal((await post('/start',{studentId:'000000000101'})).status,409);});
test('pending verification and direct token login cannot access voting',async()=>{
  assert.equal((await request('/vote/login',{token})).status,401);
  const row=await start();assert.equal((await request('/vote/login',{token,verificationId:row.verificationId})).status,401);
  assert.equal((await request('/vote/ballot',undefined,'GET')).status,401);
});
test('old sessions without email confirmation are refused',async()=>{
  const tokenId=db.prepare('SELECT id FROM voting_tokens WHERE student_id=1').get().id;
  const old=require('../src/voter-sessions').create(tokenId,101,security.nullifier(token,101));
  assert.equal((await request('/vote/me',undefined,'GET',old)).status,401);
});
test('wrong and another student token cannot consume verification',async()=>{
  const row=await confirm();
  for(const code of ['INVALID1',other]) assert.equal((await request('/vote/login',{token:code,verificationId:row.verificationId})).status,401);
  assert.equal(db.prepare('SELECT consumed FROM vote_email_verifications').get().consumed,0);
  assert.equal((await request('/vote/login',{token,verificationId:row.verificationId})).status,200);
});
test('used token and participation flag are independently enforced',async()=>{
  const row=await confirm();db.prepare('UPDATE voting_tokens SET used=1 WHERE student_id=1').run();
  assert.equal((await request('/vote/login',{token,verificationId:row.verificationId})).status,409);
  db.prepare('UPDATE voting_tokens SET used=0 WHERE student_id=1').run();db.prepare('UPDATE students SET has_voted=1 WHERE id=1').run();
  assert.equal((await request('/vote/login',{token,verificationId:row.verificationId})).status,409);
});
test('No rejects access and one-time Yes/No links cannot be replayed',async()=>{
  const row=await start(), secret=linkToken();assert.equal((await post('/confirm',{token:secret,answer:'no'})).data.status,'rejected');
  assert.equal((await post('/confirm',{token:secret,answer:'yes'})).status,400);
  assert.equal((await request('/vote/login',{token,verificationId:row.verificationId})).status,401);
});
test('expired confirmation and confirmed challenges do not authorize login',async()=>{
  const row=await confirm(), secret=linkToken();
  assert.equal((await post('/confirm',{token:secret,answer:'yes'})).status,400);
  db.prepare('UPDATE vote_email_verifications SET expires_at=0').run();
  assert.equal((await post('/status',{verificationId:row.verificationId})).data.status,'expired');
  assert.equal((await request('/vote/login',{token,verificationId:row.verificationId})).status,401);
});
test('resend cooldown, rotation and SMTP failure invalidate old links',async()=>{
  const row=await start(), old=linkToken();assert.equal((await post('/resend',{verificationId:row.verificationId})).status,429);
  db.prepare('UPDATE vote_email_verifications SET created_at=created_at-61000').run();
  assert.equal((await post('/resend',{verificationId:row.verificationId})).status,200);
  assert.equal((await post('/confirm',{token:old,answer:'yes'})).status,400);
  db.prepare('UPDATE vote_email_verifications SET created_at=created_at-61000').run();qa.failDelivery(true);
  assert.equal((await post('/start',{studentId:'000000000101'})).status,503);
  assert.equal(db.prepare("SELECT count(*) AS n FROM vote_email_verifications WHERE consumed=0").get().n,0);
});
test('Student ID, resend and token endpoints enforce persistent rate limits',async()=>{
  for(let i=0;i<20;i++) await post('/start',{studentId:'missing'+i});
  assert.equal((await post('/start',{studentId:'more'})).status,429);
  for(let i=0;i<30;i++) await request('/vote/login',{token});
  assert.equal((await request('/vote/login',{token})).status,429);
  for(let i=0;i<20;i++) await post('/resend',{verificationId:'missing'});
  assert.equal((await post('/resend',{verificationId:'missing'})).status,429);
});
test('registration endpoints are gone and all student management routes require admin auth',async()=>{
  assert.equal((await request('/registration/start',{})).status,404);
  for(const [path,method,body] of [['/students/1/email','PATCH',{email:'new@gmail.com'}],['/students/upload','POST',{csv:'a,b'}]])
    assert.equal((await request('/admin'+path,body,method)).status,401);
});
test('CSV canonical columns preview errors, skip invalid rows and upsert existing IDs',async()=>{
  settings.set('election_address','');settings.set('status','pending');
  const csv='student_id,full_name,grade_level,section,email\n000000000101,Ana Cruz,7,Rizal,ana@gmail.com\n000000000103,Cara Cruz,8,Mabini,cara@example.org\n000000000103,Cara Cruz,8,Mabini,cara@example.org\n000000000104,Dana Cruz,7,Rizal,bad-email';
  const preview=await request('/admin/students/preview',{csv},'POST',admin);assert.equal(preview.status,200);assert.equal(preview.data.count,2);assert.equal(preview.data.skipped,2);
  assert.ok(preview.data.warnings.some(s=>s.includes('existing')||s.includes('Existing')));assert.ok(preview.data.warnings.some(s=>s.includes('@gmail.com')));
  const result=await request('/admin/students/upload',{csv},'POST',admin);assert.equal(result.status,200,JSON.stringify(result));assert.equal(result.data.inserted,1);assert.equal(result.data.updated,1);
  assert.equal(db.prepare('SELECT count(*) AS n FROM students').get().n,3);
  assert.equal((await request('/admin/students/preview',{csv:'x'.repeat(2100000)},'POST',admin)).status,400);
});
test('email edit invalidates links and sessions; student deletion is unavailable for every election state',async()=>{
  const row=await confirm();assert.equal((await request('/admin/students/1/email',{email:'updated@gmail.com'},'PATCH',admin)).status,200);
  assert.equal((await request('/vote/login',{token,verificationId:row.verificationId})).status,401);
  const beforeStudents=db.prepare('SELECT * FROM students ORDER BY id').all();
  const beforeTokens=db.prepare('SELECT * FROM voting_tokens ORDER BY id').all();
  for(const status of ['pending','published','open','closed']){
    settings.set('status',status);settings.set('election_address',status==='pending'?'':'qa-election');
    for(const auth of [undefined,admin])for(const path of ['/admin/students','/admin/students/1','/admin/students/1/'])
      assert.equal((await request(path,undefined,'DELETE',auth)).status,404);
  }
  assert.deepEqual(db.prepare('SELECT * FROM students ORDER BY id').all(),beforeStudents);
  assert.deepEqual(db.prepare('SELECT * FROM voting_tokens ORDER BY id').all(),beforeTokens);
});
