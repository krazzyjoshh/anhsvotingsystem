const nodemailer = require("nodemailer");

function baseUrl() {
  const url = new URL(process.env.APP_BASE_URL || "http://127.0.0.1:5173");
  if (url.username || url.password || url.pathname !== "/" || url.search || url.hash ||
      !["http:", "https:"].includes(url.protocol) || process.env.NODE_ENV === "production" && url.protocol !== "https:") {
    throw new Error("APP_BASE_URL must be an origin (HTTPS in production).");
  }
  return url.origin;
}
function validateConfiguration() {
  baseUrl();
  if (process.env.NODE_ENV === "production" && (!process.env.APP_BASE_URL || process.env.MAIL_TRANSPORT !== "smtp" || !process.env.SMTP_HOST || !process.env.MAIL_FROM)) {
    throw new Error("Set APP_BASE_URL, MAIL_TRANSPORT=smtp, SMTP_HOST and MAIL_FROM before starting production.");
  }
  if (!["catcher", "smtp"].includes(process.env.MAIL_TRANSPORT || "catcher")) throw new Error("MAIL_TRANSPORT must be catcher or smtp.");
}
async function send(to, subject, text) {
  validateConfiguration();
  const catcher = (process.env.MAIL_TRANSPORT || "catcher") === "catcher";
  const secure = !catcher && process.env.SMTP_SECURE === "true";
  const transport = nodemailer.createTransport({
    host: catcher ? "127.0.0.1" : process.env.SMTP_HOST,
    port: Number(process.env.SMTP_PORT || (catcher ? 1025 : secure ? 465 : 587)),
    secure, requireTLS: !catcher && !secure,
    ...(process.env.SMTP_USER && !catcher ? { auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASSWORD } } : {}),
    logger: false, debug: false, connectionTimeout: 10000, greetingTimeout: 10000, socketTimeout: 15000,
  });
  try { await transport.sendMail({ from: process.env.MAIL_FROM || "ANHS Vote <vote@example.invalid>", to, subject, text }); }
  finally { transport.close(); }
}
module.exports = { baseUrl, validateConfiguration, send };
