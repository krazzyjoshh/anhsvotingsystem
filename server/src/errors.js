const MESSAGES = {
  400: "Invalid request.", 401: "Please log in.", 402: "The wallet has insufficient SOL.",
  403: "This operation is not allowed.", 409: "The request conflicts with the current state.",
  429: "Too many requests. Please try again later.",
  502: "Unable to get a response from the blockchain.",
  503: "The system is temporarily unavailable. Please try again later or contact COMELEC.",
};
function safeMessage(error) {
  if (error?.code === "RPC_RATE_LIMITED") return "Blockchain requests are temporarily rate-limited. Please try again shortly.";
  if (error?.code === "CHAIN_DATA_MISMATCH") return "The election's Solana accounts are missing or inconsistent. Contact COMELEC to check the saved election address and deployed program.";
  if (error?.code === "PUBLICATION_MISMATCH") return "The saved election setup does not match Solana. Publishing remains locked; contact COMELEC to check the wallet, ballot, and token roster.";
  if (error?.code === "PUBLICATION_NOT_PENDING") return "This election is already open or closed on Solana. Publishing cannot be resumed.";
  return MESSAGES[error?.status] || "A server error occurred.";
}
function logError(event, error) {
  // Never log raw RPC errors, request bodies, credentials or transaction data.
  console.error(JSON.stringify({ event, status: Number(error?.status) || 500 }));
}
function diagnosticCode(error) {
  if (error?.code === "ERR_SQLITE_ERROR" && [5, 6].includes(error.errcode)) return "SQLITE_BUSY";
  const allowed = new Set(["SQLITE_BUSY", "ERR_SQLITE_ERROR", "ERR_INVALID_ARG_TYPE", "MODULE_NOT_FOUND", "ERR_MODULE_NOT_FOUND",
    "ECONNRESET", "ECONNREFUSED", "ENOTFOUND", "EAI_AGAIN", "ETIMEDOUT", "UND_ERR_CONNECT_TIMEOUT", "UND_ERR_SOCKET",
    "RPC_RATE_LIMITED", "CHAIN_DATA_MISMATCH", "PUBLICATION_MISMATCH", "PUBLICATION_NOT_PENDING"]);
  for (const value of [error, error?.cause]) if (allowed.has(value?.code)) return value.code;
  if (["TimeoutError", "AbortError"].includes(error?.name)) return "RPC_TIMEOUT";
  return error?.status === 502 ? "RPC_REQUEST_FAILED" : "PUBLISH_INTERNAL_ERROR";
}
module.exports = { safeMessage, logError, diagnosticCode };
