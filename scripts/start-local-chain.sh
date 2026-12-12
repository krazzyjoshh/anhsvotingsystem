#!/usr/bin/env bash
set -euo pipefail

: "${SOLANA_PROGRAM_ID:?Set SOLANA_PROGRAM_ID to the compiled program address.}"
: "${SOLANA_PROGRAM_FILE:?Set SOLANA_PROGRAM_FILE to the compiled .so file.}"
: "${SOLANA_LEDGER_PATH:?Set SOLANA_LEDGER_PATH to a persistent Linux directory.}"
chain_rpc_port="${SOLANA_RPC_PORT:-8899}"
chain_bind_address="${SOLANA_BIND_ADDRESS:-127.0.0.1}"
if [[ ! "$chain_rpc_port" =~ ^[0-9]+$ ]] || (( chain_rpc_port < 1 || chain_rpc_port > 65535 )); then
  echo 'SOLANA_RPC_PORT must be between 1 and 65535.' >&2
  exit 1
fi
if [[ "$chain_bind_address" != '127.0.0.1' && "$chain_bind_address" != '::1' ]]; then
  echo 'The local validator must bind to a loopback address.' >&2
  exit 1
fi
if ! test -r "$SOLANA_PROGRAM_FILE"; then
  echo 'Build the voting program before starting the local validator.' >&2
  exit 1
fi
if ! command -v solana-test-validator >/dev/null 2>&1; then
  echo 'Install the Solana CLI and add it to PATH before starting the validator.' >&2
  exit 1
fi
mkdir -p "$SOLANA_LEDGER_PATH"
exec solana-test-validator --ledger "$SOLANA_LEDGER_PATH" \
  --bpf-program "$SOLANA_PROGRAM_ID" "$SOLANA_PROGRAM_FILE" \
  --rpc-port "$chain_rpc_port" --bind-address "$chain_bind_address" --quiet
