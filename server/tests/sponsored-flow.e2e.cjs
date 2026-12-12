// Real SOL/receipt verification against an explicitly selected loopback validator.
// Never opens operator data or accepts a public RPC endpoint.
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const anchor=require('@anchor-lang/core'),{web3}=anchor;
async function main(){
  const endpoint=process.env.LOCAL_SOLANA_RPC_URL;
  if(!endpoint || !['127.0.0.1','localhost','[::1]'].includes(new URL(endpoint).hostname))throw Error('Set LOCAL_SOLANA_RPC_URL to an isolated loopback validator. Public networks are forbidden.');
  const rpc=new web3.Connection(endpoint,'confirmed'),genesis=await rpc.getGenesisHash();
  const directory=fs.mkdtempSync(path.join(os.tmpdir(),'anhs-sponsored-e2e-'));
  let server,db,stop;
  try{
    const authority=web3.Keypair.generate(),payer=web3.Keypair.generate();
    const envFile=path.join(directory,'test.env'),walletFile=path.join(directory,'authority.json');
    fs.writeFileSync(envFile,'# Isolated test configuration\n');fs.writeFileSync(walletFile,JSON.stringify([...authority.secretKey]));
    Object.assign(process.env,{ANHS_ENV_FILE:envFile,NODE_ENV:'test',DB_PATH:path.join(directory,'test.sqlite'),
      JWT_SECRET:crypto.randomBytes(32).toString('hex'),ADMIN_EMAIL:'e2e-admin@example.invalid',ADMIN_PASSWORD:crypto.randomBytes(24).toString('hex'),
      TOKEN_PEPPER:crypto.randomBytes(32).toString('hex'),OTP_SECRET:crypto.randomBytes(32).toString('hex'),NULLIFIER_SECRET:crypto.randomBytes(32).toString('hex'),
      SOLANA_RPC_URL:endpoint,RPC_URL:endpoint,SOLANA_CLUSTER:'localnet',SOLANA_EXPECTED_GENESIS_HASH:genesis,SOLANA_COMMITMENT:'confirmed',
      SOLANA_PROGRAM_ID:require('../../chain/target/idl/voting_system.json').address,WALLET_PATH:walletFile,AUTHORITY_SECRET_KEY:'',WALLET_JSON:'',
      FEE_PAYER_SECRET_KEY:JSON.stringify([...payer.secretKey]),TREASURY_WALLET:'',VOTE_PRICE_SOL:'',APP_ORIGIN:'',TRUST_PROXY_HOPS:'',
      SCHOOL_EMAIL_DOMAIN:'*',SMTP_HOST:'smtp.test.invalid',SMTP_FROM:'test@example.invalid',VOTE_CONFIRMATION_ORIGIN:'https://vote.example.invalid'});
    const mailbox=[];
    require('nodemailer').createTransport=()=>({sendMail:async message=>{mailbox.push(message);},close(){}});
    for(const wallet of [authority,payer]){const sig=await rpc.requestAirdrop(wallet.publicKey,10*web3.LAMPORTS_PER_SOL);await rpc.confirmTransaction(sig,'confirmed');}
    const app=require('../src/index');db=require('../src/db');const settings=require('../src/settings'),chain=require('../src/chain'),relay=require('../src/receipt-chain');
    const electionId=Date.now();settings.set('voting_protocol','receipt-v2');settings.set('election_id',electionId);settings.set('status','pending');
    db.prepare("INSERT INTO positions(id,name) VALUES (1,'President')").run();db.prepare("INSERT INTO candidates(id,position_id,full_name) VALUES (11,1,'Test Candidate A'),(12,1,'Test Candidate B')").run();
    const published=await chain.createElection(electionId,'Isolated sponsored voting test',[{name:'President',candidates:['Test Candidate A','Test Candidate B']}]);
    settings.set('election_address',published);settings.set('status','published');require('../src/models').saveChainMap();
    await relay.configure(electionId);await chain.setStatus(electionId,1);settings.set('status','open');require('../src/election').invalidate();
    await new Promise(resolve=>{server=app.listen(0,'127.0.0.1',resolve);});
    const origin=`http://127.0.0.1:${server.address().port}`;
    async function request(route,{method='GET',body,token}={}){
      const response=await fetch(origin+'/api'+route,{method,headers:{'Content-Type':'application/json','X-ANHS-Request':'1',...(token?{Authorization:`Bearer ${token}`}:{})},...(body===undefined?{}:{body:JSON.stringify(body)})});
      const data=await response.json();assert.equal(response.status,200,JSON.stringify({route,status:response.status,data}));return data;
    }
    stop=require('../src/sponsored-voting').startReconciliation();
    for(const [index,choice]of [[1,11],[2,null]]){
      const lrn=String(index).padStart(12,'0'),email=`student${index}@example.invalid`;
      const result=db.prepare("INSERT INTO students(lrn,first_name,last_name,grade,section,school_email) VALUES (?,'Test','Student','Grade 7','A',?)").run(lrn,email);
      const student=db.prepare('SELECT * FROM students WHERE id=?').get(result.lastInsertRowid),code=require('../src/registration-security').issue(student,'admin');
      const challenge=await request('/vote/verification/start',{method:'POST',body:{studentId:lrn}});
      const linkToken=mailbox.at(-1).text.match(/#([a-f0-9]{64})/)[1];
      await request('/vote/verification/confirm',{method:'POST',body:{token:linkToken,answer:'yes'}});
      const login=await request('/vote/login',{method:'POST',body:{token:code,verificationId:challenge.verificationId}});
      const before=await rpc.getBalance(payer.publicKey,'confirmed');
      let outcome=await request('/vote/submit',{method:'POST',token:login.token,body:{selections:{1:choice}}});
      for(let i=0;!outcome.receipt&&i<60;i++){await new Promise(resolve=>setTimeout(resolve,500));outcome=await request('/vote/submission',{token:login.token});}
      assert.ok(outcome.receipt,'Real on-chain confirmation must complete');assert.equal(outcome.receipt.kind,'sponsored-sol');
      const tx=await rpc.getTransaction(outcome.receipt.signatures[0],{commitment:'confirmed',maxSupportedTransactionVersion:0});
      assert.equal(tx.transaction.message.accountKeys[0].toBase58(),payer.publicKey.toBase58());assert.equal(tx.transaction.message.header.numRequiredSignatures,1);assert.equal(tx.transaction.message.instructions.length,1);
      const intent=db.prepare('SELECT * FROM sponsored_vote_intents WHERE signature=?').get(outcome.receipt.signatures[0]);
      assert.equal(intent.state,'confirmed');assert.equal(before-await rpc.getBalance(payer.publicKey,'confirmed'),intent.fee_lamports+intent.rent_lamports);
      assert.equal(db.prepare('SELECT has_voted FROM students WHERE id=?').get(student.id).has_voted,1);
      const repeated=await request('/vote/submit',{method:'POST',token:login.token,body:{selections:{1:choice}}});assert.equal(repeated.receipt.receiptCode,outcome.receipt.receiptCode);
      assert.equal((await request('/public/receipt/'+outcome.receipt.receiptCode)).valid,true);
      console.log(JSON.stringify({check:choice===null?'All-abstain sponsored vote':'Sponsored candidate vote',ok:true,actualFeeLamports:intent.fee_lamports,actualReceiptRentLamports:intent.rent_lamports,studentWalletRequired:false}));
    }
    const results=await chain.results(electionId);assert.equal(results.positions[0].candidates[0].votes,1);assert.equal(results.positions[0].candidates[1].votes,0);
    assert.equal(db.prepare('SELECT count(*) AS n FROM receipts').get().n,2);assert.equal(db.prepare('SELECT count(*) AS n FROM wallet_vote_intents').get().n,0);
    console.log('PASS: real loopback SOL debits, actual relayer signatures, ballot tally, all-abstain receipt, email/token access and idempotent voting.');
  }finally{
    stop?.();if(server)await new Promise(resolve=>server.close(resolve));db?.close();
    if(path.dirname(directory)!==os.tmpdir()||!path.basename(directory).startsWith('anhs-sponsored-e2e-'))throw Error('Unsafe cleanup path');
    fs.rmSync(directory,{recursive:true,force:true});
  }
}
main().catch(error=>{console.error(error.message);process.exitCode=1;});
