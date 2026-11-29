# Browser checks on Windows

Use [the hosted app](https://arsxd.github.io/lattice/) or download `Lattice-Offline.html` from [Releases](https://github.com/arsxd/lattice/releases). The downloaded HTML needs no Node installation or local server. Browser file access, clipboard permissions and app installation depend on browser support and settings.

## Automated coverage

The Web verification workflow runs Playwright Chromium on Windows, Ubuntu and macOS with generated fixtures. Results are available in [Actions](https://github.com/arsxd/lattice/actions/workflows/web.yml). Automated checks do not establish every native file-picker, clipboard or browser-permission interaction.

## Manual checks

Use a disposable file and keep its original copy.

1. Open the hosted app and downloaded HTML. Check menus, selection and dropdowns in light and dark themes at your display scaling.
2. Open, edit and Save a file, then verify its contents in another editor. Cancel Save as and check that unsaved changes remain. Verify Download when direct Save is unavailable.
3. Modify the original file externally, then try Save to check conflict handling. Reload file and inspect the current location and selection.
4. Check keyboard and menu clipboard actions, including denied permissions.
5. Enable Local recovery, edit a value or leave an incomplete Source draft, wait at least two seconds, and reopen. Restore the draft and save a copy. Turn recovery off to remove stored drafts.
6. Load the hosted app online, close it, disconnect and reopen to check offline startup. For updates, save and close documents in the target window, then choose **Update now**. Check the version tooltip after reload for the build ID. With a build that lacks **Update now**, close all Lattice windows and tabs after saving, then reopen.
7. Freeze rows and columns in a multiline table, scroll in both directions, edit, resize, filter, sort and unfreeze. Wide pages may disable row freezing to preserve rendering bounds.

For bug reports, include the Lattice version and build ID, browser version, OS, display scaling, app mode, steps and expected versus actual behavior. Remove personal data and file paths.

For the current release candidate, record results using the [candidate checklist](RELEASE-CANDIDATE.md).
