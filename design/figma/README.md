# ANHS Vote design collection

**Superseded:** this folder is an earlier design concept and does not match the actual website. For the user's requested website-matching design, use `design/website-ui/README.md`, `design/website-ui/screens/`, and the new actual-website package instead.

Open `preview.html` in a browser to review the 20 static design screens. Open `ANHS-Vote-overview.svg` for a contact sheet. Individual SVG files are in `screens/`.

## Import all 20 screens into the supplied Figma file

Destination: [anhsvotingsystem](https://www.figma.com/design/J3NhUhWs1zObjBWjOB2yjg/anhsvotingsystem?node-id=0-1).

Open that file in Figma Design, then drag `ANHS-Vote-Figma-import.svg` from File Explorer onto an empty area of its canvas. This single file arranges all 20 screens at their original sizes, including the 1440 px desktop and 390 px mobile layouts. Use the Layers panel to select the imported screen groups; ungroup the outer collection if needed. The existing smaller `ANHS-Vote-overview.svg` is only a contact sheet.

The import contains vector artwork and embedded logos. It does not automatically create native Figma components, Auto Layout, or prototype links. After import, inspect text and images in Figma and create native frames from the individual screen groups as needed.

The plugin installation was confirmed, but no Figma editing tools are exposed in the current assistant session. The remote file has not been edited or uploaded to. `figma-destination.json` records the requested destination and the pending upload status.

These assets are design proposals based on the active React frontend in `web/src/`. They are not a native `.fig` document, a connected Figma project, or an interactive prototype. All names, identifiers, codes, counts, and dates are fictional examples. Existing school branding is embedded from `web/public/branding/`; see that directory's `SOURCES.md` for provenance.

## Import into Figma

1. Open Figma and create a blank **Design** file.
2. Open this project's `design/figma/screens/` folder in File Explorer.
3. Drag the SVG screens onto the Figma design canvas. Start with `10-admin-dashboard.svg` or `03-voter-token.svg` to review a screen at full size.
4. Keep desktop screens at their original 1440 px width and mobile screens at 390 px. The print layout is an A4-proportioned 794 × 1123 px design.
5. Name and arrange the imported groups using `screens.json`. The imported artwork contains vector shapes, text, and embedded school logos. Inspect the result after import because the importer may handle text and grouping differently from a browser.
6. Create native Figma frames, reusable components, variants, Auto Layout, and prototype connections as needed. SVG import does not create these Figma features automatically.

For a smaller overview in one import, use `ANHS-Vote-overview.svg`. For detailed editing, use the individual screen files, which preserve their original size.

## Connect the conversation to Figma

In ChatGPT's plugin directory, search for **Figma**, install it, and follow its account connection prompts. Start a new chat after installation so its capabilities load. Ask to continue the ANHS Vote design using the assets in this folder. A Figma connection has not been confirmed for this collection.

Official plugin setup guide: https://learn.chatgpt.com/docs/plugins#install-and-use-a-plugin

## Screen inventory

| Files | Content | Existing route |
| --- | --- | --- |
| 01–02 | Public results: closed and open/hidden-count variants | `/` |
| 03–07 | Token login, welcome, ballot, review, receipt | `/vote`, `/vote/dashboard`, `/vote/ballot`, `/vote/review`, `/vote/receipt` |
| 08 | Public receipt lookup and sample result | `/verify` |
| 09 | Admin login | `/admin/login` |
| 10 | Admin election dashboard | `/admin` |
| 11 | Student directory | `/admin/students` |
| 12 | Draft candidates and positions | `/admin/candidates` |
| 13 | Draft token generation and directory | `/admin/tokens` |
| 14 | Draft election information and publishing | `/admin/blockchain` |
| 15 | On-chain ledger and receipts | `/admin/ledger` |
| 16 | Printable voting token tickets | `/admin/tokens/print` |
| 17–18 | Mobile token login and ballot | `/vote`, `/vote/ballot` |
| 19 | Confirmation, error, recovery, and empty states | Supporting patterns |
| 20 | Colors, type, spacing, controls, and selection | Foundations |

## Suggested prototype flow

- Voter: 02 → 03 → 04 → 05 (repeat for each position) → 06 → final confirmation on 19 → 07 → 08.
- Admin: 09 → 10 → Students / Candidates / Tokens / Blockchain / Ledger through the sidebar.
- Preparation: add/import students → configure positions and candidates → generate tokens → publish the election → open voting. Publishing locks the ballot, election information, and token generation.
- Mobile: 17 → 18, followed by mobile adaptations of review and receipt. Those additional mobile layouts are not included in this version.

## Behavior notes

- Public candidate vote counts stay hidden until the election closes. Administrator reports can show the on-chain counts while voting is open.
- Voters choose one candidate or explicitly abstain for each position before reviewing their ballot.
- All-abstain submissions count toward turnout and generate a system receipt but have no blockchain transaction. Show that explanation instead of an Explorer button for that receipt state.
- Finding a receipt in the system does not independently confirm the blockchain transaction. Explorer checks are separate.
- The existing voting implementation is not anonymous. Keep the relevant transaction privacy information in the receipt and ledger experiences.
- Election status advances Pending → Open → Closed; a closed election cannot reopen. Starting a new election archives the previous one.
- Dates are display information; opening and closing voting remain explicit administrator actions.
- During an incomplete submission, preserve the chosen selections and locked state and provide a retry action.
- Example candidate counts exclude abstentions. Example turnout uses 900 completed submissions out of 1,200 active students.
- Dense screen compositions are visual references. Their design does not add backend features or change the application.

## Rebuild

From the repository root:

```sh
node design/figma/generate.cjs
```

The generator uses only Node.js built-ins. `design-tokens.json` contains the palette, type scale, and layout dimensions. It does not read server secrets, student records, or the election database.
