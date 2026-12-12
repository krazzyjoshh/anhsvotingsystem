# ANHS Vote - Figma design handoff

**Superseded:** this is the earlier concept, not a capture of the website UI. Use the newer `ANHS-Actual-Website-UI.zip` package for a design that matches the running React frontend.

Destination: https://www.figma.com/design/J3NhUhWs1zObjBWjOB2yjg/anhsvotingsystem?node-id=0-1

This portable package contains the 20 prepared screens for the ANHS voting system. It contains design samples only, not the running application or real election records.

## Contents

- `screens/`: 20 individual SVG screens at their original dimensions.
- `screens.json`: screen names, dimensions, routes, and behavior notes.
- `design-tokens.json`: colors, type sizes, spacing, and radii.
- `assets/branding/`: original school logos and their source notes. The SVG screens also embed the logos, so they do not depend on the local repository or network URLs.
- `preview.html`: open locally in a browser for the design gallery.
- `ANHS-Vote-overview.svg`: a scaled contact sheet.
- `ANHS-Vote-Figma-import.svg`: all 20 screens on one canvas at original dimensions.
- `figma-import-preview.png`: a raster preview of the complete collection.

## Request for the Figma assistant

Create editable Design layers in the existing destination file, with one separately named frame per screen in `screens/`. Keep desktop screens at 1440 px width, mobile screens at 390 px width, and the print screen at 794 x 1123 px. Preserve the existing remote file contents and place the collection in a clear area.

Inspect the destination file and confirm edit access before writing. Review the supplied previews and `screens.json`. The SVG sources provide vector artwork; a direct SVG import does not automatically create native Figma components, editable text nodes, Auto Layout, or prototype connections. Inspect what the importer produced and recreate these native features where needed rather than claiming they exist automatically. Confirm the number of created frames and provide links to the completed Figma nodes.

No remote Figma upload is claimed by this package.

## Screen groups

1. Public closed-election results
2. Public voting-open page, with candidate vote counts hidden
3. Voter token verification
4. Voter welcome
5. Voter ballot
6. Ballot review
7. Voting receipt
8. Receipt verification
9. Admin login
10. Admin dashboard
11. Student directory
12. Draft candidates and positions
13. Draft voting tokens
14. Draft blockchain setup
15. On-chain ledger
16. Printable token tickets
17. Mobile token verification
18. Mobile ballot
19. Confirmation dialogs and feedback states
20. Design foundations

## Existing system behavior

- The public page hides candidate vote counts until voting closes.
- A voter chooses one candidate or explicitly abstains for each position.
- Review and final confirmation precede submission; the vote cannot be edited afterward.
- An all-abstain submission generates a system receipt but no blockchain transaction.
- Finding a receipt does not independently confirm a blockchain transaction.
- The voting implementation is not anonymous; retain the relevant transaction privacy information.
- Publishing locks election information, candidate and position setup, and token generation.
- Election status advances Pending -> Open -> Closed; a closed election cannot reopen.
- Displayed schedule dates do not automatically open or close voting.
- All names, identifiers, codes, dates, balances, and election counts in these designs are fictional samples.
