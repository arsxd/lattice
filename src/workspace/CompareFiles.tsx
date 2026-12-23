import type { CopyRegion } from "../editor/alignedJson";
import ReviewFormatWorker from "../editor/reviewFormat.worker?worker&inline";
import {
  useEffect,
  useLayoutEffect,
  useImperativeHandle,
  type Ref,
  useMemo,
  useRef,
  useState,
  type DragEvent,
} from "react";
import { DataGrid, type Column, type DataGridHandle } from "react-data-grid";
import type { Cell, Projection, Query, Row } from "../document/engine";
import { CompareSingleSource, CompareSource } from "../editor/CompareSource";
import ReviewDiff from "../editor/ReviewDiff";
import {
  browserOpen,
  droppedJsonFile,
  openFile,
  prepareBrowserSave,
  saveFile,
  SaveConflictError,
  type Opened,
} from "../platform/files";
import { describeFileError } from "../platform/fileErrors";
import { DocumentClient } from "../worker/client";
import {
  compareTableRaw,
  prepareTableComparison,
  type MatchKey,
} from "./compareTable";
import { ReloadReview, type ReloadComparison } from "./ReloadReview";
import { planReloadMerge, suggestReloadMerge } from "./reloadMerge";
import "./compareFiles.css";

const query: Query = { path: [], records: true, search: "", page: 0 };
type Side = "left" | "right";
type ComparedFile = {
  id: number;
  doc: Opened;
  text: string;
  view: Projection;
  size?: number;
  modified?: number;
};
type SaveChoice = string | null | { copy: Promise<Opened | null> };

