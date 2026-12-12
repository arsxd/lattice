import { editorTheme } from "./editorTheme";
import { compareReviewText } from "./reviewComparison";
import { useEffect, useRef, useState, type ReactNode } from "react";
import ReviewFormatWorker from "./reviewFormat.worker?worker&inline";
import type { PreparedReview } from "./reviewFormat";
import { MergeView, uncollapseUnchanged } from "@codemirror/merge";
import {
  Compartment,
  EditorState,
  StateEffect,
  StateField,
} from "@codemirror/state";
import {
  EditorView,
  Decoration,
  type DecorationSet,
  lineNumbers,
  drawSelection,
  highlightActiveLine,
  keymap,
} from "@codemirror/view";
import { json } from "@codemirror/lang-json";
import { defaultKeymap, history, historyKeymap } from "@codemirror/commands";
import ValidationWorker from "./diffValidation.worker?worker&inline";
import type { Diagnostic } from "../document/engine";
import {
  sourceLineSeparator,
  sourceDocumentText,
  sourceRestoreChange,
} from "./sourceText";
const restoreScope = StateEffect.define<{ from: number; to: number } | null>();
const restoreScopeDecorations = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update: (previous, transaction) => {
    let decorations = transaction.docChanged ? Decoration.none : previous;
    for (const effect of transaction.effects) {
      if (!effect.is(restoreScope)) continue;
      const range = effect.value;
      if (!range) decorations = Decoration.none;
      else {
        const from = Math.max(
          0,
          Math.min(range.from, transaction.state.doc.length),
        );
        const to = Math.max(
          from,
          Math.min(range.to, transaction.state.doc.length),
        );
        decorations = Decoration.set([
          from < to
            ? Decoration.mark({ class: "cm-restore-target" }).range(from, to)
            : Decoration.line({ class: "cm-restore-target" }).range(
                transaction.state.doc.lineAt(from).from,
              ),
        ]);
      }
    }
    return decorations;
  },
  provide: (field) => EditorView.decorations.from(field),
});

type ReviewProps = {
  dark: boolean;
  readOnly?: boolean;
  beforeLabel?: string;
  afterLabel?: string;
  applyUnchangedDraft?: boolean;
  before: string;
  after: string;
  initialDraft?: string;
  onChange?: (draft: string) => void;
  onApply?: (draft: string) => Promise<void>;
  busy?: boolean;
};

