# Changelog

## 1.0.0 — unreleased

Summary of everything since the first public preview. This entry becomes the 1.0.0 release notes when the stable release is published; until then the release-candidate entries below are the record.

- **Edit JSON as a spreadsheet.** Inline cell editing with Excel-style keys, ranges, copy/paste, fill down, add/duplicate/delete rows and columns, and one undo history per document.
- **Sort, filter and Find** without changing the saved order, including column value filters, case and whole-word matching, and result navigation.
- **Nested data.** Bounded inline previews, a contents table in Details, a browse tree, document tabs and back/forward navigation.
- **Exact data.** Edits patch the source text. Large numbers, string escapes, key order, BOM and line endings are preserved, and absent, `null`, empty and zero values stay distinct.
- **Source and Review.** A scoped Source editor with live syntax hints, Pretty-print, Compact and Minify, and an editable side-by-side Review diff with per-change restore.
- **Safe saving.** Linked-file Save refuses to overwrite external changes, a cancelled Save as keeps your edits, and opt-in local recovery restores unsaved drafts.
- **Three ways to run it.** A hosted PWA, an installable offline app, and a single `Lattice-Offline.html`. No upload endpoint or analytics integration is implemented.
- **Accessible, themed UI.** Light and dark themes, keyboard operation, labelled controls and reduced-motion support. Automated checks pass; hands-on screen-reader and zoom checks are tracked in the release checklist.
- **Project health.** 0BSD license with third-party notices, protected main with Windows, Linux and macOS checks, lint checks for React hooks and accessibility, and a [security policy](SECURITY.md).
- **Not in 1.0.** Formulas, charts, JSON Schema validation, and Excel/CSV import.

### Hosted changes since rc.11

- Add Source folding, Find and Replace, and more precise syntax diagnostics. Keep each sheet's sort and filters when switching views.
- Compare JSON in Review with formatting ignored by default. Switch to exact text to edit or restore changes.
- Review file changes before reloading. Preview a suggested merge for separate edits or resolve overlapping changes in an editable comparison.
- Delete selected rows in one undoable action. Improve row insertion, keyboard copy, and wrapping around nested values.

- When editing a long cell, the inline editor scrolls to the caret at the end of the value.
- Drag a selected cell's corner down to copy its value in one undoable step.
- Close Details using the toolbar toggle on narrow screens as well.

