// Receipt voting must use the actual compiler-generated interface. Never invent
// instructions or account layouts when an old or incomplete IDL is supplied.
const canonical = (name) => name.replaceAll('_', '').toLowerCase();
module.exports = (idl) => {
  const required = {
    instructions: ['configure_relay', 'cast_ballot'],
    accounts: ['RelayConfig', 'VoteReceipt'],
    types: ['RelayConfig', 'VoteReceipt'],
  };
  for (const [section, names] of Object.entries(required)) {
    if (names.some(name => !idl?.[section]?.some(item => canonical(item.name) === canonical(name)))) {
      throw Object.assign(new Error('The compiled program IDL does not support receipt voting. Rebuild the matching voting program and install its generated IDL.'), { status: 503 });
    }
  }
  return idl;
};
