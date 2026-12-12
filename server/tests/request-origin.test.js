const { test } = require('node:test');
const assert = require('node:assert/strict');
const { acceptsOrigin, requireOrigin } = require('../src/request-origin');

function request(origin, site = 'same-origin', host = '127.0.0.1:4000') {
  const headers = { origin, 'sec-fetch-site': site, host };
  return { protocol: 'http', method: 'POST', get: (name) => headers[name.toLowerCase()] };
}

test('Vite browser origins work through the development API proxy with no APP_ORIGIN', () => {
  for (const origin of ['http://127.0.0.1:5173', 'http://localhost:5173']) {
    assert.equal(acceptsOrigin(request(origin), {}), true);
    assert.equal(acceptsOrigin(request(origin), { NODE_ENV: 'development', APP_ORIGIN: ' ' }), true);
  }
  assert.equal(acceptsOrigin(request('http://127.0.0.1:4000'), {}), true);
  assert.equal(acceptsOrigin(request('http://localhost:5174'), {}), false);
  assert.equal(acceptsOrigin(request('https://foreign.example'), {}), false);
});

test('production never implicitly allows development origins', () => {
  for (const origin of ['http://127.0.0.1:5173', 'http://localhost:5173'])
    assert.equal(acceptsOrigin(request(origin), { NODE_ENV: 'production' }), false);
  assert.equal(acceptsOrigin(request('http://127.0.0.1:4000'), { NODE_ENV: 'production' }), true);
});

test('explicit origins replace defaults and must match the exact scheme, hostname and port', () => {
  const env = { NODE_ENV: 'production', APP_ORIGIN: 'https://vote.school.example, https://admin.school.example' };
  assert.equal(acceptsOrigin(request('https://vote.school.example'), env), true);
  assert.equal(acceptsOrigin(request('https://admin.school.example'), env), true);
  for (const origin of ['http://vote.school.example', 'https://vote.school.example:444', 'https://vote.school.example.foreign.example', 'http://localhost:5173', 'null'])
    assert.equal(acceptsOrigin(request(origin), env), false);
  assert.equal(acceptsOrigin(request('http://localhost:5173'), { APP_ORIGIN: 'https://vote.school.example' }), false);
});

test('cross-site metadata remains blocked even for a listed origin; non-browser clients remain supported', () => {
  assert.equal(acceptsOrigin(request('http://localhost:5173', 'cross-site'), {}), false);
  assert.equal(acceptsOrigin(request(undefined, undefined), {}), true);
  assert.equal(acceptsOrigin(request(undefined, 'cross-site'), {}), false);
});

test('the origin middleware passes reads and rejects an untrusted mutation', () => {
  let nextCalls = 0;
  const response = { status(code) { this.code = code; return this; }, json(body) { this.body = body; } };
  const req = request('https://foreign.example');
  requireOrigin(req, response, () => nextCalls++);
  assert.equal(response.code, 403); assert.equal(nextCalls, 0);
  req.method = 'GET'; requireOrigin(req, response, () => nextCalls++);
  assert.equal(nextCalls, 1);
});