function useCompareFile(
  review: (comparison: ReloadComparison, doc: Opened) => Promise<SaveChoice>,
  saveLockRef: { current: boolean },
) {
  const [loaded, setLoaded] = useState<ComparedFile>();
  const state = useRef<ComparedFile | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const current = useRef<DocumentClient | null>(null);
  const pending = useRef<DocumentClient | null>(null);
  const synced = useRef("");
  const generation = useRef(0);
  const active = useRef(false);
  const working = useRef(false);
  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
      current.current?.dispose();
      pending.current?.dispose();
    };
  }, []);

  function update(next: ComparedFile) {
    if (!active.current) return;
    state.current = next;
    setLoaded(next);
  }

  async function run(action: "open" | "save", task: () => Promise<void>) {
    if (working.current) return;
    working.current = true;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await task();
    } catch (error) {
      if (active.current) setError(describeFileError(error, action));
    } finally {
      working.current = false;
      if (active.current) setBusy(false);
    }
  }

  function allowReplace() {
    const file = state.current;
    return (
      !working.current &&
      (!file ||
        file.text === file.doc.text ||
        window.confirm(
          `Discard unsaved edits to "${file.doc.name}" on this side?`,
        ))
    );
  }

  async function load(doc: Opened, file?: File) {
    if (!active.current) return;
    const worker = new DocumentClient();
    pending.current = worker;
    try {
      await worker.call("open", { text: doc.text });
      const view = await worker.call<Projection>("project", query);
      if (!active.current) return;
      current.current?.dispose();
      current.current = worker;
      synced.current = doc.text;
      update({
        id: ++generation.current,
        doc,
        view,
        text: doc.text,
        size: file?.size,
        modified: file?.lastModified,
      });
    } finally {
      if (current.current !== worker) worker.dispose();
      pending.current = null;
    }
  }

  const openNative = () =>
    run("open", async () => {
      const doc = await openFile();
      if (doc) await load(doc);
    });
  const open = (
    file: File,
    handle?: Promise<FileSystemHandle | null | undefined>,
  ) =>
    run("open", async () => {
      const entry = await handle;
      const doc = await droppedJsonFile(
        file,
        entry?.kind === "file" ? (entry as FileSystemFileHandle) : undefined,
      );
      await load(doc, file);
    });

  async function project(
    file: ComparedFile,
    worker: DocumentClient,
    page: number,
  ) {
    if (synced.current !== file.text) {
      const { revision } = await worker.call<{ revision: number }>("text");
      await worker.call("source", { text: file.text, revision });
      synced.current = file.text;
    }
    const view = await worker.call<Projection>("project", { ...query, page });
    update({ ...file, view });
    return view;
  }

  function edit(text: string) {
    const file = state.current;
    if (!working.current && file) update({ ...file, text });
  }

  const page = (index: number) =>
    run("open", async () => {
      const file = state.current,
        worker = current.current;
      if (file && worker) await project(file, worker, index);
    });

  function raw(cell: Cell) {
    return current.current?.call<string>("raw", { path: cell.path });
  }

  const changeCell = (cell: Cell, text: string) =>
    run("open", async () => {
      const worker = current.current,
        file = state.current;
      if (!worker || !file || synced.current !== file.text) return;
      await worker.call("mutate", {
        command: { action: "replace", path: cell.path, raw: text },
        revision: file.view.revision,
      });
      const result = await worker.call<{ text: string }>("text");
      synced.current = result.text;
      update({ ...file, text: result.text });
      await project({ ...file, text: result.text }, worker, file.view.page);
    });

  const discard = () => {
    const file = state.current;
    if (
      !file ||
      !window.confirm(
        `Discard unsaved edits to "${file.doc.name}" on this side?`,
      )
    )
      return;
    void run("open", async () => {
      const worker = current.current;
      if (worker)
        await project(
          { ...file, id: ++generation.current, text: file.doc.text },
          worker,
          file.view.page,
        );
    });
  };

  const save = async (as: boolean) => {
    if (saveLockRef.current || working.current) return;
    saveLockRef.current = true;
    try {
      await run("save", async () => {
        const file = state.current,
          worker = current.current;
        if (!file || !worker) return;
        // Request the browser picker in the button's user gesture.
        let target = await prepareBrowserSave(file.doc, as);
        if (!target) return;
        const view = await project(file, worker, file.view.page);
        if (view.diagnostics.length)
          throw new Error(
            `Fix the JSON before saving. ${view.diagnostics[0].message}`,
          );
        let text = file.text;
        let allowReview = !as && !!file.doc.handle;
        let changedAgain = false;
        for (;;) {
          try {
            const saved = await saveFile(target, text);
            if (saved?.confirmed) {
              await project(
                {
                  ...file,
                  doc: { ...file.doc, ...saved, text },
                  text,
                  size: new Blob([text]).size,
                  modified: undefined,
                },
                worker,
                view.page,
              );
              setNotice("Saved.");
            } else if (saved) {
              setNotice("Download requested. The draft remains open.");
            }
            return;
          } catch (error) {
            if (!(error instanceof SaveConflictError) || !allowReview)
              throw error;
            const disk = error.diskText;
            const plan = planReloadMerge(
              file.doc.diskText ?? file.doc.text,
              file.text,
              disk,
            );
            const choice = await review(
              {
                action: "save",
                name: file.doc.name,
                local: file.text,
                disk,
                hasLocalEdits: file.text !== file.doc.text,
                changedAgain,
                plan,
                merged: suggestReloadMerge(plan),
              },
              file.doc,
            );
            if (choice === null) return;
            if (typeof choice === "string") {
              target = { ...target, diskText: disk };
              text = choice;
              changedAgain = true;
            } else {
              target = await choice.copy;
              if (!target) return;
              text = file.text;
              allowReview = false;
            }
          }
        }
      });
    } finally {
      saveLockRef.current = false;
    }
  };

  return {
    loaded,
    busy,
    error,
    notice,
    setError,
    allowReplace,
    open,
    openNative,
    edit,
    page,
    changeCell,
    raw,
    discard,
    save,
  };
}

type GridRow = { id: string; own?: Row; opposite?: Row };
const modifiedDate = new Intl.DateTimeFormat(undefined, {
  dateStyle: "medium",
  timeStyle: "short",
});

