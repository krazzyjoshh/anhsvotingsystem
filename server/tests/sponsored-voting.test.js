const {test,after,beforeEach}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),crypto=require('node:crypto');
const anchor=require('@anchor-lang/core');
const {web3}=anchor;
const directory=fs.mkdtempSync(path.join(os.tmpdir(),'anhs-sponsored-'));
const genesis='EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG';
Object.assign(process.env,{DB_PATH:path.join(directory,'test.sqlite'),JWT_SECRET:crypto.randomBytes(32).toString('hex'),
  TOKEN_PEPPER:crypto.randomBytes(32).toString('hex'),OTP_SECRET:crypto.randomBytes(32).toString('hex'),NULLIFIER_SECRET:crypto.randomBytes(32).toString('hex'),
  ADMIN_EMAIL:'test-admin@example.invalid',ADMIN_PASSWORD:crypto.randomBytes(24).toString('hex'),SOLANA_COMMITMENT:'confirmed',APP_ORIGIN:''});
const payer=web3.Keypair.generate(),authority=web3.Keypair.generate(),electionAddress=web3.Keypair.generate().publicKey;
let db,relay,ready=true,mode='',schoolBalance,height,rpcGenesis,blockhashes,transactions,statuses,receipts,sends,tokenId,nullifier,session,onFee,releaseFee;
const fee=5000,rent=90000;
const rpc={
  getGenesisHash:async()=>rpcGenesis,
  getLatestBlockhash:async()=>{blockhashes++;return{blockhash:web3.Keypair.generate().publicKey.toBase58(),lastValidBlockHeight:100};},
  getFeeForMessage:async()=>{if(mode==='hold-fee'){onFee();await new Promise(resolve=>{releaseFee=resolve;});}return{value:fee};},getBalance:async()=>schoolBalance,getMinimumBalanceForRentExemption:async()=>rent,
  getBlockHeight:async()=>height,
  getSignatureStatuses:async signatures=>({value:signatures.map(sig=>statuses.get(sig)||null)}),
  getTransaction:async signature=>transactions.get(signature)||null,
  sendRawTransaction:async raw=>{
    const tx=web3.Transaction.from(raw),signature=anchor.utils.bytes.bs58.encode(tx.signature);
    assert.ok(db.prepare('SELECT 1 FROM sponsored_vote_intents WHERE signature=?').get(signature),'Persist before broadcasting');
    assert.equal(db.prepare('SELECT state FROM voting_tokens WHERE id=?').get(tokenId).state,'VOTING');
    assert.equal(tx.feePayer.toBase58(),payer.publicKey.toBase58());assert.equal(tx.signatures.length,1);assert.ok(tx.verifySignatures());
    assert.equal(tx.instructions.length,1);assert.equal(tx.instructions[0].programId.toBase58(),program.programId.toBase58());
    sends.push(Buffer.from(raw).toString('base64'));
    if(mode==='timeout-before')throw Error('PRIVATE_RPC_URL transport timeout');
    if(!transactions.has(signature)){
      const message=tx.compileMessage(),index=message.accountKeys.findIndex(key=>key.equals(relay.receiptPda(101,nullifier)));
      assert.ok(index>0);const pre=message.accountKeys.map(()=>2000000);pre[0]=schoolBalance;pre[index]=0;
      const post=[...pre];post[0]-=fee+rent;post[index]=rent;schoolBalance=post[0];
      transactions.set(signature,{slot:123,transaction:{signatures:[signature],message},meta:{err:null,fee,preBalances:pre,postBalances:post}});
      statuses.set(signature,{err:null,confirmationStatus:mode==='processing'?'processed':'confirmed'});receipts.add(nullifier);
    }
    if(mode==='timeout-after')throw Error('PRIVATE_RPC_URL transport timeout');
    return signature;
  },
};
const provider=new anchor.AnchorProvider(rpc,new anchor.Wallet(authority),{});
const program=new anchor.Program(require('../../chain/target/idl/voting_system.json'),provider);
const mockChain={programId:program.programId,authority:authority.publicKey,electionPda:()=>electionAddress,
  receiptContext:()=>({program,receiptProgram:program,feeKeypair:payer,authority:authority.publicKey,connection:rpc,sys:web3.SystemProgram.programId}),
  results:async()=>({status:1,title:'Test election',electionAddress:electionAddress.toBase58(),positions:[{index:0,name:'President',candidates:[{name:'Ana',votes:0},{name:'Zed',votes:0}]}]}),
  explorerTx:signature=>'https://explorer.solana.com/tx/'+signature+'?cluster=devnet'};
