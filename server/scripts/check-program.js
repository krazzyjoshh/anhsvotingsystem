// Public program metadata only. Never signs, deploys or sends a transaction.
const path = require('node:path');
require('dotenv').config({ path: process.env.ANHS_ENV_FILE || path.join(__dirname, '../.env'), quiet: true });
async function main() {
  const chain = require('../src/chain');
  const context = chain.receiptContext();
  const program = (await context.connection.getParsedAccountInfo(chain.programId, 'confirmed')).value;
  if (!program?.executable) throw new Error('The configured program is missing or not executable.');
  const parsed = program.data?.parsed;
  const programDataAddress = parsed?.type === 'program' ? parsed.info?.programData : null;
  if (!programDataAddress) {
    console.log(JSON.stringify({ program: chain.programId.toBase58(), executable: true, upgradeAuthorityKnown: false,
      note: 'The RPC did not return parsed program metadata. Use the original deployment environment to inspect the program.' }));
    return;
  }
  const { PublicKey } = require('@anchor-lang/core').web3;
  const programData = (await context.connection.getParsedAccountInfo(new PublicKey(programDataAddress), 'confirmed')).value?.data?.parsed;
  const known = programData?.type === 'programData' && Object.hasOwn(programData.info, 'authority');
  const authority = known ? programData.info.authority : null;
  console.log(JSON.stringify({ program: chain.programId.toBase58(), executable: true, programData: programDataAddress,
    upgradeAuthorityKnown: known, ...(known ? { upgradeAuthority: authority, immutableProgram: authority === null,
      configuredAuthorityMatches: authority === chain.authority.toBase58() } : {}) }));
}
main().catch(() => { console.error('Program metadata could not be checked. Verify the configured network and retry.'); process.exitCode = 1; });
