// Independent, read-only proof inspection. No wallet secret or deployment tools needed.
const path = require('node:path');
const loaded = require('dotenv').config({ path:process.env.ANHS_ENV_FILE || path.join(__dirname,'../.env'),quiet:true });
if (process.env.ANHS_ENV_FILE && loaded.error) throw Error('ANHS_ENV_FILE could not be read.');
(async () => {
  const args=process.argv.slice(2), signature=args[args.indexOf('--signature')+1], sender=args[args.indexOf('--sender')+1];
  if (!args.includes('--signature') || !args.includes('--sender') || !/^[1-9A-HJ-NP-Za-km-z]{80,90}$/.test(signature || ''))
    throw Error('Usage: node server/scripts/verify-wallet-vote.js --signature SIGNATURE --sender PUBLIC_WALLET');
  const {web3,BorshInstructionCoder}=require('@anchor-lang/core');
  const wallet = require('../src/wallet-config').config(), network=require('../src/solana-network');
  const health=await network.check({log:true}), rpc=network.connection();
  const [state]=(await rpc.getSignatureStatuses([signature],{searchTransactionHistory:true})).value;
  if (!state || state.err || !(state.confirmationStatus==='finalized' || wallet.commitment==='confirmed' && state.confirmationStatus==='confirmed'))
    throw Error('Transaction is absent, failed, or not confirmed at the required commitment.');
  const tx=await rpc.getTransaction(signature,{commitment:wallet.commitment,maxSupportedTransactionVersion:0});
  if (!tx?.meta || tx.meta.err) throw Error('Transaction execution is not successful.');
  const transaction=web3.Transaction.populate(tx.transaction.message,tx.transaction.signatures);
  if (!transaction.verifySignatures() || transaction.instructions.length!==2 || transaction.feePayer.toBase58()!==sender)
    throw Error('Unexpected signer, transaction format or instruction count.');
  const transfer=web3.SystemInstruction.decodeTransfer(transaction.instructions[0]);
  if (transfer.fromPubkey.toBase58()!==sender || transfer.toPubkey.toBase58()!==wallet.treasury.toBase58() || BigInt(transfer.lamports)!==BigInt(wallet.amount))
    throw Error('Treasury transfer sender, receiver or amount does not match configuration.');
  const ballot=transaction.instructions[1], program=new web3.PublicKey(process.env.SOLANA_PROGRAM_ID);
  if (!ballot.programId.equals(program)) throw Error('Unexpected ballot program.');
  const decoded=new BorshInstructionCoder(require('../../chain/target/idl/voting_system.json')).decode(ballot.data);
  if (!decoded || decoded.name.replaceAll('_','').toLowerCase()!=='castballot') throw Error('No valid cast_ballot instruction.');
  const keys=tx.transaction.message.accountKeys, index=keys.findIndex(key=>key.equals(wallet.treasury));
  if (index<0 || tx.meta.postBalances[index]-tx.meta.preBalances[index]!==wallet.amount || tx.meta.preBalances[0]-tx.meta.postBalances[0]!==wallet.amount+tx.meta.fee)
    throw Error('Actual balance changes do not match the transfer plus network fee.');
  console.log(JSON.stringify({verified:true,cluster:health.cluster,genesisHash:health.genesisHash,signature,
    from:sender,to:wallet.treasury.toBase58(),amountLamports:wallet.amount,feeLamports:tx.meta.fee,
    beforeLamports:tx.meta.preBalances[0],afterLamports:tx.meta.postBalances[0],slot:tx.slot,
    solscan:network.explorer(signature)},null,2));
})().catch(error=>{ console.error(error.message && /Usage:|Unexpected |Transaction |Treasury |No valid |Actual balance|SOLANA_|VOTE_PRICE|TREASURY_/.test(error.message)
  ? error.message : 'Verification could not complete. Check the RPC connection and configuration; no proof was accepted.');process.exitCode=1;});
