# Deploy ANHS Vote to alwaysdata

For the student email registration release, follow [the backup, migration and SMTP deployment procedure](STUDENT_REGISTRATION.md) before updating an existing site. Pending versioned migrations deliberately prevent production startup.

Use a Node.js site with Node.js 24. The application serves the built React frontend and API together. See alwaysdata's [Node.js guide](https://help.alwaysdata.com/en/docs/web-hosting/languages/nodejs/configuration/) and [site configuration guide](https://help.alwaysdata.com/en/docs/web-hosting/sites/add-a-site/).

The account's files remain on the host's disk. The alwaysdata launcher stores SQLite in `/home/ACCOUNT/anhs-vote-data/data.sqlite`, outside the repository and public frontend. It checks the account home, storage paths and write access. Docker deployments continue to use the original launcher and require a mounted volume at `/data`.

Replace `ACCOUNT` below with your alwaysdata account name. A GitHub clone contains source code, not your private configuration, database or wallet.

## Install the source

In the alwaysdata SSH terminal:

```sh
export NODEJS_VERSION=24
git clone https://github.com/krazzyjoshh/anhsvotingsystem.git
cd anhsvotingsystem
npm ci --omit=dev
npm --prefix server ci --omit=dev
npm --prefix web ci --include=dev
npm --prefix web run build
```

If already cloned and installed, run `git pull --ff-only` from `anhsvotingsystem` instead. Installing dependencies is required again only when package manifests or lockfiles change. Rebuild the frontend when its source changes.

## Supply private configuration

Use the Node.js site's environment variables or privately upload `server/.env` over SFTP. Runtime variables take priority over values in the file. Required settings are:

| Variable | Value |
| --- | --- |
| `JWT_SECRET` | Existing local value, or a strong random secret for a new setup |
| `ADMIN_EMAIL` | Admin login email |
| `ADMIN_PASSWORD` | Configured admin password |
| `TOKEN_PEPPER` | Preserve the existing value when transferring voting tokens |
| `RPC_URL` | Existing Solana RPC endpoint for the deployed program's network |
| `WALLET_JSON` | Existing wallet's 64-byte JSON array as a private runtime secret |
| `PUBLIC_LIVE_RESULTS` | Existing `true` or `false` value |

Alternatively, privately upload the existing wallet to `/home/ACCOUNT/anhs-vote-data/wallet.json` and use that absolute path as `WALLET_PATH`. Keep the wallet and `.env` readable only by your account (`chmod 600` on each file). Keep secrets out of GitHub and screenshots.

Remove copied `HOST`, `IP`, `PORT`, `DB_PATH`, `STORAGE_PATH`, and `REQUIRE_PERSISTENT_STORAGE` entries from a local or Docker environment file. The launcher uses the site's assigned address and port and defaults to the account's data directory. You may specify a different database filename directly inside `/home/ACCOUNT/anhs-vote-data`; other database locations are rejected.

For a new setup, explicitly initialize the selected absolute database path with `node server/scripts/migrate.js --db /home/ACCOUNT/anhs-vote-data/data.sqlite --create` before starting the site. Startup never creates or migrates a database; it creates the initial admin from private environment settings only if no admin exists. To continue an existing election, stop all writers and transfer a verified consistent SQLite backup before applying the explicit migration. Copying only an active WAL database's main file can lose data. Preserve the wallet, token pepper, RPC network, IDL and saved election address. Setting an admin password does not change credentials in a transferred database.

## Configure the Node.js site

In **Web > Sites**, add or edit a site:

| Field | Value |
| --- | --- |
| Name | `ANHS Vote` |
| Address | Your account's available `ACCOUNT.alwaysdata.net` address or chosen subpath |
| Type | `Node.js` |
| Working directory | `/home/ACCOUNT/anhsvotingsystem` |
| Command | `node /home/ACCOUNT/anhsvotingsystem/server/scripts/start-alwaysdata.js` |
| Node.js version | `24` (under **Environment > Node.js**, or site variable `NODEJS_VERSION=24`) |

Let alwaysdata supply `IP`/`HOST` and `PORT`; copying the local port 4000 is unnecessary. Set your private application variables before saving and starting the site. Use the managed site's start/restart controls to run the server, rather than leaving a process running in an SSH session.

If using a subpath address, the current frontend expects to be served at the root; prefer a dedicated address rather than adding a subpath.

## Recover an admin login

