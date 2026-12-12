// Metadata-only unit fixtures. Real payment proof is exercised by test:flow.
const { test }=require('node:test');
const assert=require('node:assert/strict');
const http=require('node:http');
const network=require('../src/solana-network');
const pricing=require('../src/wallet-config');
test('SOL amounts use exact lamports and reject exponent, rounding, zero and oversized inputs',()=>{
  assert.equal(pricing.lamports('0.000001'),1000);
  assert.equal(pricing.lamports('0.000000001'),1);
  for(const value of ['0','-1','1e-6','0.0000000001','NaN','9007199254740992',undefined]) assert.throws(()=>pricing.lamports(value));
});
test('startup checks real HTTP RPC responses and rejects incorrect genesis before accepting the cluster',async t=>{
  const previous={...process.env}; let genesis=network.GENESIS.devnet;
  const server=http.createServer(async(req,res)=>{
    let raw='';for await(const part of req)raw+=part;
    const body=JSON.parse(raw), values={getVersion:{'solana-core':'unit-fixture'},getSlot:7,getGenesisHash:genesis};
    res.setHeader('Content-Type','application/json');res.end(JSON.stringify({jsonrpc:'2.0',id:body.id,result:values[body.method]}));
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  t.after(async()=>{await new Promise(resolve=>server.close(resolve));for(const key of Object.keys(process.env))if(!(key in previous))delete process.env[key];Object.assign(process.env,previous);});
  process.env.SOLANA_RPC_URL=`http://127.0.0.1:${server.address().port}`;delete process.env.RPC_URL;
  process.env.SOLANA_CLUSTER='devnet';delete process.env.SOLANA_EXPECTED_GENESIS_HASH;
  const health=await network.check();assert.equal(health.cluster,'devnet');assert.equal(health.genesisHash,network.GENESIS.devnet);
  genesis=network.GENESIS['mainnet-beta'];await assert.rejects(network.check(),/genesis hash/);
  process.env.RPC_URL='http://127.0.0.1:1';assert.throws(()=>network.config(),/must match/);
});
test('public Solscan links use the selected cluster and never pretend localnet is indexed',()=>{
  assert.equal(network.explorer('proof','localnet'),null);
  assert.equal(network.explorer('proof','devnet'),'https://solscan.io/tx/proof?cluster=devnet');
  assert.equal(network.explorer('proof','mainnet-beta'),'https://solscan.io/tx/proof');
});
