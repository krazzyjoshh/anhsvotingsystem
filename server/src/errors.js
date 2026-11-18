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
module.exports = { safeMessage, logError };
