# alwaysdata: hakbang para sa anhsvotingsystem.alwaysdata.net

Para ito sa kasalukuyang verified wallet-payment release. Ikaw ang magla-login,
mag-a-upload at magse-save ng site sa alwaysdata. Walang remote deployment na
ginawa habang inihahanda ang gabay na ito.

Sa huling blockchain verification, hindi pa deployed sa public devnet ang bagong
program na `6Bc1ffmXTpmTyhnKpjQbPNzZ6z5sgcZwEQvepgFAM5zV`. Kailangan ding pondohan
ng devnet SOL ang service authority at relayer. Puwedeng ihanda ang website;
mananatiling blocked ang election publishing at voting hanggang maayos iyon.

Gagamit tayo ng hiwalay na release directory at bagong `wallet-devnet.sqlite`.
Panatilihin ang anumang lumang installation, database at blockchain records.
Kung may kasalukuyang election na ginagamit na, huwag muna ilipat ang public
address sa bagong installation hanggang handa ang bagong election.

## 1. Ihanda ang account at Node.js

1. Buksan ang [alwaysdata administration](https://admin.alwaysdata.com/).
2. Piliin ang account na `anhsvotingsystem`.
3. Sa **Environment > Node.js**, piliin ang **24**.
4. Sa **Remote access > SSH/SFTP**, tingnan ang SSH username at host. Kailangan
   ng user na may interactive shell para sa terminal commands.
5. Tingnan ang natitirang disk quota at available resources. I-install lamang
   ang backend dependencies para sa packaged release na ito; kasama na ang
   built frontend. Hindi kailangang mag-install ng Solana CLI, Anchor o Rust
   sa hosting account.

Node.js 24 at ang platform-provided IP/port ay ayon sa
[official Node.js configuration](https://help.alwaysdata.com/en/docs/web-hosting/languages/nodejs/configuration/).

## 2. Kumonekta mula sa Windows PowerShell

Sa **PowerShell sa laptop**, patakbuhin:

```powershell
ssh anhsvotingsystem@ssh-anhsvotingsystem.alwaysdata.net
```

Kung iba ang SSH username sa dashboard, iyon ang gamitin bago ang `@`.
Sa unang connection, ikumpara ang fingerprint sa **Remote access > SSH/SFTP**.
I-type ang sariling SSH password kapag hinanap; normal na walang nakikitang
characters habang nagta-type. Huwag ipadala ang password sa chat.

Ang mga susunod na `sh` commands ay sa **alwaysdata SSH terminal**, hindi sa
PowerShell o sa Ubuntu ng laptop. Tingnan ang
[official SSH guide](https://help.alwaysdata.com/en/docs/web-hosting/remote-access/ssh/).

```sh
export NODEJS_VERSION=24
node --version
pwd
mkdir -p /home/anhsvotingsystem/anhs-vote-data
chmod 700 /home/anhsvotingsystem/anhs-vote-data
```

Dapat `v24...` ang Node version. Ang storage directory ay nasa loob ng
`/home/anhsvotingsystem`. Kung hindi ito ang account home o walang write access,
ihinto muna at ayusin ang account selection.

## 3. I-upload ang eksaktong release at private configuration

Gumamit ng FileZilla o ibang SFTP client:

| Field | Value |
| --- | --- |
| Protocol | SFTP |
| Host | `ssh-anhsvotingsystem.alwaysdata.net` |
| Port | `22` |
| User | SSH username sa dashboard |
| Password / SSH key | Sarili mong SSH credentials |

Ito ang [official SFTP setup](https://help.alwaysdata.com/en/docs/web-hosting/remote-access/sftp/).

Ang local paths sa talahanayan ay relative sa project folder sa laptop.
I-upload ang apat na files na ito; palitan ang filename sa remote side kung
iba ang nakasaad na destination. Kung may file nang may parehong pangalan,
huwag itong i-overwrite bago malaman kung para saan iyon.

| Local file sa laptop | Eksaktong remote destination |
| --- | --- |
| `deployment/anhs-vote-wallet-verified-r2-2026-11-17.zip` | `/home/anhsvotingsystem/anhs-vote-wallet-verified-r2-2026-11-17.zip` |
| `deployment/anhs-vote-wallet-verified-r2-2026-11-17.zip.sha256` | `/home/anhsvotingsystem/anhs-vote-wallet-verified-r2-2026-11-17.zip.sha256` |
| `.runtime/alwaysdata-wallet.env` | `/home/anhsvotingsystem/anhs-vote-data/wallet-devnet.env` |
| `.runtime/wallets/authority-keypair.json` | `/home/anhsvotingsystem/anhs-vote-data/wallet-devnet-authority-keypair.json` |

**Private** ang huling dalawang files. Ang environment file ay may totoong
service credentials, kabilang ang hiwalay na relayer secret. Ang authority
keypair ay para sa school service. Walang voter private key na kailangang
i-upload. Manatili sa laptop ang deployer at program keypairs.

Huwag i-upload nang buo ang `.runtime`, `deployment`, `node_modules`, o lumang
database. May ibang private at historical files sa mga folder na iyon.

## 4. I-verify at i-extract ang ZIP

Sa **alwaysdata SSH terminal**:

```sh
cd /home/anhsvotingsystem
sha256sum -c anhs-vote-wallet-verified-r2-2026-11-17.zip.sha256
```

Dapat may `OK`; ihahambing nito ang archive sa kasamang `.sha256` file.
Ang r2 release ay may repaired server lockfile para sa current npm sa Linux.
Itigil kung hindi tugma. Pagkatapos, gumawa ng bagong release directory:

```sh
mkdir /home/anhsvotingsystem/anhs-vote-wallet-20261117
cd /home/anhsvotingsystem/anhs-vote-wallet-20261117
unzip ../anhs-vote-wallet-verified-r2-2026-11-17.zip
sha256sum -c SOURCE_SHA256SUMS
```

Kung `File exists` ang sagot ng `mkdir`, tingnan muna ang laman. Huwag i-extract
sa isang existing installation habang hindi malinaw kung ginagamit iyon.
Walang enclosing folder sa ZIP; dapat diretso rito ang `server`, `web`, `chain`
at `package.json`. Dapat lahat ng manifest checks ay `OK`.

## 5. I-install ang backend dependencies

Kung na-extract mo na ang original `anhs-vote-wallet-verified-2026-11-17.zip`
at lumabas ang `EUSAGE` / `Missing: bufferutil`, `utf-8-validate` at
`node-gyp-build`, gamitin ang maliit na patch na
`deployment/anhs-alwaysdata-lockfix-2026-11-17.zip` at ang `.sha256` nito.
I-upload ang dalawang files sa `/home/anhsvotingsystem`, pagkatapos ay sa SSH:

```sh
cd /home/anhsvotingsystem
sha256sum -c anhs-alwaysdata-lockfix-2026-11-17.zip.sha256
```

Kapag `OK`, sa existing bagong release directory lang i-apply ang patch:

```sh
cd /home/anhsvotingsystem/anhs-vote-wallet-20261117
unzip -o ../anhs-alwaysdata-lockfix-2026-11-17.zip
sha256sum -c SOURCE_SHA256SUMS
```

Pinapalitan nito ang server lockfile, isolated test configuration, updated
guides/QA note at source manifest.
Walang database, private environment, key o application voting code sa patch.
Walang kailangang baguhin sa existing resolved dependency versions. Kung r2
ZIP ang na-extract mo, kasama na roon ang fix at hindi na kailangan ang patch.

Sa parehong release directory:

```sh
export NODEJS_VERSION=24
npm --prefix server ci --omit=dev
test -f web/dist/index.html
```

Kailangang successful ang dalawang commands. Kasama na sa verified ZIP ang
aktuwal na production build ng React. Kaya hindi kailangan ang malaking web
dependency installation at frontend build sa hosting para sa eksaktong release
na ito. Hindi rin kailangan ng hiwalay na frontend site o Vite development server.

Kung binago mo ang frontend source, i-build sa laptop gamit ang
`npm --prefix web ci` at `npm run build`, at gumawa ng panibagong reviewed release.
Huwag basta paghaluin ang lumang built assets at bagong source.

## 6. Suriin ang private environment at database

Sa SSH:

```sh
chmod 600 /home/anhsvotingsystem/anhs-vote-data/wallet-devnet.env
chmod 600 /home/anhsvotingsystem/anhs-vote-data/wallet-devnet-authority-keypair.json
export ANHS_ENV_FILE=/home/anhsvotingsystem/anhs-vote-data/wallet-devnet.env
```

Ang inihandang environment file ay gumagamit ng:

| Setting | Inihandang value |
| --- | --- |
| `DB_PATH` | `/home/anhsvotingsystem/anhs-vote-data/wallet-devnet.sqlite` |
| `WALLET_PATH` | `/home/anhsvotingsystem/anhs-vote-data/wallet-devnet-authority-keypair.json` |
| `APP_ORIGIN` | `https://anhsvotingsystem.alwaysdata.net` |
| `SOLANA_CLUSTER` | `devnet` |
| `SOLANA_RPC_URL` | Existing devnet RPC configuration |
| `SOLANA_EXPECTED_GENESIS_HASH` | `EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG` |
| `SOLANA_PROGRAM_ID` | `6Bc1ffmXTpmTyhnKpjQbPNzZ6z5sgcZwEQvepgFAM5zV` |
| `TREASURY_WALLET` | `d2U439vfFaC9EpBWDhhPrVB5RwKrCUquyxqSHtC8vdL` |
| `VOTE_PRICE_SOL` | `0.000001` devnet SOL, hiwalay sa network fee |

Pinanatili ang kasalukuyang admin, signing secrets at SMTP configuration.
Ang admin login ay ang `ADMIN_EMAIL` / `ADMIN_PASSWORD` sa private file para sa
bagong database. Hindi nito papalitan ang password sa isang existing database.

Ang `SCHOOL_EMAIL_DOMAIN=anhs.edu.ph` ay huling na-check na NXDOMAIN; kailangan
ang working at school-approved email domain bago buksan ang self-registration.
Punan din ang `PRIVACY_CONTACT` at `DATA_RETENTION_NOTICE` ng school-approved
values. I-edit nang pribado sa SFTP editor o `nano "$ANHS_ENV_FILE"`.
Ang lahat ng available settings ay nasa `server/.env.example`.

Iwan sa platform ang `IP`, `HOST` at `PORT`. Walang localhost port 4000 o Windows
paths sa prepared file. Hindi kailangan ng MariaDB: aktuwal na SQLite ang app,
at persistent ang database sa hiwalay na data directory.

Para sa bagong database, patakbuhin:

```sh
npm --prefix server run db:migrate
```

Dapat may `Database migrations and integrity check passed.` Walang sample
students o ballots na nilalagay nito. Lumang published/localnet database ay
hindi dapat gawing devnet election sa simpleng pagpapalit ng RPC setting.

## 7. I-check ang outbound Solana at SMTP connections

Sa parehong SSH session, naka-export pa rin ang `ANHS_ENV_FILE`:

```sh
npm --prefix server run solana:check
npm --prefix server run smtp:check
```

Magkahiwalay na commands ito; basahin ang resulta ng bawat isa.

Ang Solana check ay totoong outbound HTTPS requests mula sa alwaysdata. Dapat
`devnet` at ang tamang genesis hash ang lumabas. Kung tama ang RPC pero
`exists:false` / `executable:false` ang program, konektado ang host ngunit
kulang pa ang public program deployment. Ito ang huling alam na blocker.
Walang transaction na ipinapadala ng check.

Ang SMTP check ay connection/TLS/authentication lang; hindi ito nagpapadala ng
email. Kailangan pa rin ng tunay na OTP request at pagtanggap sa school inbox
bago buksan ang registration.

Kung timeout o DNS/TLS error ang RPC, suriin ang URL at provider configuration.
Configurable ang dedicated devnet RPC sa `SOLANA_RPC_URL`; panatilihin ang
cluster/genesis na devnet. Hindi pa nito pinahihintulutan ang mainnet migration.

## 8. I-configure ang Node.js website

Sa alwaysdata dashboard, **Web > Sites**: piliin ang site na gumagamit ng
`anhsvotingsystem.alwaysdata.net`, o **Add a site** kung wala pa. Kung may lumang
site na gumagamit na ng address, baguhin ang existing site sa oras ng cutover;
huwag maglagay ng parehong address sa dalawang sites.

Itala muna ang lumang command, working directory at environment para may
maibalik kung kailangan. Iwan ang lumang source/data files sa disk.

| Field | Value |
| --- | --- |
| Name | `ANHS Vote` |
| Address | `anhsvotingsystem.alwaysdata.net` |
| Type | `Node.js` |
| Working directory | `/home/anhsvotingsystem/anhs-vote-wallet-20261117` |
| Command | `node /home/anhsvotingsystem/anhs-vote-wallet-20261117/server/scripts/start-alwaysdata.js` |

Sa environment variables ng site, ilagay:

```dotenv
NODEJS_VERSION=24
ANHS_ENV_FILE=/home/anhsvotingsystem/anhs-vote-data/wallet-devnet.env
```

Ang `export` sa SSH ay hindi awtomatikong environment ng managed site. Kailangang
nakasave ang dalawang setting sa dashboard. Alisin o itama ang conflicting old
app variables sa site: runtime environment values ang mas mataas ang priority
kaysa private file. Panatilihin ang platform-assigned IP/port.

I-enable ang HTTPS at HTTP-to-HTTPS redirect sa site SSL settings, saka i-save
at start/restart sa dashboard. Huwag mag-iwan ng manu-manong `npm start` process
sa SSH; ang managed Node.js site ang dapat magpatakbo nito.

Nasa [official site guide](https://help.alwaysdata.com/en/docs/web-hosting/sites/add-a-site/)
ang configuration, SSL options at log locations.

## 9. I-check ang website at persistence

Sa browser:

1. Buksan ang `https://anhsvotingsystem.alwaysdata.net/api/health`.
2. Buksan ang home page at `/admin/login`.
3. Mag-login gamit ang totoong admin credentials sa private environment file.
4. Tingnan ang **Admin > Blockchain**. Dapat malinaw kung unavailable pa ang
   program; ang healthy HTTP server ay hindi nangangahulugang ready na ang election.
5. Restart ang site sa dashboard at tiyaking naroon pa rin ang admin at saved
   settings. Manatili ang SQLite file sa `anhs-vote-data`.

Kung `502` o startup error, buksan ang **Web > Sites > Logs**. Ang site startup
logs ay nasa `/home/anhsvotingsystem/admin/logs/sites/` at ang HTTP logs ay nasa
`/home/anhsvotingsystem/admin/logs/http/`. Hanapin ang missing env/key, maling
DB path, unreadable file, missing dependencies o RPC/genesis failure.

Huwag i-reset ang database para ayusin ang login. Para sa non-default database
na ito, ang recovery command ay:

```sh
node server/scripts/reset-admin.js --db /home/anhsvotingsystem/anhs-vote-data/wallet-devnet.sqlite --email YOUR_ACTUAL_ADMIN_EMAIL
```

Gamitin ang aktuwal na admin email, pagkatapos ay sagutin ang dalawang hidden
password prompts. Pinapanatili nito ang election records.

## 10. Bago magbukas para sa voters

- I-deploy mula sa laptop/WSL ang matching bagong Solana program sa **devnet**,
  gamit ang matching program/deployer keys. Panatilihin ang lumang program at
  records. Tingnan ang [Solana audit at operator checklist](SOLANA_WALLET_AUDIT_2026-11-17.md).
- Pondohan ng devnet SOL ang service authority
  `5FQ93zpaWim2hWJUzEwCUC9ntYQHPockmwJcYsRn2e8J` at relayer
  `6jH3ffcDKWQfW1LF96aZuQNdnUFrn6m7D3xv7kE7ocCC`, pagkatapos ay ulitin ang
  `solana:check` sa alwaysdata. Hindi ang treasury key ang service authority.
- I-import ang tunay na verified school voter roster at school emails; i-configure
  ang tunay na positions/candidates. I-check ang registration at privacy settings.
- I-verify ang OTP delivery, saka publish/open ang bagong election ayon sa admin flow.
- Gumawa ng tunay na devnet wallet vote at i-check ang signature sa Solscan,
  sender/treasury/amount/fee, DB receipt at balance bago/pagkatapos. Walang DB
  vote na dapat ma-record kapag rejected o failed ang blockchain transaction.
- Maghanda ng database-aware backups, subaybayan ang hosting resources at
  gamitin ang sapat na hosting/RPC capacity bago magbukas para sa maraming users.

Ang devnet SOL ay para sa devnet. Ang mainnet deployment, real-SOL price at
mainnet program/configuration ay hiwalay na desisyon at verification.
