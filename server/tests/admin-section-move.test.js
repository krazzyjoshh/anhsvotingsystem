const {test,after,beforeEach}=require('node:test');
const assert=require('node:assert/strict');
const jwt=require('jsonwebtoken');
const qa=require('./helpers/qa-app.cjs');
const {db,settings}=qa;
const security=require('../src/registration-security');
const server=qa.app.listen(0,'127.0.0.1');
const ready=new Promise(resolve=>server.once('listening',resolve));
const admin=jwt.sign({sub:1,role:'admin'},process.env.JWT_SECRET);
let student,code;
async function request(path,{method='GET',body,token=admin}={}){
  await ready;
  const response=await fetch(`http://127.0.0.1:${server.address().port}/api/admin${path}`,{method,
    headers:{'Content-Type':'application/json','X-ANHS-Request':'1',...(token?{Authorization:`Bearer ${token}`}:{})},
    ...(body===undefined?{}:{body:JSON.stringify(body)})});
  const text=await response.text();return{status:response.status,data:response.headers.get('content-type')?.includes('json')?JSON.parse(text):text};
}
const action=name=>request(`/voters/students/${student.id}/${name}`,{method:'POST',body:{}});
function challenge(){db.prepare("INSERT INTO vote_email_verifications(id,student_id,election_id,email,confirmation_token_hash,status,expires_at,created_at) VALUES ('browser-id',?,101,'ana@gmail.com','hash-only-fixture','confirmed',?,?)").run(student.id,Date.now()+600000,Date.now());}
beforeEach(()=>{
  qa.fixture({published:true});
  const result=db.prepare("INSERT INTO students(lrn,first_name,last_name,grade,section,school_email) VALUES ('STUDENT-101','Ana','Cruz','Grade 7','A','ana@gmail.com')").run();
  student=db.prepare('SELECT * FROM students WHERE id=?').get(result.lastInsertRowid);code=security.issue(student,'admin');
});
after(async()=>{await new Promise(resolve=>server.close(resolve));qa.close();});
test('relocated routes and audit are admin-only; legacy clients still read the same voter roll',async()=>{
  for(const path of ['/voters','/voters/email-settings','/voters/export?kind=tokens','/ledger/audit'])assert.equal((await request(path,{token:null})).status,401);
  assert.equal((await request('/voters/email-settings',{token:null,method:'POST',body:{domain:'*'}})).status,401);
  assert.equal((await request(`/voters/students/${student.id}/regenerate`,{token:null,method:'POST',body:{}})).status,401);
  const current=await request('/voters'),legacy=await request('/registration');assert.equal(current.status,200);assert.deepEqual(current.data.students,legacy.data.students);
});
test('Students can unblock historical rejected records without rotating their token',async()=>{
  db.prepare('UPDATE students SET registration_blocked=1 WHERE id=?').run(student.id);
  const result=await request(`/students/${student.id}/active`,{method:'PATCH',body:{active:true}});assert.equal(result.status,200);
  assert.equal(db.prepare('SELECT registration_blocked FROM students WHERE id=?').get(student.id).registration_blocked,0);
  assert.equal(db.prepare('SELECT code FROM voting_tokens WHERE student_id=?').get(student.id).code,code);
});
test('deactivating a student immediately invalidates email challenges and login sessions',async()=>{
  challenge();const tokenId=db.prepare('SELECT id FROM voting_tokens WHERE student_id=?').get(student.id).id;
  require('../src/voter-sessions').create(tokenId,101,security.nullifier(code,101),true);
  assert.equal((await request(`/students/${student.id}/active`,{method:'PATCH',body:{active:false}})).status,200);
  assert.equal(db.prepare('SELECT consumed FROM vote_email_verifications').get().consumed,1);
  assert.equal(db.prepare('SELECT count(*) AS n FROM voter_sessions').get().n,0);
  assert.equal(db.prepare('SELECT active FROM students WHERE id=?').get(student.id).active,0);
});
test('Tokens replaces/revokes credentials while retaining students and historical token bindings',async()=>{
  challenge();const replaced=await action('regenerate');assert.equal(replaced.status,200);assert.notEqual(replaced.data.token,code);
  assert.equal(db.prepare('SELECT state FROM voting_tokens WHERE code=?').get(code).state,'REVOKED');
  assert.equal(db.prepare('SELECT consumed FROM vote_email_verifications').get().consumed,1);
  assert.equal(db.prepare('SELECT count(*) AS n FROM students').get().n,1);
  assert.equal((await action('revoke')).status,200);assert.equal(db.prepare("SELECT count(*) AS n FROM voting_tokens WHERE state='ACTIVE'").get().n,0);
  assert.equal(db.prepare('SELECT count(*) AS n FROM voting_tokens WHERE student_id=?').get(student.id).n,2);
});
test('replacement does not bypass blocked/voted/processing eligibility or publishing/closed locks',async()=>{
  db.prepare('UPDATE students SET registration_blocked=1 WHERE id=?').run(student.id);assert.equal((await action('regenerate')).status,409);
  db.prepare('UPDATE students SET registration_blocked=0,has_voted=1 WHERE id=?').run(student.id);assert.equal((await action('regenerate')).status,409);
  db.prepare('UPDATE students SET has_voted=0 WHERE id=?').run(student.id);db.prepare("UPDATE voting_tokens SET state='VOTING'").run();assert.equal((await action('revoke')).status,409);
  db.prepare("UPDATE voting_tokens SET state='ACTIVE'").run();settings.set('publishing','1');assert.equal((await action('regenerate')).status,409);
  settings.set('publishing','0');settings.set('status','closed');assert.equal((await action('regenerate')).status,409);
});
test('Students email policy defaults to any provider and changes invalidate pending links',async()=>{
  challenge();assert.equal((await request('/voters/email-settings')).data.domain,'*');
  const saved=await request('/voters/email-settings',{method:'POST',body:{domain:'school.example'}});assert.equal(saved.status,200);
  assert.equal(db.prepare('SELECT consumed FROM vote_email_verifications').get().consumed,1);
  assert.equal(require('../src/registration-config').voterEmailAllowed('ana@gmail.com'),false);
  assert.equal(require('../src/registration-config').voterEmailAllowed('ana@school.example'),true);
  assert.equal((await request('/voters/email-settings',{method:'POST',body:{domain:'@bad'}})).status,400);
  assert.equal((await request('/voters/email-settings',{method:'POST',body:{domain:'*'}})).status,200);
});
test('missing-email completion works after publication despite retired registration_open setting',async()=>{
  db.prepare("UPDATE students SET school_email='' WHERE id=?").run(student.id);settings.set('registration_open','1');
  const body={csv:'LRN,SchoolEmail\nSTUDENT-101,ana@gmail.com'};
  assert.equal((await request('/voters/school-emails/preview',{method:'POST',body})).data.added,1);
  assert.equal((await request('/voters/school-emails/import',{method:'POST',body})).status,200);
  assert.equal(db.prepare('SELECT school_email FROM students WHERE id=?').get(student.id).school_email,'ana@gmail.com');
  assert.equal(db.prepare('SELECT code FROM voting_tokens WHERE student_id=?').get(student.id).code,code);
});
test('reports, token export and audit retain the uploaded records and moved operations',async()=>{
  const report=await request('/voters/export?kind=report');assert.match(report.data,/STUDENT-101/);assert.match(report.data,/EmailVerifiedAt/);
  const tokens=await request('/voters/export?kind=tokens');assert.match(tokens.data,new RegExp(code));
  const audit=await request('/ledger/audit');assert.equal(audit.status,200);assert.ok(audit.data.actions.some(a=>a.action==='ADMIN_TOKENS_EXPORTED'));
  assert.equal((await request('/voters/protocol',{method:'POST',body:{protocol:'receipt-v2'}})).status,409);
  settings.set('election_address','');settings.set('status','pending');settings.set('voting_protocol','legacy');
  assert.equal((await request('/voters/protocol',{method:'POST',body:{protocol:'receipt-v2'}})).status,200);assert.equal(settings.get('voting_protocol'),'receipt-v2');
});
