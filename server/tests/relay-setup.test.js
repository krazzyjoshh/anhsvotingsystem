const { test } = require('node:test');
const assert = require('node:assert/strict');
const { options, verifyState } = require('../scripts/setup-receipt-relay');
test('relay setup defaults to a check and requires explicit exact targets before applying', () => {
  assert.equal(options([]).apply, undefined);
  assert.equal(options(['--check']).check, true);
  for (const args of [['--apply'], ['--apply', '--election', 'saved'], ['--apply','--check']]) assert.throws(() => options(args));
  assert.equal(options(['--apply','--election','saved','--program','program']).apply, true);
});
test('relay setup refuses voting history, changed ballots, different authority and in-progress publishing', () => {
  const fixture = { protocol: 'receipt-v2', publishing: false, result: { status: 0, tokensRegistered: 0, authority: 'authority',
    positions: [{ name: 'President', candidates: [{ name: 'Candidate', votes: 0 }] }] }, authority: 'authority',
    localReceipts: 0, pendingSubmissions: 0, localPositions: [{ name: 'President', candidates: [{ name: 'Candidate' }] }] };
  assert.doesNotThrow(() => verifyState(fixture));
  for (const change of [{ protocol:'legacy' }, { publishing:true }, { localReceipts:1 }, { pendingSubmissions:1 },
    { authority:'different' }, { localPositions:[] }, { result:{...fixture.result,status:1} },
    { result:{...fixture.result,tokensRegistered:1} },
    { result:{...fixture.result,positions:[{ name:'President', candidates:[{name:'Candidate',votes:1}]}]} }])
    assert.throws(() => verifyState({ ...fixture, ...change }));
});
