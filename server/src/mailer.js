// Email setup checks must not open or migrate the election database.
const fail = (status, message) => Object.assign(new Error(message), { status });
function configured() { return !!(process.env.SMTP_HOST && process.env.SMTP_FROM); }
function createTransport() {
  const nodemailer = require('nodemailer');
  return nodemailer.createTransport({ host: process.env.SMTP_HOST, port: Number(process.env.SMTP_PORT || 587),
    secure: process.env.SMTP_SECURE === 'true', requireTLS: process.env.SMTP_SECURE !== 'true',
    connectionTimeout: 10000, greetingTimeout: 10000, dnsTimeout: 10000, socketTimeout: 15000,
    auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASSWORD } : undefined,
    logger: false, debug: false });
}
async function verifyConnection() {
  if (!configured()) throw fail(503, 'Set SMTP_HOST and SMTP_FROM in server/.env before checking email delivery.');
  const transport = createTransport();
  try { await transport.verify(); }
  catch (error) {
    // Provider responses may contain account details. Show only fixed messages.
    const messages = {
      EAUTH: 'SMTP authentication failed. Check SMTP_USER and SMTP_PASSWORD. Gmail requires an App Password, not your normal account password.',
      EDNS: 'SMTP hostname could not be resolved. Check SMTP_HOST and the internet connection.',
      ETIMEDOUT: 'SMTP connection timed out. Check the internet connection, SMTP host and port, and firewall.',
      ESOCKET: 'SMTP connection or TLS failed. Check the host, port and SMTP_SECURE setting. Keep certificate validation enabled.',
      ETLS: 'SMTP TLS negotiation failed. Check the provider TLS settings. Keep certificate validation enabled.',
      ECONNECTION: 'Could not connect to the SMTP server. Check the host, port, internet connection and firewall.'
    };
    throw fail(503, messages[error.code] || 'SMTP connection check failed. Check the sender account and provider settings.');
  } finally { transport.close(); }
}
async function sendOtp(email, otp) {
  if (!configured()) throw fail(503, 'Email delivery is unavailable. Contact COMELEC.');
  const transport = createTransport();
  try {
    await transport.sendMail({ from: process.env.SMTP_FROM, to: email, subject: 'ANHS voting email verification',
      text: `Your ANHS verification code is ${otp}. It expires in 10 minutes and can only be used once. Do not share it. If you did not request this, ignore this email.` });
  } catch { throw fail(503, 'Email delivery is unavailable. Please try again later.'); }
  finally { transport.close(); }
}
async function sendVoteConfirmation(email, url) {
  if (!configured()) throw fail(503, 'Email delivery is unavailable. Contact COMELEC.');
  const transport = createTransport();
  const yes = `${url}?answer=yes`, no = `${url}?answer=no`;
  try {
    await transport.sendMail({ from: process.env.SMTP_FROM, to: email,
      subject: 'Agusan National High School — confirm voting access',
      text: `Agusan National High School\nSomeone is trying to vote using your Student ID. Is this you?\nYes, it's me: ${yes}\nNo, this wasn't me: ${no}\nThis one-time link expires in 10 minutes.`,
      html: `<h2>Agusan National High School</h2><p>Someone is trying to vote using your Student ID. Is this you?</p><p><a href="${yes}">Yes, it's me</a></p><p><a href="${no}">No, this wasn't me</a></p><p>This one-time link expires in 10 minutes.</p>` });
  } catch { throw fail(503, 'Email delivery is unavailable. Please try again later.'); }
  finally { transport.close(); }
}
module.exports = { configured, sendOtp, sendVoteConfirmation, verifyConnection };