export default function ReviewDiff(props: ReviewProps) {
  const { before, after } = props;
  const [draft, setDraft] = useState(props.initialDraft ?? after);
  const [mode, setMode] = useState<"pending" | "json" | "text">(
    props.applyUnchangedDraft || (props.initialDraft ?? after) !== after
      ? "text"
      : "pending",
  );
  const exactSwitch = useRef<HTMLButtonElement>(null);
  const previewSwitch = useRef<HTMLButtonElement>(null);
  const focusSwitch = useRef(false);
  const [textOpened, setTextOpened] = useState(false);
  const [prepared, setPrepared] = useState<{
    before: string;
    draft: string;
    result: PreparedReview | null;
  } | null>(null);
  const lastAfter = useRef(after);
  useEffect(() => {
    if (lastAfter.current === after) return;
    lastAfter.current = after;
    setDraft(after);
  }, [after]);
  useEffect(() => {
    let worker: Worker | undefined;
    let active = true;
    const finish = (result: PreparedReview | null) => {
      worker?.terminate();
      if (!active) return;
      setPrepared({ before, draft, result });
      setMode((current) =>
        current === "pending" ? (result ? "json" : "text") : current,
      );
    };
    const timer = window.setTimeout(() => {
      if (before === draft) {
        finish(null);
        return;
      }
      worker = new ReviewFormatWorker();
      worker.onmessage = ({ data }: MessageEvent<PreparedReview | null>) =>
        finish(data);
      worker.onerror = () => finish(null);
      worker.postMessage({ before, after: draft });
    }, 120);
    return () => {
      active = false;
      clearTimeout(timer);
      worker?.terminate();
    };
  }, [before, draft]);
  const current = prepared?.before === before && prepared.draft === draft;
  const preview = current ? prepared.result : null;
  const exactText = mode === "text" || (mode === "json" && current && !preview);
  useEffect(() => {
    if (!focusSwitch.current) return;
    const control = exactText ? exactSwitch.current : previewSwitch.current;
    control?.focus();
    focusSwitch.current = false;
  }, [exactText]);
  const formatSwitch = (checked: boolean) => (
    <button
      ref={checked ? previewSwitch : exactSwitch}
      type="button"
      className="diff-format-switch"
      role="switch"
      aria-checked={checked}
      disabled={!preview}
      title={
        !preview
          ? "Available when both versions can be compared as JSON"
          : checked && !props.readOnly
            ? "Turn off to edit exact text or restore changes"
            : "Compare JSON values while ignoring whitespace outside strings"
      }
      onClick={() => {
        focusSwitch.current = true;
        setTextOpened(true);
        setMode(checked ? "text" : "json");
      }}
    >
      Ignore formatting
    </button>
  );
  return (
    <>
      {(mode === "pending" || (mode === "json" && !current)) && (
        <p className="diff-preparing" role="status">
          Preparing comparison…
        </p>
      )}
      {(textOpened || exactText) && (
        <ComparisonView
          {...props}
          hidden={!exactText}
          initialDraft={draft}
          onChange={(next) => {
            setTextOpened(true);
            setDraft(next);
            props.onChange?.(next);
          }}
          controls={formatSwitch(false)}
        />
      )}
      {mode === "json" && preview && (
        <ComparisonView
          before={preview.before}
          after={preview.after}
          dark={props.dark}
          beforeLabel={props.beforeLabel}
          afterLabel={props.afterLabel}
          preview
          formattingOnly={before !== draft && preview.before === preview.after}
          controls={formatSwitch(true)}
        />
      )}
    </>
  );
}

