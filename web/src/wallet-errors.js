export function walletError(error) {
  if (error?.code === 4001 || !String(error?.code || '').startsWith('WALLET_') &&
      (/user rejected|user declined|request rejected|request declined/i.test(error?.message || '') ||
       error?.name === 'WalletSignTransactionError' && /reject|decline/i.test(error?.message || '')))
    return 'You rejected the wallet signature. Nothing was broadcast by this app. Retry the same prepared ballot, or wait for it to expire.';
  if (/failed to fetch|fetch failed|networkerror|network request failed/i.test(error?.message || ''))
    return 'Connection lost. Check the existing transaction before retrying. Do not create another payment.';
  return error?.message || 'The wallet operation could not complete. Check the existing transaction before trying again.';
}