const put=(name,exports)=>{const id=require.resolve(name);require.cache[id]={id,filename:id,loaded:true,exports};};
put('../src/chain',mockChain);
put('../src/solana-network',{config:()=>({cluster:'devnet',expected:genesis,commitment:process.env.SOLANA_COMMITMENT}),connection:()=>rpc});
const app=require('../src/index');db=require('../src/db');
const settings=require('../src/settings'),security=require('../src/registration-security'),sponsored=require('../src/sponsored-voting');
relay=require('../src/receipt-chain');
relay.assertReady=async()=>{if(!ready)throw Object.assign(Error('Relay setup incomplete'),{status:409});return{ready:true};};
relay.hasReceipt=async(_id,n)=>receipts.has(n);
const server=app.listen(0,'127.0.0.1'),listening=new Promise(resolve=>server.once('listening',resolve));
async function request(route,{method='GET',body,auth=session}={}){
  await listening;const response=await fetch(`http://127.0.0.1:${server.address().port}/api/vote${route}`,{method,
    headers:{'Content-Type':'application/json','X-ANHS-Request':'1',...(auth?{Authorization:`Bearer ${auth}`}:{})},...(body===undefined?{}:{body:JSON.stringify(body)})});
  return{status:response.status,data:await response.json()};
}
const submit=(selections={1:11})=>request('/submit',{method:'POST',body:{selections}});
function latest(){return db.prepare('SELECT * FROM sponsored_vote_intents ORDER BY rowid DESC LIMIT 1').get();}
beforeEach(()=>{
  for(const table of ['sponsored_vote_intents','wallet_vote_intents','vote_email_verifications','private_vote_submissions','receipt_transactions','receipts','voter_sessions','voting_tokens','candidates','students','positions','settings','registration_limits'])db.prepare(`DELETE FROM ${table}`).run();
  settings.set('voting_protocol','receipt-v2');settings.set('election_id',101);settings.set('election_address',electionAddress.toBase58());settings.set('status','open');
  db.prepare("INSERT INTO students(id,lrn,first_name,last_name,grade,section,school_email) VALUES (1,'000000000101','Test','Student','Grade 7','A','student@example.invalid')").run();
  db.prepare("INSERT INTO positions(id,name) VALUES (1,'President')").run();db.prepare("INSERT INTO candidates(id,position_id,full_name) VALUES (11,1,'Ana'),(12,1,'Zed')").run();
  const code=security.issue(db.prepare('SELECT * FROM students WHERE id=1').get(),'admin');tokenId=db.prepare('SELECT id FROM voting_tokens WHERE student_id=1').get().id;
  nullifier=security.nullifier(code,101);session=require('../src/voter-sessions').create(tokenId,101,nullifier,true);
  ready=true;mode='';schoolBalance=1000000000;height=10;rpcGenesis=genesis;blockhashes=0;transactions=new Map();statuses=new Map();receipts=new Set();sends=[];
  process.env.SOLANA_COMMITMENT='confirmed';delete process.env.TREASURY_WALLET;delete process.env.VOTE_PRICE_SOL;require('../src/election').invalidate();
});
after(async()=>{await new Promise(resolve=>server.close(resolve));db.close();if(path.dirname(directory)!==os.tmpdir()||!path.basename(directory).startsWith('anhs-sponsored-'))throw Error('Unsafe cleanup path');fs.rmSync(directory,{recursive:true,force:true});});

