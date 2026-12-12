# Gmail sender for real email OTP

The registration flow needs a working email sender. The sender account can be
different from the school domain allowed for students. Students continue to enter
an emailed OTP; they do not sign in with Google.

Student recipients can use Gmail, Outlook, or any other valid provider. Set
`SCHOOL_EMAIL_DOMAIN=*` in the active private environment file to allow all
providers. To keep a school-only policy, use its exact domain instead. When the
environment does not set this value, choose **Email providers** in
**Admin > Registration** and save the setting while registration is closed.
The student's email must still match the official voter roll. This setting also
applies when completing missing emails through the LRN,SchoolEmail CSV import.

## 1. Prepare the sender account

1. Sign in to the Gmail or Google Workspace account approved to send election email.
2. Enable [2-Step Verification](https://myaccount.google.com/signinoptions/two-step-verification).
3. Open [App Passwords](https://myaccount.google.com/apppasswords) and create an app
   password named `ANHS voting OTP`. Keep the generated password private.

App passwords require 2-Step Verification. Some work or school accounts, accounts
using only security keys, and Advanced Protection accounts do not offer them.
If the option is unavailable, ask the school Workspace administrator for an
approved SMTP sender. See [Google's app password instructions](https://support.google.com/accounts/answer/185833).

## 2. Enter credentials privately

Edit the existing `server/.env`; preserve its other settings and security keys.
Replace these values using your sender account:

```dotenv
SMTP_HOST=smtp.gmail.com
SMTP_PORT=587
SMTP_SECURE=false
SMTP_USER=your-sender@gmail.com
SMTP_PASSWORD=your-16-character-app-password
SMTP_FROM="ANHS Voting <your-sender@gmail.com>"
```

Use the same full sender email for `SMTP_USER` and the address inside `SMTP_FROM`.
For a Workspace account, use its full school email address. Enter the generated
app password without its display spaces. Do not use your normal Google password,
paste credentials into chat, or commit `.env` to Git. The existing `.gitignore`
excludes this file. These example credentials are placeholders.

Gmail supports port 587 with STARTTLS, which the app requires when
`SMTP_SECURE=false`. Port 465 requires `SMTP_SECURE=true` instead. See
[Google's SMTP settings](https://developers.google.com/workspace/gmail/imap/imap-smtp).

## 3. Check the connection and open registration

From the project folder, run:

```powershell
npm.cmd --prefix server run smtp:check
```

This checks the SMTP connection, TLS and authentication when configured. It sends
no message, prints no password and does not open the election database. A passing
connection check does not guarantee inbox delivery or acceptance of the sender
address; confirm those by requesting an OTP. See
[Nodemailer's verification documentation](https://nodemailer.com/smtp#verifying-the-configuration).

Restart the running API after editing `.env`; refreshing the browser alone does
not reload server settings. Refresh **Admin > Registration**, confirm the allowed
email providers, and select **Open registration**. Then open `/register`,
enter a matching voter-roll record, request a code, check the student's inbox
(including Spam), enter the code on the OTP page, and save the resulting token.

If `smtp:check` reports an authentication failure, check the sender address and
App Password. Google revokes app passwords after an account password change, so
generate a new one if necessary. If it reports a timeout or TLS failure, check the
host, port, firewall and internet connection without disabling TLS checks.