function ComparisonView({
  before,
  after,
  initialDraft,
  onChange,
  onApply,
  busy = false,
  dark,
  hidden,
  readOnly = false,
  beforeLabel = "Saved / opened",
  afterLabel,
  applyUnchangedDraft = false,
  preview = false,
  formattingOnly = false,
  controls,
}: ReviewProps & {
  hidden?: boolean;
  preview?: boolean;
  formattingOnly?: boolean;
  controls?: ReactNode;
}) {
  const parent = useRef<HTMLDivElement>(null),
    merge = useRef<MergeView | null>(null);
  const callbacks = useRef({ onChange, onApply });
  callbacks.current = { onChange, onApply };
  const initialText = useRef(initialDraft ?? after);
  const lastAfter = useRef(after);
  const [draft, setDraft] = useState(initialText.current);
  const draftRef = useRef(initialText.current);
  const [validation, setValidation] = useState<{
    text: string;
    diagnostics: Diagnostic[];
  } | null>(null);
  const [error, setError] = useState("");
  const [applying, setApplying] = useState(false);
  const validator = useRef<Worker | null>(null);
  const separator = useRef(new Compartment());
  const appearance = useRef(new Compartment());
  const editable = useRef(new Compartment());
  const baselineSeparator = useRef(new Compartment());
  const [comparisonLimited, setComparisonLimited] = useState(false);
  const [count, setCount] = useState(0);
  const [collapsed, setCollapsed] = useState(true);
  const [manuallyExpanded, setManuallyExpanded] = useState(false);
  const [active, setActive] = useState(-1);
  function jump(direction: number) {
    const view = merge.current;
    if (!view || !count) return;
    const index =
      active < 0
        ? direction > 0
          ? 0
          : count - 1
        : (active + direction + count) % count;
    const chunk = view.chunks[index];
    if (!chunk) return;
    const first = chunk.changes[0];
    const last = chunk.changes.at(-1);
    for (const [editor, from, to] of [
      [
        view.a,
        chunk.fromA + (first?.fromA ?? 0),
        chunk.fromA + (last?.toA ?? 0),
      ],
      [
        view.b,
        chunk.fromB + (first?.fromB ?? 0),
        chunk.fromB + (last?.toB ?? 0),
      ],
    ] as const) {
      const start = Math.max(0, Math.min(from, editor.state.doc.length)),
        end = Math.max(start, Math.min(to, editor.state.doc.length));
      editor.dispatch({
        // The selection head controls the active line; keep it on the change.
        selection: { anchor: end, head: start },
        effects: EditorView.scrollIntoView(start, { y: "center" }),
      });
    }
    const removedOnly = chunk.changes.every(
      (change) => change.fromB === change.toB,
    );
    (removedOnly ? view.a : view.b).focus();
    setActive(index);
  }
  useEffect(() => {
    for (const editor of [merge.current?.a, merge.current?.b])
      editor?.dispatch({
        effects: appearance.current.reconfigure(editorTheme(dark)),
      });
  }, [dark]);
  useEffect(() => {
    if (!parent.current) return;
    const extensions = [
      lineNumbers(),
      appearance.current.of(editorTheme(dark)),
      drawSelection(),
      restoreScopeDecorations,
      highlightActiveLine(),
      EditorView.updateListener.of((update) => {
        if (
          update.transactions.some((transaction) =>
            transaction.effects.some((effect) =>
              effect.is(uncollapseUnchanged),
            ),
          )
        )
          setManuallyExpanded(true);
      }),
      json(),
      EditorView.theme({
        "&": { fontSize: "13px" },
        ".cm-scroller": { fontFamily: "ui-monospace, Consolas, monospace" },
        ".cm-gutters": { background: "var(--chrome)", color: "var(--muted)" },
      }),
    ];
    const view = new MergeView({
      parent: parent.current,
      a: {
        doc: before,
        extensions: [
          ...extensions,
          EditorState.readOnly.of(true),
          EditorView.editable.of(false),
          baselineSeparator.current.of(
            EditorState.lineSeparator.of(sourceLineSeparator(before)),
          ),
          EditorView.contentAttributes.of({
            "aria-label": "Saved version",
            role: "textbox",
            "aria-readonly": "true",
            "aria-multiline": "true",
            tabindex: "0",
          }),
        ],
      },
      b: {
        doc: sourceDocumentText(initialText.current),
        extensions: [
          ...extensions,
          separator.current.of(
            EditorState.lineSeparator.of(
              sourceLineSeparator(initialText.current),
            ),
          ),
          editable.current.of(
            preview || readOnly
              ? [EditorState.readOnly.of(true), EditorView.editable.of(false)]
              : [],
          ),
          history(),
          keymap.of([...defaultKeymap, ...historyKeymap]),
          EditorView.updateListener.of((update) => {
            if (update.docChanged) {
              const text = update.state.sliceDoc();
              draftRef.current = text;
              setDraft(text);
              callbacks.current.onChange?.(text);
              setActive(-1);
              // MergeView updates its chunks before notifying view listeners.
              queueMicrotask(() => {
                if (merge.current) setCount(merge.current.chunks.length);
              });
            }
          }),
          EditorView.contentAttributes.of({
            "aria-label": preview || readOnly
              ? "Current JSON changes"
              : "Current JSON draft",
            ...(preview || readOnly
              ? {
                  role: "textbox",
                  "aria-readonly": "true",
                  "aria-multiline": "true",
                }
              : {}),
            tabindex: "0",
          }),
        ],
      },
      revertControls: preview || readOnly ? undefined : "a-to-b",
      renderRevertControl: () => {
        const button = document.createElement("button");
        button.type = "button";
        button.textContent = "→";
        button.title = "Restore this change from saved version (undoable)";
        button.setAttribute(
          "aria-label",
          "Restore this changed region from saved version into draft",
        );
        const preview = (show: boolean) => {
          const view = merge.current;
          const chunk = view?.chunks[Number(button.dataset.chunk)];
          if (!view) return;
          view.a.dispatch({
            effects: restoreScope.of(
              show && chunk ? { from: chunk.fromA, to: chunk.toA } : null,
            ),
          });
          view.b.dispatch({
            effects: restoreScope.of(
              show && chunk ? { from: chunk.fromB, to: chunk.toB } : null,
            ),
          });
        };
        button.addEventListener("mouseenter", () => preview(true));
        button.addEventListener("mouseleave", () => preview(false));
        button.addEventListener("focus", () => preview(true));
        button.addEventListener("blur", () => preview(false));
        button.addEventListener("click", (event) => {
          // MergeView's default handler serializes through the baseline separator.
          // Copy Text directly so restored logical lines use the draft separator.
          event.preventDefault();
          event.stopPropagation();
          const view = merge.current;
          const index = Number(button.dataset.chunk);
          const chunk = view?.chunks[index];
          if (!view || !chunk || view.b.state.readOnly) return;
          view.b.dispatch({
            changes: sourceRestoreChange(
              view.a.state.doc,
              view.b.state.doc,
              chunk,
            ),
            userEvent: "revert",
          });
        });
        return button;
      },
      highlightChanges: true,
      gutter: true,
      collapseUnchanged: collapsed ? { margin: 3, minSize: 8 } : undefined,
      diffConfig: {
        override: (a, b) => {
          const result = compareReviewText(a, b);
          if (!result.complete)
            queueMicrotask(() => {
              if (merge.current) setComparisonLimited(true);
            });
          return result.changes;
        },
      },
    });
    merge.current = view;
    setCount(view.chunks.length);
    setActive(-1);
    return () => {
      view.destroy();
      merge.current = null;
    };
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- MergeView is built once; before, theme and collapse update via their own effects
  }, []);
  useEffect(() => {
    const editor = merge.current?.a;
    if (editor && editor.state.sliceDoc() !== before)
      editor.dispatch({
        changes: {
          from: 0,
          to: editor.state.doc.length,
          insert: sourceDocumentText(before),
        },
        effects: baselineSeparator.current.reconfigure(
          EditorState.lineSeparator.of(sourceLineSeparator(before)),
        ),
      });
    if (merge.current) setCount(merge.current.chunks.length);
    setActive(-1);
  }, [before]);
  useEffect(() => {
    merge.current?.reconfigure({
      collapseUnchanged: collapsed ? { margin: 3, minSize: 8 } : undefined,
    });
  }, [collapsed]);
  useEffect(() => {
    if (lastAfter.current === after) return;
    lastAfter.current = after;
    const view = merge.current?.b;
    if (!view) return;
    if (view.state.sliceDoc() !== after) {
      view.dispatch({
        changes: {
          from: 0,
          to: view.state.doc.length,
          insert: sourceDocumentText(after),
        },
        effects: separator.current.reconfigure(
          EditorState.lineSeparator.of(sourceLineSeparator(after)),
        ),
      });
    }
  }, [after]);
  useEffect(() => {
    if (preview || readOnly) return;
    setValidation(null);
    const timer = setTimeout(() => {
      const worker = new ValidationWorker();
      validator.current = worker;
      worker.onmessage = ({ data }) => {
        if (data.error) setError(data.error);
        else setValidation({ text: draft, diagnostics: data.diagnostics });
        worker.terminate();
      };
      worker.onerror = () => {
        setError(
          "Draft validation failed. Edit the draft to retry; changes have not been applied.",
        );
        worker.terminate();
      };
      worker.postMessage({ text: draft });
    }, 400);
    return () => {
      clearTimeout(timer);
      validator.current?.terminate();
    };
  }, [draft, preview, readOnly]);
  useEffect(() => {
    const view = merge.current;
    if (!view) return;
    const locked = preview || readOnly || busy || applying;
    view.b.dispatch({
      effects: editable.current.reconfigure([
        EditorState.readOnly.of(locked),
        EditorView.editable.of(!locked),
      ]),
    });
    view.reconfigure({
      revertControls: locked || comparisonLimited ? undefined : "a-to-b",
    });
  }, [busy, applying, comparisonLimited, preview, readOnly]);
  useEffect(() => {
    if (comparisonLimited)
      merge.current?.reconfigure({
        highlightChanges: false,
        gutter: false,
        collapseUnchanged: undefined,
        revertControls: undefined,
      });
  }, [comparisonLimited]);
  const valid =
    validation?.text === draft && validation.diagnostics.length === 0;
  async function apply() {
    if (!valid || busy || applying || !callbacks.current.onApply) return;
    setApplying(true);
    setError("");
    try {
      await callbacks.current.onApply(draftRef.current);
    } catch (error) {
      setError(error instanceof Error ? error.message : String(error));
    } finally {
      setApplying(false);
    }
  }
  function discard() {
    const editor = merge.current?.b;
    editor?.dispatch({
      changes: {
        from: 0,
        to: editor.state.doc.length,
        insert: sourceDocumentText(after),
      },
    });
  }
  return (
    <section className="diff-review" hidden={hidden}>
      <div className="diff-tools">
        <span>
          {comparisonLimited
            ? "Comparison unavailable"
            : count
              ? active >= 0
                ? `Change ${active + 1} of ${count}`
                : `${count} changed region${count === 1 ? "" : "s"}`
              : formattingOnly
                ? "Formatting changes only"
                : "No changes"}
        </span>
        <button
          disabled={comparisonLimited}
          onClick={() => {
            if (collapsed && manuallyExpanded) {
              // Rebuild collapsed ranges without expanding the other hidden regions.
              merge.current?.reconfigure({
                collapseUnchanged: { margin: 3, minSize: 8 },
              });
            } else setCollapsed(!collapsed);
            setManuallyExpanded(false);
          }}
        >
          {collapsed && !manuallyExpanded
            ? "Show unchanged lines"
            : "Hide unchanged lines"}
        </button>
        {controls}
        <div className="spacer" />
        {(draft !== after || applyUnchangedDraft) && (
          <>
            <button
              title={
                !valid
                  ? "Checking the draft; invalid JSON cannot be applied."
                  : "Apply draft as one undoable document change"
              }
              disabled={!valid || busy || applying || !onApply}
              onClick={() => void apply()}
            >
              {applyUnchangedDraft ? "Apply merge" : "Apply changes"}
            </button>
            <button
              disabled={draft === after || busy || applying}
              onClick={discard}
            >
              Discard draft
            </button>
          </>
        )}
        <div
          className="diff-navigation"
          role="group"
          aria-label="Change navigation"
        >
          <button
            disabled={!count || comparisonLimited}
            onClick={() => jump(-1)}
          >
            Previous change
          </button>
          <button
            disabled={!count || comparisonLimited}
            onClick={() => jump(1)}
          >
            Next change
          </button>
        </div>
      </div>
      {comparisonLimited && (
        <p role="alert">
          This comparison exceeded its accuracy budget. Highlighting and restore
          are paused; reopen Review to compare again.
        </p>
      )}
      {error && <p role="alert">{error}</p>}

      <div className="diff-headings">
        <strong>{beforeLabel}</strong>
        <div className="diff-heading">
          <strong>{afterLabel ?? (preview ? "Current" : "Current draft")}</strong>
          {preview && (
            <span className="diff-heading-note">
              <span aria-hidden="true">· </span>formatting ignored
            </span>
          )}
        </div>
      </div>
      <div className="diff-host" ref={parent} />
      {validation?.text === draft && validation.diagnostics.length > 0 && (
        <p className="diff-error" role="alert">
          Cannot apply: {validation.diagnostics[0].message} (line{" "}
          {validation.diagnostics[0].line}, column{" "}
          {validation.diagnostics[0].column})
        </p>
      )}
    </section>
  );
}
