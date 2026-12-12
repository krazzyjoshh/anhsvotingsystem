// Read-only outbound RPC check; safe to run over SSH on alwaysdata.
const fs = require('node:fs');
const path = require('node:path');
const loaded = require('dotenv').config({ path: process.env.ANHS_ENV_FILE || path.join(__dirname,'../.env'), quiet:true });
if (process.env.ANHS_ENV_FILE && loaded.error) throw Error('ANHS_ENV_FILE could not be read.');
(async () => {
  const network = require('../src/solana-network'), wallet = require('../src/wallet-config').config();
  await network.check({ log:true });
  const { web3 } = require('@anchor-lang/core'), rpc = network.connection();
  const program = new web3.PublicKey(process.env.SOLANA_PROGRAM_ID);
  const [account, balance] = await Promise.all([rpc.getAccountInfo(program),rpc.getBalance(wallet.treasury)]);
  console.log(JSON.stringify({ check:'treasury', address:wallet.treasury.toBase58(),balanceLamports:balance,voteAmountLamports:wallet.amount }));
  console.log(JSON.stringify({ check:'voting_program', address:program.toBase58(),exists:!!account,executable:!!account?.executable }));
  if (!account?.executable) { console.error('Deploy the matching voting program to this network before publishing an election.'); process.exitCode=1; }
  console.log('No transaction was signed or sent. RPC credentials were not printed.');
})().catch(error => {
  console.error(error.status ? error.message : 'Solana outbound/genesis/configuration check failed. Verify the private RPC URL, cluster and environment.');
  process.exitCode=1;
});
