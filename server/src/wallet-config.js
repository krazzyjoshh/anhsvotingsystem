const { web3 } = require('@anchor-lang/core');
const network = require('./solana-network');
function fail(message) { return Object.assign(new Error(message), { status: 503, code: 'WALLET_CONFIGURATION' }); }
function lamports(value) {
  if (typeof value !== 'string' || !/^(0|[1-9]\d*)(\.\d{1,9})?$/.test(value))
    throw fail('VOTE_PRICE_SOL must be a positive decimal with at most nine decimal places.');
  const [whole, fraction = ''] = value.split('.');
  const result = BigInt(whole) * 1000000000n + BigInt(fraction.padEnd(9, '0'));
  if (result <= 0n || result > BigInt(Number.MAX_SAFE_INTEGER)) throw fail('VOTE_PRICE_SOL must be positive and representable in integer lamports.');
  return Number(result);
}
function config() {
  const c = network.config();
  let treasury;
  try { treasury = new web3.PublicKey(process.env.TREASURY_WALLET); }
  catch { throw fail('Set TREASURY_WALLET to the approved public receiving wallet address.'); }
  if (!web3.PublicKey.isOnCurve(treasury.toBytes())) throw fail('TREASURY_WALLET must be a wallet public key, not a program address.');
  return { ...c, treasury, amount: lamports(process.env.VOTE_PRICE_SOL), priceSol: process.env.VOTE_PRICE_SOL };
}
module.exports = { config, lamports };
