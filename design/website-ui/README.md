# ANHS Vote - actual website UI, not a redesign

This collection replaces the earlier concept in `design/figma/`. The user wants the Figma design to match the existing website: same layout, typography, colors, logos, icons, controls, spacing, and responsive behavior.

Destination: https://www.figma.com/design/J3NhUhWs1zObjBWjOB2yjg/anhsvotingsystem?node-id=0-1

## What to use

- `screens/`: 20 self-contained HTML documents rendered from the real `web/src` React application and its original styles. Text, controls, inline SVG icons, and layout remain DOM elements. Import these documents into Figma as editable Design layers.
- `references/`: screenshots of the original browser rendering, for visual comparison only. Never use a screenshot of the full UI as the delivered frame or its image fill.
- `preview.html`: a gallery linking to each actual HTML screen and reference screenshot.
- `screens.json`: routes, viewport sizes, rendered dimensions, and product font information.
- `validation.json`: comparison of each portable HTML document against its original website rendering.
- `source/`: the unchanged frontend component and stylesheet source used for these exports.
- `assets/`: original logos, source notes, and embedded font files.

All displayed student names, codes, addresses, election counts, and dates are fictional fixture data. No election database, real students, credentials, admin session, wallet, or environment file is exported. Every API request is intercepted inside an isolated browser context; no live vote, token, student, election, or blockchain operation is performed.

## Instructions for the connected Figma assistant

1. Inspect the existing destination file and confirm edit access. Identify the previous concept frames before changing anything; the old concept is no longer the visual reference.
2. Use `screens.json` and open each `screens/*.html` at its recorded viewport width. The two mobile screens use 390 px width; the print screen uses 794 px and print media. Desktop layouts use 1440 px. Preserve each screen's actual content height.
3. Import the actual HTML into separate editable Design frames with `html_to_figma`, or reconstruct semantic layers with `use_figma` from this DOM/CSS and the supplied source. Use the exact website styling. Do not introduce a new hero, dark sidebar, navigation arrangement, chart, or visual treatment unless it exists in the supplied HTML.
4. Preserve native editable text and vector icons. Build related groups as Auto Layout where appropriate without changing their measured positions and sizing. Use the product's actual font family from `screens.json`; do not substitute Arial or Inter for Plus Jakarta Sans. Font binaries are included for reference and local setup where supported.
5. Validate the Figma output visually against `references/*.png`. The PNGs are strictly comparison references, not the deliverable. Assert the actual font family, screen sizes, visible text, and form states before calling a frame complete.
6. Return links to the created or corrected Figma frames. Do not claim the remote file was updated unless the write succeeded.

The local export does not create or verify remote Figma layers. Figma tools and file access must be available in the receiving chat.

## Captured screens

1. Public results
2. Administrator login
3. Administrator dashboard
4. Students
5. Add student dialog
6. CSV upload dialog
7. Candidates and positions (draft)
8. Add candidate dialog
9. Voting tokens (draft)
10. Blockchain setup (draft)
11. On-chain ledger
12. Voter token verification
13. Voter dashboard
14. Voter ballot
15. Ballot review
16. Voting receipt
17. Receipt verification result
18. Printable voting token tickets
19. Mobile voter token verification
20. Mobile ballot

The HTML snapshots are static design captures: buttons do not submit or run the election. Open the actual project to use its live application behavior.

## Reproduce in the original repository

```sh
node design/website-ui/export.cjs
```

Requires the installed web dependencies, Playwright under `.browser-tools/node_modules`, and Microsoft Edge. The exporter starts and stops its own temporary local Vite frontend. It leaves the application source unchanged.
