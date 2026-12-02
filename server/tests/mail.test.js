const { test } = require("node:test");
const assert = require("node:assert/strict");
const net = require("node:net");
const mail = require("../src/mail");
test("production mail requires SMTP and a configured HTTPS origin", () => {
  const before = { ...process.env };
  try {
    Object.assign(process.env, { NODE_ENV: "production", MAIL_TRANSPORT: "catcher", APP_BASE_URL: "http://example.invalid" });
    assert.throws(() => mail.validateConfiguration(), /HTTPS/);
    process.env.APP_BASE_URL = "https://example.invalid";
    assert.throws(() => mail.validateConfiguration(), /SMTP_HOST/);
    Object.assign(process.env, { MAIL_TRANSPORT: "smtp", SMTP_HOST: "smtp.example.invalid", MAIL_FROM: "vote@example.invalid" });
    mail.validateConfiguration();
    process.env.APP_BASE_URL = "https://name:secret@example.invalid";
    assert.throws(() => mail.baseUrl(), /origin/);
  } finally { for (const key of Object.keys(process.env)) if (!(key in before)) delete process.env[key]; Object.assign(process.env, before); }
});
test("real Nodemailer delivers only to the local development catcher without logging content", async () => {
  const before = { ...process.env }; let received = "";
  const smtp = net.createServer((socket) => {
    socket.setEncoding("utf8"); socket.write("220 localhost local-test\r\n"); let buffer = "", data = false;
    socket.on("data", (chunk) => {
      buffer += chunk;
      while (buffer.includes("\r\n")) {
        const i = buffer.indexOf("\r\n"), line = buffer.slice(0, i); buffer = buffer.slice(i + 2);
        if (data) { if (line === ".") { data = false; socket.write("250 queued\r\n"); } else received += line + "\n"; }
        else if (/^EHLO|^HELO/.test(line)) socket.write("250 localhost\r\n");
        else if (line === "DATA") { data = true; socket.write("354 send message\r\n"); }
        else if (line === "QUIT") socket.end("221 bye\r\n");
        else socket.write("250 ok\r\n");
      }
    });
  });
  await new Promise((resolve) => smtp.listen(0, "127.0.0.1", resolve));
  try {
    Object.assign(process.env, { NODE_ENV: "test", MAIL_TRANSPORT: "catcher", SMTP_PORT: String(smtp.address().port), APP_BASE_URL: "http://127.0.0.1:5173" });
    await mail.send("student@example.invalid", "Local test", "local-message-marker");
    assert.ok(received.includes("local-message-marker")); assert.ok(received.includes("student@example.invalid"));
  } finally { await new Promise((resolve) => smtp.close(resolve)); for (const key of Object.keys(process.env)) if (!(key in before)) delete process.env[key]; Object.assign(process.env, before); }
});
