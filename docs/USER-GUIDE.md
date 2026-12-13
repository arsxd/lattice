# Using Lattice

[Open the app](https://arsxd.github.io/lattice/) · [Download rc.11 HTML](https://github.com/arsxd/lattice/releases/download/v1.0.0-rc.11/Lattice-Offline.html) · [Documentation](README.md)

## Open your first document

Choose **Open JSON file…**, drop a file anywhere on the home screen, or choose **Try sample** to open the fictional bookshop. The downloaded HTML opens directly in a desktop browser.

On the sample’s **books** sheet, double-click a price, change it and press **Enter**. Choose **Review changes** to see the edit, then close Review and use **Save** or **Download**.

![Lattice home screen showing Open JSON file, the drop hint, New document, Try sample and local recovery](images/home.png)

Each file opens in a document tab with its own worker and undo history. A drop can contain up to eight files totalling 64 MiB. Finish an active cell edit before dropping more files. Invalid or empty JSON opens in Source with an explanation; the original text is retained for repair.

The bottom tabs expose document sections. Choose **+** at the end of the sheet tabs to add and open an empty table alongside the existing sheets. Object documents ask for a name. In a root array, the new sheet uses the next index. **Browse** shows the structure; breadcrumbs, Back, Forward and Home navigate it. Objects and arrays can open as separate tables. Duplicate object keys are rejected.

## Edit cells and keys

Click once to select, then type to replace the value. Double-click a value or press **F2** to edit from the end. **Enter** commits and moves down; **Shift+Enter** moves up. **Tab** moves right and **Shift+Tab** left. **Escape** cancels. Clicking away applies valid cell/value-bar input; invalid input stays available for correction.

The value bar edits the selected value directly. Its chevron expands long values. **Open as table** opens a selected object or array in the grid. In the value bar, **Enter** applies, **Shift+Enter** inserts a line break, and **Escape** cancels.

| Input or state                           | Meaning                                             |
| ---------------------------------------- | --------------------------------------------------- |
| `0` in the value bar                     | A JSON number                                       |
| `"0"` in the value bar                   | A JSON string                                       |
| `""` entered in a cell                   | Empty text                                          |
| A blank cell with a Property absent hint | The property is absent; it remains editable         |
| A blank cell for an existing value       | Inspect Details to distinguish empty text from null |

The grid colors boolean values and uses quotes for text that looks like a JSON number, boolean, null, or empty container, such as `"334"`, `"true"`, `"null"`, `"{}"`, or `"[]"`. Empty objects and arrays appear as `{}` and `[]`. Existing values retain their type. A consistent column type guides entry into missing/null cells; otherwise these default to text. Use **Change type…** in Details to make an explicit type change. Merely opening and finishing an untouched missing cell does not create a property.

Object Key cells can be renamed; generated array indices are read-only. A key selection shows the key in the value bar. Add row creates a blank record using the existing fields; Add column asks for a property name and brings the new column into view. Right-click for relative row insertion, duplication and removal. Column rename/delete affects the full object-row table and checks name collisions.

## Read nested values

Nested cells show a compact preview. Select a container cell and choose **Open as table** in the value bar, or Ctrl/Cmd-click the cell. Select one row containing an object or array and choose **Open row as table**. Both actions take you to the nested data so you can work with it in the grid.

Open **Details** to inspect the path, JSON type and a compact contents table. Expand **JSON preview** when available to see formatted JSON in a short scroll area. **Copy JSON** copies the full value.

![Details pane showing a book's nested object as a contents table and a syntax-coloured JSON preview](images/details.png)

**Wrap text** expands overflowing rows. The usual automatic limits are five lines for nested previews and three for ordinary values. Small tables can use more of the available height. Drag a row edge to reveal more of the loaded preview. An ellipsis indicates that more text is available.

Grid previews are bounded. Wrapped previews use up to 4,096 characters, subject to a shared page budget. The value bar uses a read-only preview for oversized values. The Details JSON preview stops at 8,192 characters. Source and **Copy JSON** provide complete values.

## Select, copy and paste

Select a cell, drag a range, or extend with Shift+click / Shift+arrows. Column letters/titles select across **all matching rows**, including other pages. Row numbers select rows; the corner selects the table. Ctrl/Cmd-click adds or removes row/column ranges.

Row labels start at 1 and follow the current display order. JSON array indices start at 0 and identify the original array positions, even after sorting or filtering. Right-click a column header and choose **Show original index** to display the original positions. Details also shows the selected row’s original index. Real properties named `index`, `id` or `type` remain ordinary data. Mixed collections may have a generated **Array value** column marked **view**; it cannot be renamed/deleted as a real property.

| Action                | Shortcut                      |
| --------------------- | ----------------------------- |
| Open JSON file        | Ctrl/Cmd+O                    |
| Save / Download       | Ctrl/Cmd+S                    |
| Save as (when shown)  | Ctrl/Cmd+Shift+S              |
| Copy / paste values   | Ctrl/Cmd+C / Ctrl/Cmd+V       |
| Fill down             | Ctrl/Cmd+D                    |
| Select current column | Ctrl+Space                    |
| Select current row    | Shift+Space                   |
| Select table          | Ctrl/Cmd+A                    |
| Edit / cancel         | F2 / Escape                   |
| Document undo / redo  | Ctrl/Cmd+Z / Ctrl/Cmd+Shift+Z |

Copy uses complete values in spreadsheet-compatible TSV. Copy and Paste from the context menu depend on clipboard permissions.

Hold **Alt** (**Option** on macOS) to reveal action letters. Use these shortcuts outside text fields and editors.

| Action                        | Shortcut      |
| ----------------------------- | ------------- |
| Toggle Browse / Details       | Alt+O / Alt+L |
| Open Source / toggle Review   | Alt+U / Alt+G |
| Toggle wrapping / open Freeze | Alt+W / Alt+Z |
| Add row / column              | Alt+A / Alt+C |
| Add property / item           | Alt+Y / Alt+I |
| Reload file                   | Alt+R         |

Shortcuts follow control availability. In an open context menu, release Alt and press the underlined letter, such as **D** to duplicate a row. With the row or column menu open, press **Shift+D** to delete. Select rows by their row numbers, then press **Delete** to remove them together. One Undo restores the selected rows.

Paste validates the entire operation before applying it as one undo step. It does not grow the table. It can cross pages within the filtered/sorted table, but requires one adjacent destination and compatible writable cells. Empty pasted text stays empty text in a string cell; in non-string cells, blank paste becomes null. Fill down repeats the top selected value; it does not generate a numeric series. To fill from one cell, select it and drag its bottom-right handle down within the current page. Release to apply the fill as one undo step.

Bulk operations are limited to 10,000 cells and 16,777,216 value characters. Larger ranges can be highlighted, but copying asks for a smaller range. Disjoint row/column ranges copy in table order.

Click unused sheet space to clear selection. Click a column letter to select its cells, or click a column title to select only the name. **⌘/Ctrl+C** and the context menu’s **Copy** follow that selection. Use the header chevron to sort or filter. Right-click a row number or column header for actions on that row or column. Right-click a cell with a nested object or array and choose **Open as table** to explore it.

## Sort, filter and Find

Use the header chevron for ascending/descending sort and a searchable value checklist. A filtered column shows a **funnel**. Filters combine across columns; sorting changes the view, not the JSON order. Clicking a different header selects it without transferring the sort.

Active **Sort** and **Filters** controls appear beside Table/Source. Use their × actions to clear sort or all filters. Open Filters to inspect active columns and clear one. Checklists show up to 2,000 distinct values and report truncation.

**Find in this table** highlights matches and counts matching cells and column names. **Filtered by Find** appears beside the Table/Source switch while the query is active. Use its × to clear the search. Use its previous/next buttons, **Enter** / **Shift+Enter**, **Match case** and **Match whole word**. Find filters matching rows separately from column checklists. Find searches full nested values and can show a snippet when a match is beyond the cell preview. The query and matching options carry across sheets within the open file. Each sheet shows its own matches. Searches stay separate across files.

## Source

Select a cell and choose **Source** to locate its exact JSON. A single selected row opens with the **Selected row** scope. For several rows, Source opens the sheet and jumps to the first selected row. Choose **Find** or press **⌘/Ctrl+F** in the editor to search the current Source scope. Missing properties have no token. A dotted underline marks the exact value; a gutter bar shows its lines. **Go to B4** scrolls back to the linked value without selecting text. Ordinary edits track its range; formatting clears the location marker because it replaces the entire draft.

![Source with scope, selected-cell location, wrapping and formatting controls](images/source.png)

| Control                                         | Effect                                                                                                                                     |
| ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| Selected value / Current sheet / Whole document | Source opens the selected nested value by default. Choose Current sheet to edit the open table, or Whole document to edit the entire file. |
| Wrap lines                                      | Visually wrap long lines; JSON, logical line numbers and draft status do not change.                                                       |
| Pretty-print                                    | Add two-space indentation in an undoable draft.                                                                                            |
| Compact                                         | Keep short objects and arrays inline, with a 120-character line target and two-space indentation.                                          |
| Minify                                          | Remove whitespace outside strings in an undoable draft.                                                                                    |
| Apply source                                    | Validate and commit the draft to the document engine.                                                                                      |
| Discard draft                                   | Restore the committed text, retaining earlier table edits.                                                                                 |

Formatting preserves exact numeric tokens, string contents and property order. Compact keeps the outer container multiline and expands nested containers when needed. Long primitive arrays pack several values per line; object records stay separate. It does not split long strings to meet its line target. Apply or discard a draft before changing scope, returning to Table or saving. Applying a table draft changes only that subtree, keeping sibling data intact. Applying a draft is distinct from saving the file to disk.

Source automatically pairs JSON quotes, braces and brackets while typing. Typing an automatically inserted closing character moves past it; Backspace removes an empty pair. Paste and ordinary cell editing are unchanged.

Source shows advisory syntax squiggles after a short typing pause. Hover an underline, error gutter dot, or affected line number for an explanation. Checks run in a worker and outdated results clear when editing resumes; no error banner interrupts typing. Apply validates again before committing; an invalid draft remains available for repair, with a readable error and optional parser details. Resuming editing clears the previous Apply error.

Menus and controls use brief motion. Your system’s Reduce Motion setting disables these effects; cell selection, typing and scrolling stay immediate.

## Compare two JSON files

On the home screen, choose **Compare JSON** and open or drop one file on each side. **Source changes** shows the first file as JSON and begins comparing when the second file opens. Stronger highlights mark the exact text that changed within each affected line. Use **Previous change** and **Next change** to jump to edited text. Click an unchanged-lines marker to expand that gap, or choose **Show unchanged lines** to see both full files. **Ignore formatting** is on by default for valid JSON and shows a read-only comparison of the values. Turn it off to use the arrows between the editors to copy a changed block, or to edit either file directly.

Each file has its own **Save** button and **File actions** menu, including **Open another file**, **Save as**, and **Discard edits**. If a linked file changed on disk, saving opens the conflict review for that file. Edit the **Left file** or **Right file** label to distinguish files that share a name.

In **Tables**, object keys match automatically. For arrays of records, choose a field with a unique value on each side, such as an ID. Aligned tables show unmatched rows and let you copy an existing changed cell from the other side. Double-click a cell or press **F2** to edit its JSON value. If alignment is unavailable, the tables are independent and you can use **Source changes** to compare them.

## Merge two JSON files

On the home screen, choose **Merge JSON**. Open or drop the two versions. Add their **Shared original** to check which edits can be combined and where you need to choose between versions. Choose **Review merge**, select the changes to keep, then open the result. Without a shared original, the review automatically includes matching values. The full source appears side by side with long unchanged sections collapsed. Expand a section in place or choose **Show unchanged lines**. Use **Previous** and **Next** or the path menu to navigate, use the checkboxes to the left of the line numbers to keep a value or include a field found in only one file. The review standardizes formatting so spacing and indentation changes do not appear as edits. Differing arrays are chosen whole. If the files exceed the change picker’s limits, choose either version as the starting point for a manual merge.

The result opens as a new, unsaved **merged.json** tab. Use **Save** or **Download** to create a file with the result.

## Review changes

**Review changes** compares the opened/saved baseline on the left with the current version on the right. **Ignore formatting** starts on when Review can compare both versions as JSON. Turn it off to edit exact text or use the restore arrows.

![Review changes showing the opened and edited JSON side by side, two changed prices and arrows for restoring individual edits](images/review.png)

- **Previous / Next change** navigates changed regions.
- **Show / Hide unchanged lines** expands or collapses context, including context expanded manually.
- A right-pointing **restore arrow** copies that baseline region into the draft. Hovering it marks the affected region. It does not save or immediately change the table.
- **Apply changes** validates and commits a changed draft as one document undo step. **Discard draft** returns to the committed document while retaining earlier table edits.

Use Ctrl/Cmd+Z and Ctrl/Cmd+Shift+Z for draft undo/redo, including restoration. Review validates automatically in a worker; only blocking errors appear. **Close review** returns to the previous view and asks before discarding an unapplied draft. Drafts survive document-tab switching.

Review compares with the stored baseline, not a newly modified disk file; it is not a three-way merge. If comparison exceeds its work budget, highlighting/restoration pause with an explanation instead of showing an approximate broad replacement. Locally recovered drafts have no stored original baseline: Review stays unavailable until a confirmed save establishes one.

## Save, Download and Reload

| Action      | Behavior                                                                                         |
| ----------- | ------------------------------------------------------------------------------------------------ |
| Save        | Write to a linked file, or choose a destination if the browser supports its file picker.         |
| Save as…    | Choose a destination through a supported browser picker.                                         |
| Download    | Export an edited copy. The app cannot confirm it reached disk, so the document remains unsaved.  |
| Reload file | Read the retained source again, or ask you to select it again when direct access is unavailable. |

Cancelled or failed writes keep your edits. If a linked file changed on disk, Save offers **Merge and save** when both sets of edits can be combined, **Review changes** to choose edits, **Save as…** for a separate copy, and **Overwrite file…** with confirmation. If the file changes again while you decide, Lattice asks you to review the newer version before writing.

Press **Alt+R** (**Option+R** on macOS) outside a text field to reload the active file. If your tab and the disk file both changed, choose **Merge changes**, **Review changes**, or **Discard my edits**. Reload retains the current table or nearest surviving parent where possible and resets its previous undo and navigation history. Cancel retains your work.

In **Review changes**, check the highlighted edits you want to keep. **Select all** includes the separate edits. Conflicts need a choice for each region. Choose one side or use **Edit result** to write your own. Edits are grouped by lines, so a minified file may show several edits together. In Reload, **Apply selected changes** updates the tab and Save writes to disk. In Save, **Save selected changes** writes the reviewed result directly.

Busy operations show a small spinning ring and disable repeated requests. The status bar briefly confirms a successful reload.

Click or right-click the bottom filename for **file information** and **Copy filename**. Standard web APIs do not provide absolute disk paths. A picker may remember a previous location where the browser permits it, but that is not a guarantee of persistent access.

## Layout and themes

Resize columns at their header edges and rows at the lower edge of the row number. To resize several together, select their row numbers or column letters, then drag a divider on one selected header. The selected rows or columns on screen resize together as you drag.

Titles wrap independently of cell contents. Automatic widths sample up to 50 displayed rows and account for the nested-table icon. Manual sizes take precedence.

Toggle **Browse** / **Details** and drag their boundaries to resize them. Focus a boundary and use Left/Right for keyboard resizing; Home or double-click resets it. Details can occupy up to half a wide window. Pane widths are local preferences.

Freeze first/selected rows or columns through **Freeze**. Freezing uses a prefix through the selected boundary, not independent scattered rows. Frozen rows are limited to 40% of grid height and pages of at most 10,000 rendered cells, including the gutter; frozen columns must leave 40% of the width scrollable. Unsafe freezes pause after resizing/wrapping instead of compromising the view.

Use the System, Light and Dark controls in the top-right corner to choose a theme. [See the dark theme](images/table-dark.png). See [accessibility checks](ACCESSIBILITY.md) for tested keyboard behavior and remaining manual checks.

## Optional recovery

**Local recovery** is off by default. Enable it on the home screen or status bar to keep unsaved document text in this browser's IndexedDB. It requires Web Locks to separate active windows safely; storage errors are reported.

After edits settle for two seconds, committed table edits and Source/Review drafts—including incomplete JSON—are checkpointed. In-progress cell text is not stored until committed. On reopening, choose **Restore draft** or **Discard recovered draft**. Restore adopts the checkpoint before deleting the old record.

Recovery does not reconnect file handles, restore undo history or replace saving. Turning it off clears recovery records without changing open documents. A crash before the debounce, storage eviction or private-mode restrictions may prevent recovery. Limits are 64 MiB of UTF-16 text/name memory per document and 128 MiB across windows; these are separate from file-byte limits.

## Installation and updates

Install the hosted app through a supported browser's prompt or menu. Load it online once and let caching complete before going offline. The service worker caches app assets, not your JSON files.

When **Update available** appears, save your work and close the documents in that window. Open the update prompt and choose **Update now**. Lattice reloads that window to finish updating. Choose **Keep working** to dismiss the prompt. If an older build lacks **Update now**, save your work, close every Lattice tab and window, then reopen.

To check which build loaded, hover the version in the home footer or status bar. The build ID can change while the version label stays the same.

The standalone HTML has no service worker. To update it, download the newer release, save your work, close the old file and open the new one. Replacing an HTML file does not update an already open tab.

## Limits and reporting issues

Input limits are UTF-8, 64 MiB, 256 nesting levels and a four-million-token indexing budget. Tables use 500-row pages and support up to 200 record fields. These limits are not a responsiveness guarantee. Details tables cap 20 rows, 10 columns, 100 cells, 32,768 source characters and 12 AST levels. There is no formula evaluation or JSON Schema validation.

See [performance evidence](PERFORMANCE.md), [browser checks](WINDOWS.md) and the [release-candidate checklist](RELEASE-CANDIDATE.md). Report the version from the home footer/status bar, browser/OS, expected and actual behavior, and a small synthetic example through the [bug form](https://github.com/arsxd/lattice/issues/new?template=bug_report.md). Screenshots should omit sensitive contents.
