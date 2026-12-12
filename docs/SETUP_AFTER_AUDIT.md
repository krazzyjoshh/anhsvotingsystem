# Gabay pagkatapos ng audit fixes

Date: 17 November 2026, Asia/Manila.

Current direction: the production application and separately prepared new program use [the current run/configuration guide](RUN_AND_CONFIGURATION.md). The user will handle live deployment. The original-program recovery instructions below document the earlier audit; the original database, wallet configuration and blockchain election remain preserved. The temporary demo launcher was removed.

Naayos na sa application ang receipt verification, administrator session revocation pagkatapos ng password reset, login throttling, candidate limits, pagination, kumpletong printable-token export, missing-body validation, at publishing browser test. May bagong school-email completion import at relay readiness checks.

Mananatiling locked ang published ballot. Walang edit/delete feature na idinagdag para sa published candidates, positions, votes o receipts. Ang school-email import ay para lamang sa blankong local email fields ng existing students; hindi nito pinapalitan ang pangalan, LRN, eligibility o blockchain data.

## Kasalukuyang blocker sa blockchain

Ang read-only checks at transaction simulation ay nagpakita ng:

- Existing program: `3qbabjuWYpbyWFaHfmW1qmjLWkWMJkDxZUbUVzRE8VXX`.
- Existing election: `6eTzpoAQaN2uTE8JWLSQ1mia1MciukQ95kx97hJRMGSP`.
- Pending pa ang election sa blockchain; may unfinished publishing job sa local app.
- Wala pa ang kinakailangang relay account.
- Simulation result: `programErrorCode: 101`, `DEPLOYED_INSTRUCTION_UNAVAILABLE`.
- Hindi kinikilala ng deployed program ang bagong relay instruction. Hindi sapat ang pagbabago ng frontend o pagdagdag lang ng SOL.
- Public program upgrade authority: `4oQYo2rh1z9RwUzvBicRwodtd113fAFVLx4AFiWaKyYh`.
- Iba ang upgrade authority sa kasalukuyang election-authority wallet ng server.
- Walang Solana CLI, Anchor, Cargo o Rust compiler na nakita sa Windows PATH o sa sinuring standard user tool locations. May `wsl.exe`, ngunit hindi pa napatutunayang may Linux deployment environment sa loob nito.

Public address ang upgrade authority na nasa itaas. Maaari itong ibigay sa original developer para matukoy ang tamang wallet. Hindi kailangang ibigay sa chat ang private key, seed phrase, wallet JSON, admin password o SMTP password.

Walang blockchain transaction na ipinadala sa paggawa ng fixes. Ang simulations ay hindi nagde-deploy, nag-i-initialize ng relay, o nagbubukas ng voting.

## Step 1: ihanda ang dalawang kailangang impormasyon

1. Ibigay ang **buong specific school email domain** pagkatapos ng `@`, halimbawa `school.edu.ph`. Kinumpirma mong specific school domain ang gusto mo; hinihintay pa ang mismong value. Hindi pa pinalitan ang existing registration configuration.
2. Tanungin ang original developer/deployer kung may access siya sa wallet na ang public address ay `4oQYo2rh1z9RwUzvBicRwodtd113fAFVLx4AFiWaKyYh`, at kung saang computer/Linux environment naroon ang deployment tools. Public-address match lamang ang kailangan munang kumpirmahin.

Habang hinihintay iyon, ihanda ang approved school-email list gamit ang [blank template](../web/public/school-email-template.csv):

```csv
LRN,SchoolEmail
```

Gamitin ang totoong LRN at verified email mula sa official roll. Panatilihing text ang LRN upang hindi mawala ang leading zero. Huwag ilagay ang passwords, OTP o voting tokens sa CSV. May isang legacy LRN sa audit na hindi modern 12-digit format; kailangang i-review iyon nang hiwalay, hindi imbentuhan o tahimik na palitan ang identifier.

## Step 2: read-only checks, kung kailangang ulitin

Sa repository root:

```powershell
npm.cmd --prefix server run program:check
npm.cmd --prefix server run relay:check
```

`program:check` ay public metadata reads lamang. `relay:check` ay account reads at simulation; hindi ito nagpapadala ng transaction. Na-run na ang mga ito sa current setup.

Sa kasalukuyan, inaasahan ang nonzero exit ng `relay:check` dahil unsupported ang relay instruction. Ang `--apply` ay hindi solusyon sa error 101.

## Step 3: ihanda at i-validate ang program compatibility sa deployment environment

Operator update (17 November 2026): nahanap na ang original Ubuntu/WSL environment sa ibang PC, sa `/home/krazzjoshh/anhs-chain-vote`. Ang iniulat na wallet public address ay tugma sa public upgrade authority. May Solana CLI 3.1.10 at Anchor CLI 1.1.2. Magkaiba ang source hash sa original PC at current workspace, kaya may source-only transfer package sa `deployment/receipt-contract-update-2026-11-17.zip`. May kasamang `SHA256SUMS`; i-extract sa hiwalay na folder at i-verify bago build. Hindi pa ito compiled o deployed. Ang included lockfiles ay may Anchor libraries 1.2.0, kaya kailangang i-check ang compatibility sa CLI 1.1.2 bago mag-build o gumawa ng IDL.

