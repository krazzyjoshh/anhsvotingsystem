const { test } = require('node:test');
const assert = require('node:assert/strict');
const nodemailer = require('nodemailer');
const mailer = require('../src/mailer');

function smtp(t) {
  const values = { SMTP_HOST: 'smtp.example.invalid', SMTP_PORT: '587', SMTP_SECURE: 'false',
    SMTP_USER: 'sender@example.invalid', SMTP_PASSWORD: 'private-test-password', SMTP_FROM: 'ANHS Voting <sender@example.invalid>' };
  const previous = Object.fromEntries(Object.keys(values).map((key) => [key, process.env[key]]));
  Object.assign(process.env, values);
  t.after(() => {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });
  const transport = { verify: t.mock.fn(async () => true), sendMail: t.mock.fn(async () => ({})), close: t.mock.fn() };
  const create = t.mock.method(nodemailer, 'createTransport', () => transport);
  return { transport, create };
}

test('checking email setup does not load election storage and sends no message', async (t) => {
  const { transport, create } = smtp(t);
  await mailer.verifyConnection();
  assert.equal(transport.verify.mock.callCount(), 1);
  assert.equal(transport.sendMail.mock.callCount(), 0);
  assert.equal(transport.close.mock.callCount(), 1);
  assert.equal(require.cache[require.resolve('../src/db')], undefined);
  const options = create.mock.calls[0].arguments[0];
  assert.equal(options.port, 587);
  assert.equal(options.secure, false);
  assert.equal(options.requireTLS, true);
  assert.equal(options.logger, false);
  assert.equal(options.debug, false);
});

test('incomplete SMTP setup fails before attempting any connection', async (t) => {
  const { create } = smtp(t);
  delete process.env.SMTP_FROM;
  await assert.rejects(mailer.verifyConnection(), /Set SMTP_HOST and SMTP_FROM/);
  assert.equal(create.mock.callCount(), 0);
});

test('SMTP authentication failures are actionable without exposing provider responses or credentials', async (t) => {
  const { transport } = smtp(t);
  transport.verify.mock.mockImplementation(async () => {
    throw Object.assign(new Error('provider response sender@example.invalid private-test-password'), { code: 'EAUTH' });
  });
  await assert.rejects(mailer.verifyConnection(), (error) => {
    assert.equal(error.status, 503);
    assert.match(error.message, /authentication failed/);
    assert.match(error.message, /App Password/);
    assert.ok(!error.message.includes('sender@example.invalid'));
    assert.ok(!error.message.includes('private-test-password'));
    assert.ok(!error.message.includes('provider response'));
    return true;
  });
  assert.equal(transport.close.mock.callCount(), 1);
});

test('TLS or connection failures close the transport and redact unrecognized server errors', async (t) => {
  const { transport } = smtp(t);
  transport.verify.mock.mockImplementation(async () => { throw new Error('unknown provider response with secret'); });
  await assert.rejects(mailer.verifyConnection(), { status: 503, message: 'SMTP connection check failed. Check the sender account and provider settings.' });
  assert.equal(transport.close.mock.callCount(), 1);
  assert.equal(transport.sendMail.mock.callCount(), 0);
});

test('OTP delivery uses implicit TLS when selected and closes after sending', async (t) => {
  const { transport, create } = smtp(t);
  process.env.SMTP_PORT = '465'; process.env.SMTP_SECURE = 'true';
  await mailer.sendOtp('student@example.invalid', '123456');
  const options = create.mock.calls[0].arguments[0];
  assert.equal(options.port, 465); assert.equal(options.secure, true);
  const message = transport.sendMail.mock.calls[0].arguments[0];
  assert.equal(message.to, 'student@example.invalid');
  assert.match(message.text, /123456/);
  assert.equal(transport.close.mock.callCount(), 1);
});

test('failed OTP delivery hides provider details and always closes the transport', async (t) => {
  const { transport } = smtp(t);
  transport.sendMail.mock.mockImplementation(async () => { throw new Error('provider response with private-test-password'); });
  await assert.rejects(mailer.sendOtp('student@example.invalid', '123456'), { status: 503, message: 'Email delivery is unavailable. Please try again later.' });
  assert.equal(transport.close.mock.callCount(), 1);
});
