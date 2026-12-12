const { web3 } = require('@anchor-lang/core');
const { createRpcFetch } = require('./rpc-fetch');
// Protocol identities, verified with getGenesisHash against the public clusters.
const GENESIS = Object.freeze({
  devnet: 'EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG',
  testnet: '4uhcVJyU9pJkvQyS88uRDiswHXSCkY3zQawwpjk2NsNY',
  'mainnet-beta': '5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d',
});
let lastHealth;
function config() {
  const endpoint = process.env.SOLANA_RPC_URL || process.env.RPC_URL;
  if (!endpoint) throw new Error('Set SOLANA_RPC_URL to an actual Solana JSON-RPC endpoint.');
  if (process.env.SOLANA_RPC_URL && process.env.RPC_URL && process.env.SOLANA_RPC_URL !== process.env.RPC_URL)
    throw new Error('SOLANA_RPC_URL and the legacy RPC_URL must match. Remove the legacy value when changing networks.');
  const cluster = process.env.SOLANA_CLUSTER;
  if (!['devnet', 'testnet', 'mainnet-beta', 'localnet'].includes(cluster)) throw new Error('Set SOLANA_CLUSTER explicitly to devnet, testnet, mainnet-beta or localnet.');
  const url = new URL(endpoint);
  const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password || url.protocol === 'http:' && !loopback)
    throw new Error('SOLANA_RPC_URL must use HTTPS, except for a loopback local validator.');
  if (cluster === 'localnet' && !loopback) throw new Error('localnet must use a loopback RPC endpoint.');
  const expected = process.env.SOLANA_EXPECTED_GENESIS_HASH || GENESIS[cluster];
  if (!expected) throw new Error('Set SOLANA_EXPECTED_GENESIS_HASH explicitly for the local ledger.');
  if (GENESIS[cluster] && expected !== GENESIS[cluster]) throw new Error('SOLANA_EXPECTED_GENESIS_HASH does not match the selected public cluster.');
  const commitment = process.env.SOLANA_COMMITMENT || 'confirmed';
  if (!['confirmed', 'finalized'].includes(commitment)) throw new Error('SOLANA_COMMITMENT must be confirmed or finalized.');
  return { endpoint, cluster, expected, commitment };
}
function connection() {
  const c = config();
  return new web3.Connection(c.endpoint, { commitment: c.commitment, disableRetryOnRateLimit: true,
    fetch: createRpcFetch() });
}
async function check({ log = false } = {}) {
  const c = config(), rpc = connection();
  let version, genesisHash, slot;
  try { [version, genesisHash, slot] = await Promise.all([rpc.getVersion(), rpc.getGenesisHash(), rpc.getSlot(c.commitment)]); }
  catch { throw new Error('Solana startup check failed: RPC is unreachable, rate-limited or returned an invalid response. No HTTP listener was started.'); }
  if (genesisHash !== c.expected) throw new Error('Solana startup check failed: RPC genesis hash does not match SOLANA_CLUSTER / SOLANA_EXPECTED_GENESIS_HASH.');
  lastHealth = { cluster: c.cluster, genesisHash, slot, version: version['solana-core'], checkedAt: new Date().toISOString() };
  // Provider URLs can contain private API keys. Never print the endpoint.
  if (log) console.log(JSON.stringify({ event: 'solana_connected', ...lastHealth }));
  return lastHealth;
}
function explorer(signature, cluster = config().cluster) {
  if (cluster === 'localnet') return null; // Public Solscan does not index this ledger.
  return `https://solscan.io/tx/${encodeURIComponent(signature)}${cluster === 'mainnet-beta' ? '' : `?cluster=${encodeURIComponent(cluster)}`}`;
}
module.exports = { config, connection, check, explorer, GENESIS, health: () => lastHealth };