Ito ang susunod na external step pagkatapos mahanap ang deployment environment at upgrade authority. Kailangan munang ma-build at ma-test ang additive receipt instructions sa local/staging environment, kasama ang pagpapanatili ng existing Election/Position layouts at legacy vote behavior.

Ang pagpapalit ng program code ay hiwalay na blockchain operation. Hindi ito ginagawa ng mga app fixes, at walang deployment command na awtomatikong pinatakbo. I-review muna ang exact program, cluster, wallet public address, build at compatibility tests bago ang anumang aktuwal na upgrade. Kung hindi makuha ang upgrade authority, hindi maaaring gamitin ang ibang wallet bilang kapalit nito para sa parehong program.

Pagkatapos lamang ma-validate ang deployed support, ulitin ang `relay:check`. Dapat mawala ang `DEPLOYED_INSTRUCTION_UNAVAILABLE` at pumasa ang simulation bago ang recovery transaction.

## Step 4: tapusin ang original publishing job

Para sa current election na may `publishingIncomplete: true`, gamitin ang existing **Admin > Blockchain > Resume publishing** pagkatapos pumasa ang compatibility check. Iva-validate ng resume flow ang original election ID at ballot at kukumpletuhin ang relay setup. Hindi ito kapalit na election.

Ang standalone `setup-receipt-relay.js --apply` ay sadyang tumatanggi kapag may unfinished publishing job. Huwag i-clear ang publication flag o palitan ang saved election ID upang lampasan ito.

Kapag natapos ang recovery:

- Dapat may relay account na may tamang program owner, election at fee payer.
- Dapat pumasa ang `npm.cmd --prefix server run diagnose`.
- Dapat manatiling pending ang voting hanggang piliin ng administrator ang **Open voting**.

Ang Open voting API at button ay mayroon nang readiness guard. Kapag nawawala o hindi tugma ang relay, mananatiling blocked ang pagbubukas.

## Step 5: kumpletuhin ang missing emails bago buksan ang registration

Sa **Admin > Registration**:

1. Piliin ang **Close registration** kung bukas ito. Hintaying makumpleto ang publishing job bago email import.
2. Ilagay ang approved specific domain at piliin ang **Save school domain**. Hindi na awtomatikong binubuksan ng Save ang registration.
3. Sa **Complete missing school emails**, piliin ang verified CSV.
4. Piliin ang **Preview school emails**. Tingnan ang dami ng blank emails na pupunan at ang existing matches. Wala pang mase-save sa preview.
5. Piliin ang **Import missing school emails**.
6. Suriin ang missing-email count at student list gamit ang pagination/search.
7. Piliin ang **Open registration** kapag handa na.

Tatanggihan ng import ang duplicate LRNs/emails, maling domain, unknown LRNs, extra identity columns, pagpapalit ng existing email at pagbabago sa completed voter record. Kapag may invalid row, walang partial save. Parehong nire-revalidate ang preview at actual import. May audit entry bawat completed school email.

## Step 6: designated student smoke test

Gamit ang isang authorized test student sa official roll:

1. Buksan ang `/register` at ilagay ang eksaktong identity details at approved school email.
2. Humingi ng OTP at tiyaking dumating sa tamang inbox. Ito ang unang totoong email-delivery check; connection/authentication lang ang na-check sa audit.
3. I-verify ang OTP at itago nang pribado ang voting token. Existing verified students use **Recover a lost token** when appropriate; huwag gumawa ng duplicate identity.
4. Bago actual voting, siguraduhing kumpleto ang relay readiness at alam ng COMELEC kung kailan bubuksan ang election.

Ang vote submission ay actual election action. Gawin ang full cast-and-verify test sa approved staging election bago live voting. Sinusuportahan na ng public receipt verification ang parehong existing 12-character at modern 18-character receipts.

## Verification ng application fixes

- 134/134 backend tests passed, kasama ang new regression tests at alwaysdata startup checks.
- 5/5 frontend unit tests passed at successful production build.
- 15/15 existing real-application browser scenarios passed.
- New browser checks passed para sa pagination, blank-email preview/import, 18-character verification, missing-relay guard, published-field locks at mobile layout.
- Publishing recovery browser regression passed pagkatapos ayusin ang progress polling mock.
- Production smoke check passed, kasama ang SQLite restart persistence at protected secret-file paths.

All mutation tests used disposable databases. No live email import, password reset, domain change, program deployment, relay initialization or vote was performed for these fixes. App code is ready for the operator setup steps; live self-registration and receipt voting still depend on the missing domain/list and deployed program compatibility.