test('school signs/pays exactly one real signed ballot; verified RPC fee/rent and receipt precede participation',async()=>{
  const first=await submit();assert.equal(first.status,200,JSON.stringify(first));assert.equal(first.data.state,'pending');
  assert.equal(db.prepare('SELECT has_voted FROM students').get().has_voted,0);assert.equal(db.prepare('SELECT count(*) AS n FROM receipts').get().n,0);
  assert.deepEqual(Object.keys(first.data),['state']);assert.equal(sends.length,1);
  const done=await request('/submission');assert.equal(done.status,200,JSON.stringify(done));assert.equal(done.data.state,'confirmed');assert.equal(done.data.receipt.kind,'sponsored-sol');
  const intent=latest();assert.equal(intent.payer,payer.publicKey.toBase58());assert.equal(intent.fee_lamports,fee);assert.equal(intent.rent_lamports,rent);assert.equal(intent.balance_before-intent.balance_after,fee+rent);
  assert.equal(db.prepare('SELECT has_voted FROM students').get().has_voted,1);assert.equal(db.prepare('SELECT voted_at FROM students').get().voted_at,null);
  assert.equal((await request('/receipt')).data.receiptCode,done.data.receipt.receiptCode);assert.equal((await submit()).data.receipt.receiptCode,done.data.receipt.receiptCode);
  assert.equal(sends.length,1);assert.equal(db.prepare('SELECT count(*) AS n FROM wallet_vote_intents').get().n,0);
});
test('simultaneous and repeated submissions cannot charge the relayer twice',async()=>{
  mode='hold-fee';const entered=new Promise(resolve=>{onFee=resolve;});const first=submit();await entered;
  let second;try{second=await submit();}finally{releaseFee();}assert.equal(second.status,423);assert.equal((await first).status,200);
  await request('/submission');await submit();assert.equal(sends.length,1);assert.equal(blockhashes,1);assert.equal(schoolBalance,1000000000-fee-rent);
});
test('all-abstain ballots still create a funded on-chain receipt and participation record',async()=>{
  await submit({1:null});assert.equal(program.coder.instruction.decode(web3.Transaction.from(Buffer.from(sends[0],'base64')).instructions[0].data).data.choices[0],255);
  assert.equal((await request('/submission')).data.state,'confirmed');assert.equal(db.prepare('SELECT has_voted FROM students').get().has_voted,1);
});
test('no session, unverified session, fake success and malformed ballots cannot spend school SOL',async()=>{
  assert.equal((await request('/submit',{method:'POST',body:{selections:{1:11}},auth:null})).status,401);
  db.prepare('UPDATE voter_sessions SET email_confirmed=0').run();assert.equal((await submit()).status,401);db.prepare('UPDATE voter_sessions SET email_confirmed=1').run();
  for(const body of [{selections:{1:11},success:true,signature:'fake'},{selections:[]},{selections:{1:999}},{selections:{1:11,2:12}},{}])
    assert.equal((await request('/submit',{method:'POST',body})).status,400,JSON.stringify(body));
  assert.equal(sends.length,0);assert.equal((await request('/wallet/prepare',{method:'POST',body:{wallet:payer.publicKey.toBase58(),selections:{1:11}}})).status,410);
});
test('ineligible students and closed elections cannot start a funded transaction',async()=>{
  db.prepare('UPDATE students SET active=0').run();assert.equal((await submit()).status,403);
  db.prepare('UPDATE students SET active=1,registration_blocked=1').run();assert.equal((await submit()).status,403);
  db.prepare('UPDATE students SET registration_blocked=0,has_voted=1').run();assert.equal((await submit()).status,409);
  db.prepare('UPDATE students SET has_voted=0').run();await assert.rejects(sponsored.submit({tokenId,voterElectionId:101,voterNullifier:nullifier,body:{selections:{1:11}}},[{id:1,candidates:[{id:11}]}],2),{status:403});assert.equal(sends.length,0);
});
test('wrong genesis, unfunded relayer and unavailable setup fail before signing/broadcast',async()=>{
  rpcGenesis='wrong-network';assert.equal((await submit()).data.code,'VOTE_NETWORK');rpcGenesis=genesis;
  schoolBalance=1;assert.equal((await submit()).data.code,'VOTE_FUNDS');schoolBalance=1000000000;
  ready=false;assert.equal((await submit()).data.code,'VOTE_SETUP');assert.equal(sends.length,0);assert.equal(latest(),undefined);
});
test('a lost response recovers the same signature without another charge',async()=>{
  mode='timeout-after';const first=await submit();assert.equal(first.status,503);assert.ok(!JSON.stringify(first).includes('PRIVATE'));
  const signature=latest().signature;mode='';const result=await request('/submission');assert.equal(result.data.state,'confirmed');assert.equal(result.data.receipt.signatures[0],signature);assert.equal(sends.length,1);
});
test('startup reconciliation re-broadcasts persisted signed bytes and never creates another signature',async()=>{
  mode='timeout-before';assert.equal((await submit()).status,503);const signature=latest().signature;mode='';
  const stop=sponsored.startReconciliation();try{for(let i=0;i<100&&sends.length<2;i++)await new Promise(resolve=>setTimeout(resolve,10));assert.equal(sends.length,2);assert.equal(sends[0],sends[1]);assert.equal(latest().signature,signature);
    const result=await request('/submission');assert.equal(result.data.state,'confirmed');assert.equal(schoolBalance,1000000000-fee-rent);
  }finally{stop();}
});
test('changed selections cannot replace a pending ballot; finalized commitment is respected',async()=>{
  process.env.SOLANA_COMMITMENT='finalized';await submit();assert.equal((await submit({1:12})).data.code,'VOTE_LOCKED');assert.equal((await request('/submission')).data.state,'pending');
  assert.equal(db.prepare('SELECT has_voted FROM students').get().has_voted,0);statuses.set(latest().signature,{err:null,confirmationStatus:'finalized'});assert.equal((await request('/submission')).data.state,'confirmed');assert.equal(sends.length,1);
});
test('only finalized expiry with no status or receipt allows a replacement signature',async()=>{
  mode='timeout-before';await submit();const old=latest().signature;height=101;assert.equal((await request('/submission')).data.state,'expired');
  assert.equal(db.prepare('SELECT state FROM voting_tokens').get().state,'ACTIVE');height=10;mode='';await submit({1:12});assert.notEqual(latest().signature,old);assert.equal((await request('/submission')).data.state,'confirmed');
});
test('unknown signature plus an on-chain receipt keeps the vote locked even after expiry',async()=>{
  mode='timeout-before';await submit();height=101;receipts.add(nullifier);assert.equal((await request('/submission')).status,503);assert.equal((await submit()).status,503);assert.equal(sends.length,1);assert.equal(db.prepare('SELECT state FROM voting_tokens').get().state,'VOTING');
});
test('a definitively failed transaction releases eligibility without recording a vote',async()=>{
  await submit();statuses.set(latest().signature,{err:{InstructionError:[0,'Custom']},confirmationStatus:'finalized'});assert.equal((await request('/submission')).data.state,'failed');assert.equal(db.prepare('SELECT state FROM voting_tokens').get().state,'ACTIVE');assert.equal(db.prepare('SELECT has_voted FROM students').get().has_voted,0);assert.equal(db.prepare('SELECT count(*) AS n FROM receipts').get().n,0);
});
for(const [label,tamper]of [
  ['wrong signature',tx=>{tx.transaction.signatures[0]='fake';}],
  ['missing execution metadata',tx=>{tx.meta=null;}],
  ['wrong fee payer debit',tx=>{tx.meta.postBalances[0]++;}],
  ['wrong rent',tx=>{tx.meta.fee++;}],
  ['different message',tx=>{tx.transaction.message.recentBlockhash=web3.Keypair.generate().publicKey.toBase58();}],
])test('RPC proof rejects '+label+' without marking a student voted',async()=>{
  await submit();tamper(transactions.get(latest().signature));const result=await request('/submission');assert.equal(result.status,503);assert.equal(result.data.code,'VOTE_PROOF');assert.equal(db.prepare('SELECT has_voted FROM students').get().has_voted,0);assert.equal(db.prepare('SELECT count(*) AS n FROM receipts').get().n,0);
});
test('missing on-chain receipt and historical pending submissions cannot create duplicate votes',async()=>{
  await submit();receipts.clear();assert.equal((await request('/submission')).data.state,'pending');assert.equal(db.prepare('SELECT has_voted FROM students').get().has_voted,0);
});
test('an old sponsored submission must be reconciled before starting the new protocol',async()=>{
  db.prepare("INSERT INTO private_vote_submissions(election_id,nullifier,signature,last_valid_block_height,ballot_digest) VALUES (101,?,'old-signature',100,'old-digest')").run(nullifier);
  assert.equal((await submit()).data.code,'VOTE_PREVIOUS');assert.equal(sends.length,0);
});