Admin credentials are initialized only when the database has no admin. Changing `ADMIN_PASSWORD` in the site's environment does not replace a saved password hash. In a `.env` file, quote passwords containing `#`, for example `ADMIN_PASSWORD="your-password#"`, so dotenv does not treat the suffix as a comment.

From the repository directory in the alwaysdata SSH terminal:

```sh
export NODEJS_VERSION=24
git pull --ff-only
node server/scripts/reset-admin.js --alwaysdata --email admin@anhs.local
```

Enter the intended password twice at the hidden prompts. This updates the selected admin account directly in the existing database and preserves students, tokens, receipts and election settings. If exactly one admin exists, the command also corrects its email to the requested address; with multiple admins, the email must identify an existing account. Passwords are not passed as command arguments or printed. The command never creates a missing database or a new admin account. Log in using the specified email and password; a site restart is unnecessary. Update the private `ADMIN_PASSWORD` setting to match for future fresh setups.

For another host or a non-default database filename, use `--db /absolute/path/data.sqlite` instead of `--alwaysdata`.

## Change the free account address

The free address is tied to your account name. To obtain `anhsvotingsystem.alwaysdata.net`, the account owner can request an account rename to `anhsvotingsystem`, if available, through **Customer area > Subscriptions**. See alwaysdata's [account rename guide](https://help.alwaysdata.com/en/docs/admin-billing/accounts/rename-account/).

Account renaming changes the home directory and service hostnames and can interrupt the site. Back up the database first. After renaming, verify that the repository, database, wallet and permissions remain present under the new account home. Update the site address, command/working directory if they contain the old absolute path, and any absolute `WALLET_PATH` or `DB_PATH` settings. The dedicated launcher derives its default database path from the current account home. Verify `/api/health` and admin login at the new address before sharing it.

`https://anhsvotingsystem` alone is not a public domain provided by alwaysdata. For a different public domain, register and configure one before adding it to the site's addresses. The working alwaysdata domain ends in `.net`, not `.nett`.

## Verify and update

Open your HTTPS address and check `/api/health`, `/`, `/admin/login`, and a read-only blockchain page. Confirm the expected admin, election address and record counts before enabling writes. Restart the site and confirm its saved data remains present. Keep only one writable instance when continuing an existing election.

### Resume interrupted blockchain publishing

If the Blockchain page reports that a previous publishing job is incomplete,
install the reviewed release using the [backup and migration procedure](STUDENT_REGISTRATION.md).
The email-access release adds dependencies and explicit migrations; copying a
recovery patch and restarting is insufficient. Do not pull over uncommitted live
changes or restart before the deployment gates and backup rehearsal pass.

Restart the existing Node.js site in **Web > Sites**, sign in again if needed,
and refresh **Admin > Blockchain**. Select **Resume publishing**. Recovery keeps
the original election ID, checks the authority and existing ballot against
Solana, and registers only missing voting tokens. It supports jobs interrupted
before the election address was saved, during position creation, or during token
registration. In email mode, recovery uses the credential's stable chain hash;
replacing an emailed login code does not change that identity or roster.

Do not delete `publishing`, change `election_id`, reset the database, or start a
new election to bypass an interrupted job. The original setup stays locked until
the complete ballot and token roster have been verified. A mismatched wallet,
ballot, roster, or an already open/closed on-chain election stops recovery.

If recovery reports a blockchain connection error, run the read-only diagnostic
from the same installation with its existing private configuration:

```sh
npm --prefix server run diagnose
```

Check the configured RPC network, RPC connectivity, wallet balance, and program
availability before retrying **Resume publishing**. A failed RPC read does not
prove that an account or transaction is missing. Recovery leaves voting closed;
open voting separately after it succeeds.

The Free plan has limited memory and CPU and is advertised for personal use; check eligibility and capacity before an actual school election. Monitor disk usage and keep database-aware backups. alwaysdata's [backup documentation](https://help.alwaysdata.com/en/docs/web-hosting/backups/) describes its account backups.

| Startup message | Action |
| --- | --- |
| `assigned IP/HOST and PORT` | Start through a Node.js site; use the host's supplied binding |
| `DB_PATH must ...` | Remove an old Docker/Windows DB path or point to the account data directory |
| `Set ... in the project's environment variables` | Add the required private setting and restart the site |
| Wallet error | Correct the private wallet array or Linux wallet path |
| `Frontend build is missing` | Run `npm --prefix web run build` |
| `Attach a persistent volume at /data` | Select `start-alwaysdata.js` as the site command |
