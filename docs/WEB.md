# Web architecture and verification

Lattice v1.0.0-rc.11 distributes a hosted PWA and a single-file offline HTML. Native apps are not released. Node 24 is for development only; end users need only a supported desktop browser.

## Build and verification

- `npm ci`, `npm test`: engine, state and platform regression checks.
- `npm run test:browser`: Playwright Chromium workflow checks against a dedicated local preview server. CI runs these on Windows, Linux and macOS and gates Pages deployment on all three jobs.
- `npm run offline:build`: builds `output/Lattice-Offline.html`, embedding code, styles, favicon, document/validation workers.
- `npm run pwa:build`: creates `dist` with a manifest, icons and hashed-cache service worker.

The public product site lives at [`/lattice/site/`](https://arsxd.github.io/lattice/site/). Vite copies its static files from `public/site/`, and the PWA build copies three screenshots from `docs/images/`. The editor service worker leaves site requests to the browser. Preview the site after `npm run pwa:build` with `npm run web:preview` and open `/site/`.

GitHub Pages deploys only `main` after verification. Feature-branch workflow dispatch verifies without deployment. Generated output, traces, local fixtures and private development notes are ignored by Git.

## Data and revisions

Each document has its own worker-backed text/AST engine. Mutations and bulk operations guard the canonical revision; numbers and string tokens are retained as text. Source formatting and document operations run in the document worker. Pretty-print applies whitespace edits in one join rather than repeatedly copying the whole document; Compact uses bounded inline candidates and original AST token slices to keep short containers inline without re-serializing values; Minify removes only whitespace outside strings. Source visual wrapping does not mutate text. A mapped CodeMirror decoration and gutter marker track the selected value; whole-draft formatting clears the positional marker. Review validation uses a separate worker. Its baseline is read-only, current pane editable; per-hunk restore changes only the draft. Strict review Apply validates again in the canonical worker and creates one undoable document commit. Source can still represent invalid repair drafts. LF/CRLF replacement and cross-pane restoration use CodeMirror Text to avoid doubled carriage returns.

Reload retains the nearest available nested location, remaps query columns by name and role, locates the previous row once after filtering/sorting, and restores its page/active cell and compatible scroll position. Deleted cells clear selection. Multi-cell ranges collapse to the active cell. Expanded Browse nodes refresh against the new document revision. Array paths are positional; no heuristic record identity is invented. Reload resets undo/navigation history.

## Local persistence and file access

Browser file handles provide Save when supported and authorized. Save checks decoded disk contents against the baseline before writing and confirms success only after stream closure. This is conflict detection, not an exclusive lock; external races remain possible. Other browsers use file input and Download, retaining dirty state because downloading is not confirmed disk saving. Browser handles do not reveal absolute paths.

Picker hints and layout preferences are optional metadata. JSON recovery is separate and OFF by default. Enabling **Local recovery** stores raw unsaved name/text records in IndexedDB after a two-second debounce. Per-window UUID keys and held Web Locks prevent overwriting or recovering a live window. Startup restore checkpoints the adopted workspace before deleting older records. Disable clears recovery data; save/close removes clean documents from subsequent snapshots. Invalid source/review drafts can be recovered. The original comparison baseline is not stored, so Review is unavailable for recovered drafts until a confirmed save establishes a new baseline. Uncommitted cell input, undo history and file handles are not recovered. Quota, unsupported APIs or damaged records produce visible errors and retain previous valid snapshots where possible. Recovery is not a crash-proof disk save.

## Installation, updates and privacy

[Hosted app](https://arsxd.github.io/lattice/) installation uses the browser's own prompt/menu. Welcome guidance is dismissible and stays out of the editor toolbar. A waiting service worker exposes **Update available** in the existing status area. In builds with **Update now**, close the documents in the window you want to update, then choose **Update now**. That window reloads when the waiting worker takes control. Other open windows retain their editing sessions. For older builds, save and close every Lattice tab and installed-app window before reopening. To confirm an update applied, hover the version in the status bar: its tooltip shows the build id (the commit), which changes even when the version label does not. Hourly/visibility update checks carry no document content.

The service worker caches application assets, not JSON files. Once successfully cached, the shell works offline. JSON recovery, if explicitly enabled, is local IndexedDB storage independent of that asset cache. The standalone HTML has no manifest, does not register a service worker and shows no install/update guidance, even when served over HTTP. No document-upload endpoint or analytics integration is implemented. See [browser checks on Windows](WINDOWS.md) for manual verification.

## Rendering and freeze limits

Find uses escaped literal matching with optional case sensitivity and Unicode-aware whole-word boundaries. Result counts and navigation refer to matching cells after filtering/sorting; Find searches complete nested values when the display preview misses a match. The table can show a snippet around a match beyond the preview. Sort/filter state remains view-only.

The table uses 500-row pages and virtualized columns/rows. Frozen columns use the grid's native support. Frozen rows use the public editable Row renderer with measured cumulative heights and bounded page rendering: at most 10,000 cells including the gutter, at most 40% viewport height. Larger pages retain virtualization and column freezing. Resizing/wrapping can pause unsafe freezes; no fixed-height row offsets or private grid internals are used.

Details tables cap 20 rows, 10 columns, 100 cells, 32,768 source characters and 12 AST levels. The scroll region is at most 288px high; headers stay single-line and values at most three lines. The Details JSON preview is syntax-coloured with an 8,192-character cap and a 168 px scroll area. Grid previews are bounded by a page budget, with a 4,096-character maximum in wrap mode. Oversized value-bar previews are read-only. Nested cells usually wrap to five automatic lines, with extra room on small tables. Manual resizing can reveal more of the loaded preview. Exact JSON notation distinguishes text from other types in the value bar. Exact Source/Copy JSON remain available. These bounds do not guarantee every accepted 64 MiB file will feel equally responsive.

## Verification boundaries

Unit tests cover revision/atomicity, exact numeric tokens, CRLF, partial drafts, reload remapping, freeze geometry, recovery ownership/storage errors and update lifecycle. Browser tests cover actual input, selection, draft validation/restore, tab continuity, frozen scrolling, recovery after refresh, offline startup and a real waiting worker. GitHub-hosted Windows automation does not verify every browser permission or native file-picker interaction. The standalone HTML is also smoke-tested from a file: URL in local Chromium. File-picker permission and installation behavior still need checks in the target browser.

## Accurate review matching

Review uses pinned jsdiff 9.0.0 line matching before character matching within changed runs. This avoids CodeMirror's scan-limit fallback that could mark a megabyte of unchanged lines as replaced after a few distant edits. Comparison has a 200ms matching budget, 20,000 line-edit bound and 4,000 character-edit bound per changed run. An exhausted budget returns an explicit incomplete result; the view pauses highlighting and per-hunk restore, rather than claiming no changes or showing an approximate replacement. Validation remains worker-based and automatic, with only blocking errors visible below the editors. Keyboard history is retained; the toolbar contains navigation, unchanged-line toggle and conditional Apply/Discard actions.
