import { test } from 'node:test';
import assert from 'node:assert/strict';
import { walletError } from '../src/wallet-errors.js';
test('a rejected wallet request is distinguished from a broadcast failure',()=>{
  assert.match(walletError({code:4001,message:'Request rejected'}),/Nothing was broadcast/);
});
test('a network failure never tells the voter to create a new payment',()=>{
  assert.match(walletError(new TypeError('Failed to fetch')),/Check the existing transaction/);
});
test('RPC and insufficient-funds errors preserve the actionable backend explanation',()=>{
  for(const message of ['Insufficient SOL for treasury and fee.','The blockhash expired. Check this intent.','RPC is rate-limited. Retry confirmation.'])
    assert.equal(walletError({message}),message);
});
test('an on-chain program rejection is not mislabeled as a user cancel',()=>{
  const error={code:'WALLET_REJECTED',message:'Solana rejected this transaction.'};
  assert.equal(walletError(error),error.message);
});