- Publish the [Lattice product site](https://arsxd.github.io/lattice/site/) with real Table, Source and Review previews. Refresh the user guide and public screenshots.

- Give **Open JSON file…** a dedicated position on the home screen. Place the drop hint below it and explain Save or Download in the toolbar.
- Add **Open row as table** and a compact, syntax-coloured JSON preview in Details. Account for the table-opening icon when sizing columns.
- Select and resize multiple rows or columns together. Add sheets from the bottom tab strip and navigate overflowing document tabs with scroll buttons.
- Reveal shortcuts for Browse, Details, Source, Review, Reload file and wrapping with Alt or Option.
- Refresh Browse after reload, show when Find filters rows, and clarify the available update and save actions.

## 1.0.0-rc.11 — 2026-11-25

Stabilisation release. No new features.

- Opening a cell for editing and leaving it unchanged no longer rewrites the value, so resizing a multiline cell is not a change.
- Errors explain themselves: an invalid in-cell edit shows a popup next to the cell, and the value-bar error clears once the draft matches the stored value or is fixed. Unsaved invalid drafts are never discarded silently.
- Review changes compares large documents with scattered edits completely, so changes are highlighted instead of hitting the accuracy budget.
- Find searches whole nested values, shows a snippet around hidden matches, keeps its field still while you type, and has a visible themed clear button.
- Large files: clicking a cell with Find active, refreshing results and moving to the next result are several times faster (25 MB file, engine time: click 1149 to 15 ms, next result 2268 to 42 ms). A clicked cell stays selected on its row while results refresh.
- Row numbers start at 1. Reload file keeps the current view. Header names appear in the value bar. Wrap text grows rows.
- Nested value previews are coloured like Source.
- One corner radius, popup row height and disabled opacity across the app. Context and column menus open in predictable places.
- Friendly messages when a file was renamed, moved or locked. The update dialog explains stuck updates, and the version tooltip shows a build id.
- The app starts in the light theme unless you chose another. A selected column header looks selected including its arrow. Details shows only in Table view.

## 1.0.0-rc.10 — 2026-11-23

- Rename the toolbar action to **Reload file** (it re-reads the file on disk; “Source” already names the JSON text view) and label the home footer link **Source code**.
- Keep **Review changes** in the same place in Table, Source and Review views by reserving the Details slot.
- Tell new users they can drop a JSON file anywhere on the home page, and quiet the install message there.
- Show **Add row** and **Add column** in the main text colour; toggles such as Wrap text stay muted.
- Resolve every lint warning and fail CI on new ones. Grid cell handlers (Save, commit, cancel, open, resize row) are now called through a ref so they always use current state.
- Add a security policy (`SECURITY.md`, private vulnerability reporting) and a browser-support table to the README.

## 1.0.0-rc.9 — 2026-11-23

- Open column menus without re-sorting the table first, so a following sort starts sooner on large tables (about 880 ms to 650 ms when re-sorting a 25 MiB file on the measured machine).
- Remove unused desktop (Tauri) code and its dependency from the web app.
- Add oxlint checks for React hooks and accessibility to CI.
- Re-measure browser performance for rc.9 and fix the benchmark script for the current grid; slow steps are now timed per frame.
- Use neutral fictional names in test fixtures.

## 1.0.0-rc.8 — 2026-11-21

- Add undoable Compact Source formatting: keep short containers inline, pack long primitive lists across lines, and preserve exact numeric/string tokens.
- Pair JSON quotes, braces and brackets in Source with the standard CodeMirror extension; ordinary cell editing remains literal.
- Group the formatting buttons with concise hover/focus explanations and no visible title.
- Replay the selected-cell arrival highlight even when the target is already visible.
- Keep focused editor Undo/Redo separate from document history so formatting drafts are not unexpectedly reloaded.
- Soften context-menu and column-menu shadows.

## 1.0.0-rc.7 — 2026-11-20

- Correct document-tab ownership so close controls stay separate from the tablist while retaining arrow-key switching.
- Include visible labels in accessible names for project links, Details and column headers.
- Make the saved Review source keyboard-focusable and explicitly read-only; keep draft focus available during validation.
- Add focused accessibility and keyboard regressions and record local audit coverage and remaining manual checks.

## 1.0.0-rc.6 — 2026-11-20

- Show live Source syntax squiggles after a typing pause, with wider unfinished-string ranges and small error gutter markers. Hover the underline, gutter dot or line number for a consistent explanation. Checks run in a cancellable worker; Apply still validates before committing.
- Add brief menu/dialog entrances and control colour transitions, respecting Reduce Motion without animating the grid or editor.

## 1.0.0-rc.5 — 2026-11-20

- Use neutral charcoal surfaces and clearer headers and menus in dark mode. Source and Review syntax colours follow theme changes without replacing drafts.
- Remove the absent-property cell fill; explain missing properties through hover hints and an italic editable value-bar prompt.
- Use the light workspace screenshot in the README.

## 1.0.0-rc.4 — 2026-11-20

- Add undoable Pretty-print and Minify source actions in a worker, visual line wrapping, and a selected-cell locator with an exact-range underline and persistent gutter bar.
- Show bounded inline JSON previews for nested values, expandable value-bar contents and explicit string notation; preserve missing properties and empty strings during editing and paste.
- Add Find result counts, navigation, case and whole-word matching; group active sort/filter controls with clear actions and use a funnel icon for filtered columns.
- Improve picker/worker error handling, source-return selection, file-drop feedback, shared theme/navigation controls and filename information with a copy action.
- Clarify recovered-draft comparison limits and diff navigation/restoration; add Source, Star and Support links to the home footer.

- Keep the active Table/Source view at full contrast instead of styling it as unavailable.

- Clear selection when clicking unused sheet space, committing valid edits first and preserving invalid drafts for correction.

- Refine the regular workspace with matching pane icons, shared header chevrons and a visibly editable value bar.
- Contain file-drop feedback and clear abandoned drag state.
- Validate source drafts on Apply instead of interrupting typing; simplify error details and remove the redundant file-opening action.
- Distinguish direct linked-file Reload from reselecting a file.
- Grouped and merged nested sheets remain experimental and are excluded from this change.

## 1.0.0-rc.3 — 2026-11-17

- Show the app version on the welcome screen and status bar.
- Explain empty or invalid JSON in plain language, with parser details available on demand.
- Open dropped JSON files in separate tabs, with bounded batch sizes and shared UTF-8 checks. Preserve source typing while files are prepared.
- Allow Details to expand to half the window width.
- Hide generated array indices by default while preserving real data fields; expose original positions in Details and through an optional context-menu column. Open records through **Open row**. Sorting, filtering and range edits retain original JSON paths.
- This remains a release candidate. Grouped child-row layouts are excluded; manual stable-release gates remain pending.

## 1.0.0-rc.2 — 2026-11-16

- Removed forced viewport filling for small tables. Property values, primitive-array values, single-field records and scalar tables now start with bounded content widths, keeping numeric values near their keys. Manual column resizing remains available.
- Prevented cached resized widths from carrying across unrelated tables/documents while retaining each table’s own manual width.
- Added wide-window and manual-resize regression coverage. This remains a release candidate; manual stable-release gates are still pending.

## 1.0.0-rc.1 — 2026-11-16

- Began a release-candidate validation round; this is not a stable release. No new editor features.
- Applied 0BSD to project code, as requested; bundled dependencies retain their existing terms. Generate complete notices for all production dependencies and include project/dependency licenses in the standalone and hosted apps.
- Added exact-byte offline export/reopen and linked-Save contract tests for cancellation, failed writes and external conflicts. Native browser permissions remain manual checks.
- Added macOS Chromium to Windows/Linux CI, production advisory checks, notice drift detection and release SHA-256 checksums.
- Synchronized the offline homepage copy with the hosted app and documented the remaining stable-release gates.

## 0.1.10 — 2026-11-13

- Filled the Details contents table across wide panes, removing the empty strip inside its right border. Narrow panes retain minimum column widths and horizontal scrolling.

## 0.1.9 — 2026-11-13

- Prevented sorting/filter changes during the final refresh of a cell edit, keeping indicators consistent with the displayed data.
- Fixed keyboard activation of header filters and restored focus to their button on Escape.
- Kept all file/theme toolbar controls visible at the supported 720-pixel minimum width.
- Added a reproducible production-browser benchmark, measured 1/5/25 MiB workflows, keyboard regressions and explicit accessibility verification limits.

## 0.1.8 — 2026-11-13

- Source opens the current table by default, with a Whole document switch. Scoped edits preserve sibling data and complete recovery drafts.
- Compact array editing, consistent text selection, longer bounded selected-value previews and a three-line value bar.
- Content-based default column widths, reserved filter space and complete header selection. Header/range selections show a range summary in Details.
- Freeze actions follow selected row/column headers, and Close review returns to the previous view with draft safeguards.
- Refreshed start screen, GitHub link, concise public documentation and real sample screenshots.

## 0.1.7 — 2026-11-13

- Fixed false diff highlights after distant edits with bounded line-first matching and exact changed-text spans. Unchanged lines remain neutral.
- Simplified Review to one toolbar, compact restore arrows, automatic background validation and error-only feedback below the editors. Draft undo/redo shortcuts remain available.

- Unified full-column header highlighting and removed the repeated Browse filename. Browser filename tooltips explain that full disk paths are unavailable.

## 0.1.6 — 2026-11-13

- Editable validated Review with draft undo/redo, per-region Restore and strict atomic Apply; LF/CRLF-safe synchronization and tab continuity.
- Reload preserves compatible query, page, active cell and scroll, with removed-field safeguards.
- Measured-height frozen rows and native frozen columns with explicit rendering/viewport bounds.
- Opt-in per-window IndexedDB recovery with Web Locks, durable adoption and incomplete-draft recovery.
- Passive PWA update-ready status; no forced reload.
- Windows/Linux Chromium browser checks gate deployment; updated offline download and verification guide.

- Fixed squeezed Details tables with readable column widths, single-line headers, three-line value previews and bounded internal scrolling.

- Aligned document tabs with the table beside Browse and moved table/selection counts into the status bar, keeping action buttons together.

- Unified cell/row/column selection, Shift/additive header selection, full filtered-column copy and cross-page atomic paste with explicit limits.
- Distinguished generated mixed-value columns from real properties to prevent accidental structural edits.
- Container names open tables with double-click/Enter; F2 renames keys.
- Resizable Browse/Details panes, Browse above the sidebar, bounded wrapping of long column titles and consolidated bottom controls.
- Small record tables in Details and compact lossless array previews; large/deep previews stay bounded.
- In-place delayed busy ring, compact reload toast and consistent navigation buttons.

- Fixed heavy UI work when selecting large nested values: container summaries in the value bar, bounded Details JSON previews, and duplicate selection-read suppression.
- Oversized scalar value-bar previews are read-only; full-value Copy JSON and Source remain available.

- Moved Find to the bottom-right beside wrapping and pagination; typing remains editable while search results refresh.

- Unified home, Back/Forward and sidebar disclosure icons with consistent SVG strokes and alignment.

- Consolidated table search, counts, sort/filter status and Add actions into one control line.
- Wrapping grows rows according to their visible text and column widths, keeping short rows compact.

- Context-menu Copy/Paste with platform shortcut hints and permission-error recovery.
- Keyboard movement updates clipboard selection; right-click preserves an existing range or targets the clicked cell.
- Context-menu positioning and keyboard navigation improved; exact scalar-root copy fixed.

- Per-document Back/Forward table navigation with search/sort/filter history.
- Lazy expandable document sidebar with current-location highlighting and stable sibling branches.
- Larger root navigation target and visible document filename.

- Optional text wrapping in the table footer, with compact defaults and draggable/resettable row heights.
- Multiline inline string editing with Alt+Enter; Enter/Tab commit and Escape cancels.

- Blank grid presentation for empty strings/collections, null and absent fields; exact states remain visible in Details.
- Short object summaries in cells and bounded contents previews in Details, preserving exact numeric tokens.
- Restore active cell focus when returning from Source; clear it after applying structural source edits.

- Installable GitHub Pages web app with offline application caching; single-file download retained.
- Reload retains nested location and compatible sorting/filtering, with progress and success feedback.
- Details toggle state and placement, readable Index width, active value-filter summary and clearer file-access errors.
- Diff navigation selects changed ranges with a change counter; unchanged lines can be collapsed again.
- Removed column-source action; selected-cell source navigation remains.

## 0.1.5 — 2026-11-11 (web development preview)

- Replaced work-specific demo themes with a fictional bookshop catalogue, store orders and application settings.
- Added downloadable generic examples, value-shape fixtures, before/after review pair and screenshot recipes.
- Bundled demo now opens the books sheet from the canonical example JSON.
- 79 automated tests pass, including example validity and exact numeric token preservation.

## 0.1.4 — 2026-11-11 (web development preview)

- Web-only release line on main; native desktop and experimental work retained on dev.
- Removed freeze controls from the release UI after reported problems.
- Details is shown only in Table mode.
- Expanded the synthetic sample workspace for real feature exploration and screenshots.
- Removed internal handoffs, AI notes and historical planning files from current public branch contents.
- Web-only build workflow; generated native installers are not part of this release.

## Earlier previews

0.1.0–0.1.3 introduced the worker-backed JSON engine, document tabs, spreadsheet editing, sorting/filtering, source review, browser file access, and experimental native/freeze functionality. Earlier previews remain historical; use the current release for the supported web feature set.