function dropCompareFile(
  event: DragEvent<HTMLElement>,
  file: ReturnType<typeof useCompareFile>,
) {
  const dropped = event.dataTransfer.files;
  if (dropped.length !== 1) {
    file.setError("Drop one JSON file on this side.");
    return;
  }
  if (!file.allowReplace()) return;
  const item = event.dataTransfer.items?.[0] as
    | (DataTransferItem & {
        getAsFileSystemHandle?: () => Promise<FileSystemHandle | null>;
      })
    | undefined;
  void file.open(
    dropped[0],
    item?.getAsFileSystemHandle?.().catch(() => undefined),
  );
}

function FilePane({
  side,
  file,
  showTable,
  showSingleSource,
  dark,
  aligned,
  isChanged,
  copyRaw,
  onGridScroll,
  onGrid,
}: {
  side: "Left" | "Right";
  file: ReturnType<typeof useCompareFile>;
  showTable: boolean;
  showSingleSource: boolean;
  dark: boolean;
  aligned?: GridRow[];
  isChanged: (row: GridRow, column: number) => boolean;
  copyRaw: (row: GridRow, column: number) => string | undefined;
  onGridScroll: (element: HTMLDivElement) => void;
  onGrid: (grid: DataGridHandle | null) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const [alias, setAlias] = useState("");
  const [editing, setEditing] = useState<{
    row: string;
    column: number;
    text: string;
  }>();
  const view = showTable ? file.loaded?.view : undefined;
  const dirty = !!file.loaded && file.loaded.text !== file.loaded.doc.text;
  const rows = aligned ?? view?.rows.map((own) => ({ id: own.id, own })) ?? [];
  const columns: Column<GridRow>[] =
    view?.headers.map((header, index) => ({
      key: String(index),
      name: header,
      width: 138,
      resizable: true,
      renderCell: ({ row }) => {
        if (!row.own)
          return index === 0 ? (
            <span className="compare-missing-row">No matching row</span>
          ) : null;
        const cell = row.own.cells[index];
        if (editing?.row === row.id && editing.column === index) {
          return (
            <input
              aria-label={`Edit ${side.toLowerCase()} ${header} as JSON`}
              className="compare-cell-editor"
              ref={(element) => {
                if (element && document.activeElement !== element) {
                  element.focus();
                  element.select();
                }
              }}
              value={editing.text}
              onChange={(event) =>
                setEditing({ ...editing, text: event.target.value })
              }
              onKeyDown={(event) => {
                if (event.key !== "Enter" && event.key !== "Escape") {
                  event.stopPropagation();
                  return;
                }
                event.stopPropagation();
                event.preventDefault();
                if (event.key === "Enter")
                  void file.changeCell(cell, editing.text);
                setEditing(undefined);
              }}
              onBlur={() => setEditing(undefined)}
            />
          );
        }
        const incoming =
          aligned && isChanged(row, index) ? copyRaw(row, index) : undefined;
        const canCopy =
          incoming !== undefined &&
          cell.type !== "missing" &&
          cell.writable !== false &&
          view.columnKinds[index] !== "index" &&
          view.columnKinds[index] !== "key";
        return (
          <span
            className="compare-table-cell"
            data-changed={isChanged(row, index) || undefined}
          >
            <span className="cell-value">{cell.display}</span>
            {canCopy && (
              <button
                aria-label={`Copy ${header} to ${side.toLowerCase()}`}
                title={`Copy ${header} from the other file`}
                disabled={file.busy}
                onClick={(event) => {
                  event.stopPropagation();
                  void file.changeCell(cell, incoming);
                }}
              >
                {side === "Left" ? "←" : "→"}
              </button>
            )}
          </span>
        );
      },
    })) ?? [];

  function closeFileMenu(element: HTMLElement) {
    const menu = element.closest("details");
    if (!menu) return;
    menu.open = false;
    menu.querySelector("summary")?.focus();
  }

  function pickFile() {
    if (!file.allowReplace()) return;
    if (browserOpen) void file.openNative();
    else input.current?.click();
  }

  function startEditing(row: GridRow, index: number) {
    const kind = view?.columnKinds[index],
      cell = row.own?.cells[index];
    if (
      !cell ||
      file.busy ||
      cell.type === "missing" ||
      cell.writable === false ||
      kind === "key" ||
      kind === "index"
    )
      return;
    void file
      .raw(cell)
      ?.then((text) => setEditing({ row: row.id, column: index, text }))
      .catch((error) => file.setError(describeFileError(error, "open")));
  }

  return (
    // oxlint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- each file drop target has the same action available as a button
    <section
      className="compare-file-pane"
      data-drop={over || undefined}
      aria-label={`${side} file`}
      onDragOver={(event) => {
        if (!event.dataTransfer.types.includes("Files")) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = file.busy ? "none" : "copy";
        setOver(!file.busy);
      }}
      onDragLeave={(event) => {
        if (
          !(event.relatedTarget instanceof Node) ||
          !event.currentTarget.contains(event.relatedTarget)
        )
          setOver(false);
      }}
      onDrop={(event) => {
        if (!event.dataTransfer.types.includes("Files")) return;
        event.preventDefault();
        setOver(false);
        dropCompareFile(event, file);
      }}
    >
      <header className="compare-file-header">
        <div className="compare-file-identity">
          <input
            className="compare-file-label"
            aria-label={`${side} file label`}
            placeholder={`${side} file`}
            value={alias}
            onChange={(event) => setAlias(event.target.value)}
          />
          {file.loaded && (
            <>
              <span className="compare-file-name" title={file.loaded.doc.name}>
                {file.loaded.doc.name}
              </span>
              {dirty && <span className="compare-unsaved">Unsaved</span>}
              {file.loaded.size !== undefined && (
                <div className="compare-file-detail">
                  {file.loaded.size.toLocaleString()} bytes
                  {file.loaded.modified
                    ? ` · Modified ${modifiedDate.format(file.loaded.modified)}`
                    : ""}
                </div>
              )}
            </>
          )}
        </div>
        {file.loaded && (
          <div className="compare-files-actions compare-pane-actions">
            <button
              className={dirty ? "primary" : undefined}
              disabled={file.busy || !dirty}
              aria-label={`Save ${side.toLowerCase()} file`}
              onClick={() => void file.save(false)}
            >
              Save
            </button>
            {/* oxlint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- Escape closes the native disclosure from any of its action buttons */}
            <details
              className="compare-side-menu"
              onBlur={(event) => {
                if (!event.currentTarget.contains(event.relatedTarget))
                  event.currentTarget.open = false;
              }}
              onKeyDown={(event) => {
                if (event.key === "Escape" && event.currentTarget.open) {
                  event.preventDefault();
                  event.stopPropagation();
                  event.currentTarget.open = false;
                  event.currentTarget.querySelector("summary")?.focus();
                }
              }}
            >
              <summary aria-label={`${side} file actions`} title="File actions">
                ⋯
              </summary>
              <div>
                <button
                  disabled={file.busy}
                  title="Choose a different file for this side of the comparison"
                  onClick={(event) => {
                    closeFileMenu(event.currentTarget);
                    pickFile();
                  }}
                >
                  Open another file…
                </button>
                <button
                  disabled={file.busy}
                  onClick={(event) => {
                    closeFileMenu(event.currentTarget);
                    void file.save(true);
                  }}
                >
                  Save as…
                </button>
                <button
                  className="danger"
                  disabled={file.busy || !dirty}
                  onClick={(event) => {
                    closeFileMenu(event.currentTarget);
                    file.discard();
                  }}
                >
                  Discard edits…
                </button>
              </div>
            </details>
          </div>
        )}
        <input
          ref={input}
          type="file"
          accept=".json,application/json"
          hidden
          onChange={(event) => {
            const selected = event.currentTarget.files?.[0];
            event.currentTarget.value = "";
            if (selected) void file.open(selected);
          }}
        />
      </header>
      {file.error && (
        <p className="compare-file-error" role="alert">
          {file.error}
        </p>
      )}
      {(file.busy || file.notice) && (
        <p className="compare-file-detail" role="status">
          {file.busy ? "Working…" : file.notice}
        </p>
      )}
      {!file.loaded && (
        <div className="compare-drop-zone">
          <div className="compare-drop-card">
            <strong>
              {over
                ? `Drop to open on the ${side.toLowerCase()}`
                : `Drop a JSON file on the ${side.toLowerCase()}`}
            </strong>
            <button
              className="primary"
              disabled={file.busy}
              aria-label={`Open ${side.toLowerCase()} file`}
              onClick={pickFile}
            >
              Open JSON file…
            </button>
          </div>
        </div>
      )}
      {file.loaded && showSingleSource && (
        <CompareSingleSource
          key={file.loaded.id}
          text={file.loaded.text}
          label={`${side} JSON source`}
          dark={dark}
          busy={file.busy}
          onEdit={file.edit}
        />
      )}
      {showTable &&
        view &&
        (view.diagnostics.length ? (
          <p className="compare-file-empty">
            Fix the JSON in Source changes to see this table.
          </p>
        ) : rows.length ? (
          <>
            <DataGrid
              ref={onGrid}
              className="data-grid compare-file-grid"
              aria-label={`${side} JSON table`}
              columns={columns}
              rows={rows}
              getRowKey={(row) => row.id}
              rowHeight={28}
              onScroll={(event) => onGridScroll(event.currentTarget)}
              onCellDoubleClick={({ row, column }) =>
                startEditing(row, Number(column.key))
              }
              onCellKeyDown={(args, event) => {
                if (event.key === "F2" && args.row && args.column) {
                  event.preventGridDefault();
                  event.preventDefault();
                  startEditing(args.row, Number(args.column.key));
                }
              }}
            />
            {!aligned && view.pages > 1 && (
              <div className="compare-file-pagination">
                <button
                  disabled={file.busy || !view.page}
                  onClick={() => void file.page(view.page - 1)}
                >
                  Previous
                </button>
                <span>
                  Page {view.page + 1} of {view.pages}
                </span>
                <button
                  disabled={file.busy || view.page + 1 >= view.pages}
                  onClick={() => void file.page(view.page + 1)}
                >
                  Next
                </button>
              </div>
            )}
          </>
        ) : (
          <p className="compare-file-empty">No rows to display.</p>
        ))}
    </section>
  );
}

export function CompareFiles({
  active,
  closeRef,
  onDirtyChange,
  dark,
  onClose,
}: {
  dark: boolean;
  onClose: () => void;
  active: boolean;
  closeRef: Ref<() => void>;
  onDirtyChange: (dirty: boolean) => void;
}) {
  const discardDialog = useRef<HTMLDialogElement>(null);
  const keepEditing = useRef<HTMLButtonElement>(null);
  const [discardSides, setDiscardSides] = useState<Side[]>();
  const [conflict, setConflict] = useState<ReloadComparison>();
  const [conflictDoc, setConflictDoc] = useState<Opened>();
  const resolve = useRef<((choice: SaveChoice) => void) | null>(null);
  function review(comparison: ReloadComparison) {
    return new Promise<SaveChoice>((answer) => {
      resolve.current = answer;
      setConflict(comparison);
    });
  }
  function resolveConflict(choice: SaveChoice) {
    resolve.current?.(choice);
    resolve.current = null;
    setConflict(undefined);
  }
  const saveLockRef = useRef(false);
  function reviewSave(comparison: ReloadComparison, doc: Opened) {
    setConflictDoc(doc);
    return review(comparison);
  }
  const left = useCompareFile(reviewSave, saveLockRef);
  const right = useCompareFile(reviewSave, saveLockRef);
  const grids = useRef<Partial<Record<Side, DataGridHandle | null>>>({});
  const [mode, setMode] = useState<"table" | "changes">("changes");
  const [preferIgnoredFormatting, setPreferIgnoredFormatting] = useState(true);
  const [formattingUnavailableFor, setFormattingUnavailableFor] =
    useState<string>();
  const [keyValue, setKeyValue] = useState("");
  const [diffDropSide, setDiffDropSide] = useState<Side>();
  const leftFile = left.loaded,
    rightFile = right.loaded;
  const ready = !!leftFile && !!rightFile;
  const filePair = `${leftFile?.id}:${rightFile?.id}`;
  const formattingUnavailable = formattingUnavailableFor === filePair;
  const ignoreFormatting = preferIgnoredFormatting && !formattingUnavailable;
  // Defer the editable text diff until it is requested, then keep its undo history.
  const [editablePair, setEditablePair] = useState<string>();
  useEffect(() => {
    if (ready && !ignoreFormatting) setEditablePair(filePair);
  }, [ready, ignoreFormatting, filePair]);
  const showTable = mode === "table";
  const copying = useRef<Worker | null>(null);
  const [copyPending, setCopyPending] = useState(false);
  useLayoutEffect(() => {
    setCopyPending(false);
    return () => {
      copying.current?.terminate();
      copying.current = null;
    };
  }, [leftFile, rightFile, ignoreFormatting, showTable, left.busy, right.busy]);

  function copyBlock(copy: CopyRegion) {
    if (!leftFile || !rightFile || copying.current || left.busy || right.busy)
      return;
    const destination = copy.forward ? right : left;
    const worker = new ReviewFormatWorker();
    copying.current = worker;
    setCopyPending(true);
    destination.setError("");
    const finish = (text: unknown) => {
      if (copying.current !== worker) return;
      worker.terminate();
      copying.current = null;
      setCopyPending(false);
      if (typeof text === "string") destination.edit(text);
      else
        destination.setError(
          "Could not copy this change. Both files are unchanged.",
        );
    };
    worker.onmessage = (event) => finish(event.data);
    worker.onerror = () => finish(null);
    worker.postMessage({ before: leftFile.text, after: rightFile.text, copy });
  }

  const unsaved =
    leftFile?.text !== leftFile?.doc.text ||
    rightFile?.text !== rightFile?.doc.text;
  useEffect(() => {
    if (!unsaved) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [unsaved]);
  useLayoutEffect(() => onDirtyChange(unsaved), [unsaved, onDirtyChange]);
  useImperativeHandle(closeRef, () => close);
  const projecting = left.busy || right.busy;
  const tableMatch = useMemo(
    () =>
      showTable && !projecting && leftFile && rightFile
        ? prepareTableComparison(leftFile, rightFile)
        : undefined,
    [showTable, projecting, leftFile, rightFile],
  );
  const matchKey = (key: MatchKey) =>
    key.kind === "object" ? "object" : `field:${key.field}`;
  const key =
    tableMatch?.options.find((option) => matchKey(option) === keyValue) ??
    tableMatch?.options.find((option) => option.kind === "object");
  const aligned = key && tableMatch?.align(key);
  useLayoutEffect(() => {
    if (!discardSides) return;
    const element = discardDialog.current;
    element?.showModal();
    keepEditing.current?.focus();
    return () => element?.close();
  }, [discardSides]);

  function close() {
    if (left.busy || right.busy) return;
    const unsaved: Side[] = [];
    if (leftFile && leftFile.doc.text !== leftFile.text) unsaved.push("left");
    if (rightFile && rightFile.doc.text !== rightFile.text)
      unsaved.push("right");
    if (unsaved.length) setDiscardSides(unsaved);
    else onClose();
  }

  function compareCell(side: Side, row: GridRow, column: number) {
    if (!tableMatch || !leftFile || !rightFile) return { changed: false };
    const own = side === "left" ? leftFile : rightFile;
    const other = side === "left" ? rightFile : leftFile;
    const ownTree =
      side === "left" ? tableMatch.leftTree : tableMatch.rightTree;
    const otherTree =
      side === "left" ? tableMatch.rightTree : tableMatch.leftTree;
    const kind = own.view.columnKinds[column];
    if (kind === "key" || kind === "index") return { changed: false };
    const i = other.view.headers.findIndex(
      (header, i) =>
        header === own.view.headers[column] &&
        other.view.columnKinds[i] === kind,
    );
    const value = compareTableRaw(own.text, ownTree, row.own?.cells[column]);
    const incoming = compareTableRaw(
      other.text,
      otherTree,
      row.opposite?.cells[i],
    );
    return { changed: value !== incoming, incoming };
  }

  return (
    <>
      {/* oxlint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- the panel contains native file drop handling and accessible picker buttons */}
      <section
        id="compare-panel"
        role="tabpanel"
        hidden={!active}
        aria-labelledby="document-tab-compare"
        className="compare-files-panel"
        data-view={!ready ? "setup" : showTable ? "table" : "changes"}
        onDragEnter={(event) => {
          if (event.dataTransfer.types.includes("Files")) {
            event.preventDefault();
            event.stopPropagation();
          }
        }}
        onDragOver={(event) => {
          if (event.dataTransfer.types.includes("Files")) {
            event.preventDefault();
            event.stopPropagation();
          }
        }}
        onDragLeave={(event) => event.stopPropagation()}
        onDrop={(event) => {
          if (event.dataTransfer.types.includes("Files")) {
            event.preventDefault();
            event.stopPropagation();
          }
        }}
      >
        <div className="compare-files-content">
          <header className="compare-files-toolbar">
            <div>
              <h2 id="compare-files-title">Compare JSON</h2>
              <p>Open or drop one file on each side.</p>
            </div>
            <div className="compare-files-actions">
              <div
                className="view-mode"
                role="group"
                aria-label="Comparison view"
              >
                <button
                  aria-pressed={showTable}
                  disabled={left.busy || right.busy}
                  onClick={() => {
                    void left.page(0);
                    void right.page(0);
                    setMode("table");
                  }}
                >
                  Tables
                </button>
                <button
                  aria-pressed={!showTable}
                  onClick={() => setMode("changes")}
                >
                  Source changes
                </button>
              </div>
              {ready && !showTable && (
                <button
                  className="diff-format-switch"
                  role="switch"
                  aria-checked={ignoreFormatting}
                  title={
                    ignoreFormatting
                      ? "Keys are aligned within each object. Use the arrows to copy changes. Turn off to edit original text."
                      : "Align matching keys and ignore formatting differences"
                  }
                  onClick={() => {
                    setFormattingUnavailableFor(undefined);
                    setPreferIgnoredFormatting(!ignoreFormatting);
                  }}
                >
                  Ignore formatting
                </button>
              )}
              {ready && !showTable && formattingUnavailable && (
                <span className="compare-file-detail" role="status">
                  Formatting comparison unavailable. Showing exact text.
                </span>
              )}
            </div>
          </header>
          {ready && showTable && (
            <div className="compare-matching">
              {tableMatch?.options.length ? (
                <label>
                  Match rows by{" "}
                  <select
                    value={key ? matchKey(key) : ""}
                    onChange={(event) => setKeyValue(event.target.value)}
                  >
                    {!tableMatch.options.some(
                      (option) => option.kind === "object",
                    ) && <option value="">Choose a unique field</option>}
                    {tableMatch.options.map((option) => (
                      <option key={matchKey(option)} value={matchKey(option)}>
                        {option.kind === "object" ? "Object key" : option.field}
                      </option>
                    ))}
                  </select>
                </label>
              ) : (
                <span>
                  {projecting
                    ? "Updating tables…"
                    : "No reliable row match available. Use Source changes for the diff."}
                </span>
              )}
              <span>Double-click a cell or press F2 to edit.</span>
            </div>
          )}
          <div className="compare-file-panes">
            {(["left", "right"] as const).map((side) => (
              <FilePane
                key={side}
                side={side === "left" ? "Left" : "Right"}
                file={side === "left" ? left : right}
                showTable={showTable}
                showSingleSource={!ready && !showTable}
                dark={dark}
                aligned={aligned?.map((row) => ({
                  id: row.id,
                  own: row[side],
                  opposite: row[side === "left" ? "right" : "left"],
                }))}
                isChanged={(row, column) =>
                  compareCell(side, row, column).changed
                }
                onGrid={(grid) => {
                  grids.current[side] = grid;
                }}
                onGridScroll={(element) => {
                  const other =
                    grids.current[side === "left" ? "right" : "left"]?.element;
                  if (
                    aligned &&
                    other?.isConnected &&
                    other.scrollTop !== element.scrollTop
                  ) {
                    other.scrollTop = element.scrollTop;
                  }
                }}
                copyRaw={(row, column) =>
                  compareCell(side, row, column).incoming
                }
              />
            ))}
          </div>
          {ready && (
            <div
              className="compare-diff-area"
              hidden={showTable}
              data-drop-side={diffDropSide}
              onDragOverCapture={(event) => {
                if (!event.dataTransfer.types.includes("Files")) return;
                event.preventDefault();
                event.stopPropagation();
                const { left: edge, width } =
                  event.currentTarget.getBoundingClientRect();
                const side =
                  event.clientX < edge + width / 2 ? "left" : "right";
                const file = side === "left" ? left : right;
                event.dataTransfer.dropEffect = file.busy ? "none" : "copy";
                setDiffDropSide(file.busy ? undefined : side);
              }}
              onDragLeave={(event) => {
                if (
                  !(event.relatedTarget instanceof Node) ||
                  !event.currentTarget.contains(event.relatedTarget)
                )
                  setDiffDropSide(undefined);
              }}
              onDropCapture={(event) => {
                if (!event.dataTransfer.types.includes("Files")) return;
                event.preventDefault();
                event.stopPropagation();
                const { left: edge, width } =
                  event.currentTarget.getBoundingClientRect();
                setDiffDropSide(undefined);
                dropCompareFile(
                  event,
                  event.clientX < edge + width / 2 ? left : right,
                );
              }}
            >
              {(!ignoreFormatting || editablePair === filePair) && (
                <CompareSource
                  leftId={leftFile.id}
                  rightId={rightFile.id}
                  left={leftFile.text}
                  right={rightFile.text}
                  leftBusy={left.busy}
                  rightBusy={right.busy}
                  hidden={showTable || ignoreFormatting}
                  dark={dark}
                  onEdit={(side, text) =>
                    (side === "left" ? left : right).edit(text)
                  }
                />
              )}
              {!showTable && ignoreFormatting && (
                <ReviewDiff
                  key={filePair}
                  before={leftFile.text}
                  after={rightFile.text}
                  beforeLabel="Left file"
                  afterLabel="Right file"
                  dark={dark}
                  readOnly
                  compact
                  alignKeys
                  onCopyRegion={
                    left.busy || right.busy || copyPending
                      ? undefined
                      : copyBlock
                  }
                  hideFormatSwitch
                  onFormattingUnavailable={() =>
                    setFormattingUnavailableFor(filePair)
                  }
                />
              )}
              {diffDropSide && (
                <div className="compare-diff-drop" aria-hidden="true">
                  Drop to open a different file on the {diffDropSide}
                </div>
              )}
            </div>
          )}
        </div>
      </section>
      {discardSides && (
        <dialog
          ref={discardDialog}
          className="edit-dialog compare-discard-dialog"
          role="alertdialog"
          aria-labelledby="compare-discard-title"
          aria-describedby="compare-discard-detail"
          onCancel={(event) => {
            event.preventDefault();
            setDiscardSides(undefined);
          }}
        >
          <h2 id="compare-discard-title">Close comparison?</h2>
          <p id="compare-discard-detail">
            {discardSides.length === 2
              ? "Both files have unsaved changes."
              : `The file on the ${discardSides[0]} has unsaved changes.`}
          </p>
          <div className="dialog-actions">
            <button
              ref={keepEditing}
              className="primary"
              onClick={() => setDiscardSides(undefined)}
            >
              Keep editing
            </button>
            <button className="danger" onClick={onClose}>
              {discardSides.length === 2
                ? "Discard both and close"
                : "Discard changes and close"}
            </button>
          </div>
        </dialog>
      )}
      {conflict && (
        <ReloadReview
          comparison={conflict}
          dark={dark}
          onResolve={resolveConflict}
          onSaveAs={
            conflictDoc
              ? () =>
                  resolveConflict({
                    copy: prepareBrowserSave(conflictDoc, true, true),
                  })
              : undefined
          }
        />
      )}
    </>
  );
}
