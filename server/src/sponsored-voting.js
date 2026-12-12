const crypto = require('node:crypto');
const { web3, utils } = require('@anchor-lang/core');
const db = require('./db');
const election = require('./election');
const network = require('./solana-network');
const chain = require('./chain');
const relay = require('./receipt-chain');
const security = require('./registration-security');
const { voterReceipt } = require('./receipts');
const fail = (status,message,code='VOTE_PENDING') => Object.assign(new Error(message),{status,code});
const receipt = req => db.prepare('SELECT * FROM receipts WHERE election_id=? AND token_hash=?').get(req.voterElectionId,req.voterNullifier);
const live = req => db.prepare("SELECT * FROM sponsored_vote_intents WHERE election_id=? AND nullifier=? AND state IN ('prepared','submitted','confirmed')").get(req.voterElectionId,req.voterNullifier);
const exclusive = (req,fn) => require('./wallet-voting').exclusive(req,fn);
function safe(error) {
  if (/^VOTE_/.test(error.code || '')) return error;
  if (error.code==='WALLET_BUSY') return fail(423,'Your vote is being processed. Check again shortly.','VOTE_BUSY');
  if (error.status===429 || /429|too many requests/i.test(error.message || '')) return fail(429,'Vote confirmation is busy. Please check again shortly.','VOTE_RPC');
  if (/insufficient (funds|lamports)|no record of a prior credit/i.test(error.message || ''))
    return fail(503,'The school voting service needs funding. Contact COMELEC.','VOTE_FUNDS');
  return fail(503,'Unable to confirm your vote yet. Keep your selections and check again.');
}
function identity(req) {
  if (!security.modern()) throw fail(409,'This election does not support school-funded voting. Contact COMELEC.','VOTE_PROTOCOL');
  if (election.electionId()!==req.voterElectionId || !/^[a-f0-9]{64}$/.test(req.voterNullifier || ''))
    throw fail(401,'Your voting session has expired. Log in again.','VOTE_SESSION');
  const row=db.prepare(`SELECT t.*,s.active AS student_active,s.registration_blocked AS student_blocked,s.has_voted AS student_voted
    FROM voting_tokens t JOIN students s ON s.id=t.student_id WHERE t.id=?`).get(req.tokenId);
  if (!row || row.state==='REVOKED') throw fail(401,'This voting token is no longer active.','VOTE_SESSION');
  return row;
}
async function rpcFor(intent) {
  const config=network.config(), rpc=network.connection();
  const genesis=await rpc.getGenesisHash();
  if (genesis!==config.expected || intent && (genesis!==intent.genesis_hash || config.cluster!==intent.cluster || chain.programId.toBase58()!==intent.program_id))
    throw fail(503,'The voting service network does not match this election. Contact COMELEC.','VOTE_NETWORK');
  return {rpc,config,genesis};
}
function validateProof(intent,transaction) {
  try {
    const expected=web3.Transaction.from(Buffer.from(intent.transaction_base64,'base64'));
    const message=transaction?.transaction?.message, meta=transaction?.meta;
    const proofError=()=>fail(503,'The blockchain proof does not match the submitted ballot. Contact COMELEC.','VOTE_PROOF');
    if (!meta || meta.err!==null || !message || !Number.isSafeInteger(transaction.slot) ||
        !Buffer.from(message.serialize()).equals(Buffer.from(intent.message_base64,'base64')) ||
        !expected.serializeMessage().equals(Buffer.from(intent.message_base64,'base64')) || !expected.verifySignatures() ||
        expected.instructions.length!==1 || expected.instructions[0].programId.toBase58()!==intent.program_id ||
        utils.bytes.bs58.encode(expected.signature)!==intent.signature || transaction.transaction.signatures.length!==1 ||
        transaction.transaction.signatures[0]!==intent.signature || message.header.numRequiredSignatures!==1 ||
        message.accountKeys[0].toBase58()!==intent.payer || expected.feePayer.toBase58()!==intent.payer) throw proofError();
    const receiptAddress=relay.receiptPda(intent.election_id,intent.nullifier).toBase58();
    const index=message.accountKeys.findIndex(key=>key.toBase58()===receiptAddress);
    const before=meta.preBalances?.[0],after=meta.postBalances?.[0],fee=meta.fee;
    const rent=index<0 ? null : meta.postBalances?.[index]-meta.preBalances?.[index];
    if (![before,after,fee,rent].every(n=>Number.isSafeInteger(n) && n>=0) || rent<=0 ||
        meta.preBalances[index]!==0 || before-after!==fee+rent ||
        meta.preBalances.length!==message.accountKeys.length || meta.postBalances.length!==message.accountKeys.length ||
        meta.preBalances.some((n,i)=>i!==0 && i!==index && n!==meta.postBalances[i])) throw proofError();
    return {before,after,fee,rent,slot:transaction.slot};
  } catch(error) { if(error.code==='VOTE_PROOF')throw error;throw fail(503,'The blockchain proof is incomplete. Check again shortly.','VOTE_PROOF'); }
}
function release(req,intent,state) {
  db.transaction(()=>{
    db.prepare("UPDATE sponsored_vote_intents SET state=? WHERE id=? AND state IN ('prepared','submitted')").run(state,intent.id);
    db.prepare("UPDATE voting_tokens SET state='ACTIVE',lock_owner=NULL,lock_until=0 WHERE id=? AND used=0 AND lock_owner=?").run(req.tokenId,intent.id);
  })();
  return {state,retryable:true};
}
function complete(req,intent,proof) {
  const result=db.transaction(()=>{
    if(election.electionId()!==intent.election_id)throw fail(409,'The election changed. Contact COMELEC.','VOTE_ELECTION');
    const previous=receipt(req);if(previous)return previous;
    const token=db.prepare("UPDATE voting_tokens SET used=1,state='USED',lock_owner=NULL,lock_until=0 WHERE id=? AND used=0 AND state='VOTING' AND lock_owner=?").run(req.tokenId,intent.id);
    if(!token.changes)throw fail(409,'This vote is being reconciled. Check again shortly.','VOTE_BUSY');
    const student=db.prepare("UPDATE students SET has_voted=1,registration_status='VOTED' WHERE id=(SELECT student_id FROM voting_tokens WHERE id=?) AND has_voted=0").run(req.tokenId);
    if(!student.changes)throw fail(409,'This student has already voted.','VOTE_USED');
    db.prepare("UPDATE sponsored_vote_intents SET state='confirmed',fee_lamports=?,rent_lamports=?,balance_before=?,balance_after=?,slot=? WHERE id=?")
      .run(proof.fee,proof.rent,proof.before,proof.after,proof.slot,intent.id);
    const added=db.prepare("INSERT INTO receipts(receipt_code,token_hash,solana_signature,election_id,kind) VALUES (?,?,?,?,'sponsored-sol')")
      .run(crypto.randomBytes(9).toString('hex').toUpperCase(),intent.nullifier,intent.signature,intent.election_id);
    db.prepare('INSERT INTO receipt_transactions(receipt_id,signature,batch_index) VALUES (?,?,0)').run(added.lastInsertRowid,intent.signature);
    return receipt(req);
  })();
  election.invalidate();return {state:'confirmed',receipt:voterReceipt(result)};
}
async function reconcile(req,intent,broadcast=false) {
  identity(req);
  const previous=receipt(req);if(previous)return {state:'confirmed',receipt:voterReceipt(previous)};
  if(['expired','failed'].includes(intent.state))return {state:intent.state,retryable:true};
  if(intent.state==='confirmed')throw fail(503,'Your receipt needs reconciliation. Contact COMELEC.');
  const {rpc}=await rpcFor(intent);
  let [status]=(await rpc.getSignatureStatuses([intent.signature],{searchTransactionHistory:true})).value;
  if(status?.err && ['confirmed','finalized'].includes(status.confirmationStatus))return release(req,intent,'failed');
  if(relay.sufficient(status)) {
    const transaction=await rpc.getTransaction(intent.signature,{commitment:relay.commitment(),maxSupportedTransactionVersion:0});
    if(!transaction)return {state:'pending'};
    const proof=validateProof(intent,transaction);
    if(!await relay.hasReceipt(intent.election_id,intent.nullifier))return {state:'pending'};
    return complete(req,intent,proof);
  }
  const height=await rpc.getBlockHeight('finalized');
  if(!status && height>intent.last_valid_block_height) {
    if(await relay.hasReceipt(intent.election_id,intent.nullifier))throw fail(503,'Your blockchain receipt is still being reconciled. Check again shortly.');
    return release(req,intent,'expired');
  }
  if(broadcast && !status && height<=intent.last_valid_block_height) {
    // Signed bytes and signature were saved atomically before the first send.
    // Recovery only re-broadcasts these exact bytes, never a replacement payment.
    db.prepare("UPDATE sponsored_vote_intents SET state='submitted' WHERE id=? AND state='prepared'").run(intent.id);
    const sent=await rpc.sendRawTransaction(Buffer.from(intent.transaction_base64,'base64'),{maxRetries:0,preflightCommitment:relay.commitment()});
    if(sent!==intent.signature)throw fail(503,'The voting service returned a different transaction signature. Contact COMELEC.','VOTE_PROOF');
  }
  return {state:'pending'};
}
async function previousSubmission(req) {
  const old=db.prepare("SELECT id FROM wallet_vote_intents WHERE election_id=? AND nullifier=? AND state IN ('prepared','submitted')").get(req.voterElectionId,req.voterNullifier);
  if(old){const result=await require('./wallet-voting').status(req,old.id);if(result.receipt)return {state:'confirmed',receipt:result.receipt};if(!['failed','expired'].includes(result.state))return {state:'pending'};}
  if(db.prepare("SELECT 1 FROM private_vote_submissions WHERE election_id=? AND nullifier=? AND state='prepared'").get(req.voterElectionId,req.voterNullifier))
    throw fail(409,'Your previous submission needs reconciliation. Contact COMELEC.','VOTE_PREVIOUS');
  return null;
}
async function submit(req,positions,chainStatus) {
  return exclusive(req,async()=>{
    const row=identity(req),selections=req.body?.selections;
    if(!selections || typeof selections!=='object' || Array.isArray(selections) || !positions.length || positions.length>20 || Object.keys(selections).length!==positions.length)
      throw fail(400,'Complete every position on the ballot.','VOTE_BALLOT');
    const choices=positions.map(p=>{
      if(!Object.hasOwn(selections,String(p.id)))throw fail(400,'Complete every position on the ballot.','VOTE_BALLOT');
      if(selections[p.id]===null)return 255;
      const index=p.candidates.findIndex(c=>c.id===selections[p.id]);
      if(index<0)throw fail(400,'Select a valid candidate.','VOTE_BALLOT');return index;
    });
    const previous=receipt(req);if(previous)return {state:'confirmed',receipt:voterReceipt(previous)};
    const intent=live(req),digest=relay.digest(choices);
    if(intent){if(intent.ballot_digest!==digest)throw fail(409,'Keep your original selections while your vote is pending.','VOTE_LOCKED');return reconcile(req,intent,true);}
    const older=await previousSubmission(req);if(older)return older;
    if(row.used || row.student_voted)throw fail(409,'This student has already voted.','VOTE_USED');
    if(!row.student_active || row.student_blocked)throw fail(403,'This student is not eligible to vote. Contact COMELEC.','VOTE_INACTIVE');
    if(chainStatus!==1 || !election.published())throw fail(403,'Voting has not opened or has already closed.','VOTE_CLOSED');
    const {rpc,config,genesis}=await rpcFor();
    try{await relay.assertReady(req.voterElectionId);}catch{throw fail(503,'Voting is temporarily unavailable. Please contact COMELEC.','VOTE_SETUP');}
    const {feeKeypair}=chain.receiptContext(),lifetime=await rpc.getLatestBlockhash(relay.commitment());
    const transaction=new web3.Transaction({feePayer:feeKeypair.publicKey,...lifetime})
      .add(await relay.ballotInstruction(req.voterElectionId,req.voterNullifier,choices));
    const message=transaction.compileMessage();
    const [quote,balance,rent]=await Promise.all([rpc.getFeeForMessage(message,relay.commitment()),rpc.getBalance(feeKeypair.publicKey,relay.commitment()),rpc.getMinimumBalanceForRentExemption(9)]);
    if(!Number.isSafeInteger(quote.value) || quote.value<0 || !Number.isSafeInteger(rent) || rent<0 || !Number.isSafeInteger(balance) || balance<0)throw fail(503,'The voting service could not check the transaction fee. Please retry.','VOTE_FEE');
    if(balance<quote.value+rent)throw fail(503,'The school voting service needs funding. Contact COMELEC.','VOTE_FUNDS');
    transaction.sign(feeKeypair);
    const id=crypto.randomUUID(),signature=utils.bytes.bs58.encode(transaction.signature);
    db.transaction(()=>{
      if(election.electionId()!==req.voterElectionId)throw fail(409,'The election changed. Contact COMELEC.','VOTE_ELECTION');
      const claimed=db.prepare(`UPDATE voting_tokens SET state='VOTING',lock_owner=?,lock_until=0,retry_count=retry_count+1
        WHERE id=? AND state='ACTIVE' AND used=0 AND retry_count<5
        AND EXISTS(SELECT 1 FROM students WHERE id=voting_tokens.student_id AND active=1 AND registration_blocked=0 AND has_voted=0)`).run(id,row.id);
      if(!claimed.changes)throw fail(409,'This token is unavailable or its retry limit was reached. Contact COMELEC.','VOTE_BUSY');
      db.prepare(`INSERT INTO sponsored_vote_intents(id,election_id,nullifier,payer,program_id,genesis_hash,cluster,ballot_digest,transaction_base64,message_base64,signature,last_valid_block_height,state)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?,'prepared')`).run(id,req.voterElectionId,req.voterNullifier,feeKeypair.publicKey.toBase58(),chain.programId.toBase58(),genesis,config.cluster,digest,
          transaction.serialize().toString('base64'),message.serialize().toString('base64'),signature,lifetime.lastValidBlockHeight);
    })();
    return reconcile(req,live(req),true);
  });
}
async function status(req){return exclusive(req,async()=>{
  identity(req);const previous=receipt(req);if(previous)return {state:'confirmed',receipt:voterReceipt(previous)};
  const intent=live(req);if(intent)return reconcile(req,intent,true);
  const older=await previousSubmission(req);if(older)return older;
  const last=db.prepare('SELECT state FROM sponsored_vote_intents WHERE election_id=? AND nullifier=? ORDER BY rowid DESC LIMIT 1').get(req.voterElectionId,req.voterNullifier);
  return last?{state:last.state,retryable:true}:{state:'idle'};
});}
function startReconciliation(){
  let busy=false,stopped=false;
  async function run(){if(busy || stopped)return;busy=true;try{
    const pending=db.prepare(`SELECT i.*,t.id AS token_id FROM sponsored_vote_intents i JOIN voting_tokens t ON t.lock_owner=i.id AND t.used=0
      WHERE i.state IN ('prepared','submitted') AND i.election_id=? ORDER BY i.created_at LIMIT 5`).all(election.electionId());
    for(const intent of pending){const req={tokenId:intent.token_id,voterElectionId:intent.election_id,voterNullifier:intent.nullifier};try{await exclusive(req,()=>reconcile(req,intent,true));}catch{/* Durable intents remain pending; never log ballot data or provider payloads. */}}
  }finally{busy=false;}}
  const timer=setInterval(()=>run().catch(()=>{}),5000);timer.unref();run().catch(()=>{});
  return()=>{stopped=true;clearInterval(timer);};
}
module.exports={submit,status,safe,validateProof,startReconciliation};
