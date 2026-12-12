const settings = require('./settings');

const domainPattern = /^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,63}$/;
const clientPattern = /^[a-z0-9_-]+\.apps\.googleusercontent\.com$/i;
const validDomain = (value) => value.length <= 253 && domainPattern.test(value);
// A literal * explicitly allows every provider; an unset policy still requires setup.
const validEmailDomain = (value) => value === '*' || validDomain(value);
const validClientId = (value) => value.length <= 254 && clientPattern.test(value);

function verification() {
  const domain = (process.env.SCHOOL_EMAIL_DOMAIN || settings.get('registration_domain', '')).trim().toLowerCase();
  const googleClientId = (process.env.GOOGLE_CLIENT_ID || settings.get('registration_google_client_id', '')).trim();
  return { domain, googleClientId, googleReady: validDomain(domain) && validClientId(googleClientId),
    domainManaged: !!process.env.SCHOOL_EMAIL_DOMAIN, clientIdManaged: !!process.env.GOOGLE_CLIENT_ID };
}

function readiness() {
  const config = verification();
  const missingKeys = ['TOKEN_PEPPER', 'OTP_SECRET', 'NULLIFIER_SECRET'].filter((key) => !process.env[key] || process.env[key].length < 32);
  const emailAvailable = require('./mailer').configured();
  const blockers = [];
  if (missingKeys.length) blockers.push({ code: 'SECURITY_KEYS', message: 'The server registration security keys need configuration.' });
  if (!validEmailDomain(config.domain)) blockers.push({ code: 'SCHOOL_DOMAIN', message: 'Choose any email provider or enter the full approved school email domain after @.' });
  if (!emailAvailable) blockers.push({ code: 'SMTP_DELIVERY', message: 'Configure an SMTP sender so students can receive their email verification codes.' });
  return { ready: blockers.length === 0, securityConfigured: missingKeys.length === 0, emailAvailable,
    googleReady: config.googleReady, blockers };
}

function setupOrigins(req) {
  const configured = (process.env.APP_ORIGIN || '').split(',').map((value) => value.trim()).filter(Boolean);
  const origins = configured.length ? configured : process.env.NODE_ENV === 'production'
    ? [`${req.protocol}://${req.get('host')}`] : ['http://127.0.0.1:5173', 'http://localhost:5173'];
  // Google's local setup requires localhost both with and without a port.
  return origins.some((origin) => /^http:\/\/localhost:\d+$/.test(origin)) ? [...new Set(['http://localhost', ...origins])] : origins;
}

// New voting-access policy is independent of the retired public-registration switch.
const voterEmailDomain = () => settings.get('voter_email_domain', '*');
const voterEmailAllowed = email => require('./registration-security').validEmail(email) &&
  (voterEmailDomain() === '*' || email.split('@')[1] === voterEmailDomain());
module.exports = { verification, readiness, setupOrigins, validDomain, validEmailDomain, validClientId, voterEmailDomain, voterEmailAllowed };
