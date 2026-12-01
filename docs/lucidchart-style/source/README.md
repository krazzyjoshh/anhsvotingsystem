# Rebuilding the diagram package

From the repository root, install the documentation-only tools in a separate directory, then supply that directory to both scripts:

```powershell
npm.cmd install --prefix "$env:TEMP/anhs-lucidchart-tools" --no-audit --no-fund @resvg/resvg-js playwright-core docx
node docs/lucidchart-style/source/build.cjs "$env:TEMP/anhs-lucidchart-tools"
node docs/lucidchart-style/source/report.cjs "$env:TEMP/anhs-lucidchart-tools"
```

The report script uses the installed Google Chrome executable at `C:/Program Files/Google/Chrome/Application/chrome.exe`; adjust its path on another workstation. The generator uses the supplied SQL snapshot in an in-memory SQLite database, not the live application database. The scripts produce 19 SVG/PNG diagram pairs, previews, a relative-week schedule CSV, a manifest, layout validation results, and HTML, Markdown, PDF and Word reports.

The model and schedule are proposed planning artifacts. Hardware and installed-tool observations reflect 24 November 2026 and should be rechecked when moving this report to a different computer. Package versions should be reconciled with lockfiles when dependencies change. The images use Lucidchart-style diagram conventions; they were generated locally and are not native Lucidchart documents. SVG copies are editable vectors; PNG copies are raster images.
