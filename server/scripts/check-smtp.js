const path = require('node:path');
require('dotenv').config({ path: process.env.ANHS_ENV_FILE || path.join(__dirname, '../.env'), quiet: true });
const mailer = require('../src/mailer');

mailer.verifyConnection().then(() => {
  console.log('SMTP connection check passed. No email was sent.');
  console.log('Restart the API after changing server/.env, open registration, then request an OTP to confirm inbox delivery.');
}).catch((error) => {
  console.error(error.status === 503 ? error.message : 'SMTP configuration could not be checked. Check the private server settings.');
  process.exitCode = 1;
});
