<p align="center">
  <img src="assets/icon-192.png" width="72" height="72" alt="Lattice app icon">
</p>
<h1 align="center">Lattice</h1>
<p align="center"><strong>Edit JSON like a spreadsheet.</strong></p>
<p align="center">Open a file, edit its values, and review your changes before saving.</p>
<p align="center">
  <a href="https://arsxd.github.io/lattice/"><strong>Open Lattice</strong></a> ·
  <a href="https://github.com/arsxd/lattice/releases/download/v1.0.0-rc.11/Lattice-Offline.html"><strong>Download offline HTML</strong></a> ·
  <a href="https://arsxd.github.io/lattice/site/">Product site</a> ·
  <a href="docs/USER-GUIDE.md">User guide</a>
</p>

![Lattice editing the fictional bookshop. Browse shows document sections, the grid shows books in price order, and a column filter keeps available books in view.](docs/images/table.png)

## Make your first edit

1. [Open Lattice](https://arsxd.github.io/lattice/) and choose **Try sample**, or drop in a JSON file of your own.
2. Double-click a value to edit it. Open **Details** to inspect nested JSON, or switch to **Source** to work with the text.
3. Choose **Review changes** to compare your edits, then **Save** or **Download** an edited copy.

Files are processed in your browser. Lattice requires no account and has no document upload or analytics service.

## What you can do

| In Lattice                | How it helps                                                                                                                                             |
| ------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Edit a table**          | Work with cells, rows and columns. Select ranges, copy/paste, fill down, resize and freeze.                                                              |
| **Find, sort and filter** | Find matching cells and narrow the view with column filters. Sorting leaves the saved JSON order intact.                                                 |
| **Explore nested data**   | Inspect a value in Details, open it as a table, or move between sections with Browse and sheet tabs.                                                     |
| **Work in Source**        | Jump from a cell to its JSON. Scope edits to a selected value, row, sheet or the whole document. Pretty-print, Compact and Minify preserve value tokens. |
| **Review changes**        | Compare the opened or saved version side by side with your draft. Step through edits and restore individual changes.                                     |
| **Keep exact JSON**       | Preserve number spellings such as `9007199254740993`, `1e400` and `-0`. JSON strings, numbers, booleans and absent properties stay distinct.             |

See the [illustrated user guide](docs/USER-GUIDE.md) for the Table, Details, Source and Review workflows. The [example files](examples/README.md) cover orders, settings, mixed values and precision edge cases.

## Run Lattice your way

| Option                | How to start                                                                                                                                                                                             |
| --------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Browser**           | [Open the hosted app](https://arsxd.github.io/lattice/). It follows the verified build on `main`.                                                                                                        |
| **Single HTML file**  | [Download Lattice-Offline.html](https://github.com/arsxd/lattice/releases/download/v1.0.0-rc.11/Lattice-Offline.html) and open it in a desktop browser. It runs without a server or internet connection. |
| **Installed web app** | Open the hosted app and use the browser's install option when available. Let it load online once to cache the app for offline use.                                                                       |

The current downloadable release is [v1.0.0-rc.11](https://github.com/arsxd/lattice/releases/tag/v1.0.0-rc.11), a prerelease. Screenshots show the newer hosted build identified in the [documentation index](docs/README.md). See [release validation](docs/RELEASE-CANDIDATE.md) for the published checksum and remaining hands-on checks.

## Local files, clear limits

- **Saving.** Supported browsers can write to a linked file or let you choose a destination. **Download** exports a copy in other browsers. [Saving, reloading and recovery](docs/USER-GUIDE.md#save-download-and-reload)
- **Recovery.** Optional Local recovery stores unsaved drafts in this browser. It starts off. Turning it off removes stored drafts.
- **Input.** Lattice accepts UTF-8 JSON up to **64 MiB** and **256 nesting levels**. Large or deeply nested inputs can take longer. Tables show 500 rows per page and support up to 200 record fields. [Limits and measurements](docs/PERFORMANCE.md)

## Browser support

The release targets desktop **Chrome and Edge** on macOS and Windows. CI runs headless Chromium workflows on Linux, Windows and macOS. Installed web apps, native file dialogs, assistive technology, and other browsers have separate verification limits. [Browser checks](docs/WINDOWS.md) · [Accessibility](docs/ACCESSIBILITY.md)

## Develop

Use Node.js **24+** to work on Lattice.

```sh
npm ci
npm run web:dev
```

| Command                 | Purpose                                         |
| ----------------------- | ----------------------------------------------- |
| `npm test`              | Unit and document-engine checks                 |
| `npm run test:browser`  | Chromium workflows against a production preview |
| `npm run offline:build` | Standalone `output/Lattice-Offline.html`        |
| `npm run pwa:build`     | Hosted and installable files in `dist/`         |

[Contributing](CONTRIBUTING.md) · [Architecture](docs/WEB.md) · [Changelog](CHANGELOG.md)

## Open source and support

Lattice code uses the [0BSD license](LICENSE). Bundled dependencies keep their own licenses. [Third-party notices](public/third-party-notices.txt)

[Report a bug](https://github.com/arsxd/lattice/issues/new?template=bug_report.md) with the version, build ID and a small fictional example. [Report security issues privately](SECURITY.md).

<a href="https://github.com/arsxd/lattice"><img src="assets/github-mark.svg" width="16" height="16" alt=""> Star on GitHub</a> · <a href="https://buymeacoffee.com/arshaaad"><img src="assets/buy-me-a-coffee.svg" width="16" height="16" alt=""> Support Lattice</a>
