# Chapter 2 manuscript files

The latest copies are `Chapter_2_Methodology_Revised.docx` and `Chapter_2_Methodology_Revised.pdf`. `Revised_DFD_and_Use_Cases.pdf` contains only the eight revised diagram views. The Level 1 DFD uses four process views (Figures 2.5a–2.5d), with separate labeled arrows for inputs and outputs. The use case diagram uses four actor views (Figures 2.6a–2.6d), with direct association lines and matching UC identifiers. Repeated data-store or use-case identifiers refer to the same elements across views. The original Word file was open during revision, so the revised chapter was saved separately.

Scope: Software Development Model (including system flowcharts, data flow diagrams, use case diagram, entity relationship diagram, and Gantt chart), Software, and Hardware, as requested.

The manuscript follows the supplied CITEC 2026 template: Chapter 2 is Methodology. The Word and PDF copies use letter paper, Bookman Old Style 12-point body text, and margins of 1.5 inches on the left and 1 inch on the other sides. Diagrams use smaller labels for readability. Page numbering starts at 1 in this standalone chapter and must be continued when merged into the full manuscript.

Before final submission:

- Confirm the proposed iterative and incremental development model against the methodology approved by your adviser. The repository establishes system behavior, not the historical research process.
- Replace the relative 12-week Gantt schedule with actual approved dates. It is a proposed plan, not a claim about completed work.
- Hardware specifications were read from the current workstation. Confirm that it is the machine used for development. No storage capacity, phone model, printer ownership, or network speed was inferred.
- Add the correct degree/program logo to the header; none was supplied. The ANHS school seal is not a substitute for the university program logo.
- Verify dependency versions against the lockfiles used for the final build; package.json ranges are identified as declarations, not installed versions.

Implementation evidence inspected: README.md; server/src/db.js; server/src/voter-sessions.js; server/src/routes/admin.js; server/src/routes/voter.js; server/src/routes/public.js; server/src/routes/blockchain.js; server/src/routes/ledger.js; server/src/chain.js; web/src/App.jsx; server/package.json; web/package.json; chain/programs/voting-system/src/lib.rs; chain/programs/voting-system/Cargo.toml; docs/STUDENT_CSV.md. No production database, wallet, or environment secrets were needed.

The ERD distinguishes actual SQLite foreign keys from the application-derived token-to-receipt association. There is no fabricated local elections table. Public receipt lookup is described separately from blockchain confirmation, and public blockchain instructions are not described as anonymous ballots.

References supporting the development model and Devnet descriptions are supplied in a separate references file, so they can be merged into the manuscript's overall APA reference list.
