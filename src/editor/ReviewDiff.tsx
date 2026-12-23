import { copyActions } from "./copyActions";
import type { CopyRegion } from "./alignedJson";
import { foldTrack } from "./foldTrack";
import { createPortal } from "react-dom";
import { editorTheme } from "./editorTheme";
import { alignedChanges, compareReviewText } from "./reviewComparison";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import ReviewFormatWorker from "./reviewFormat.worker?worker&inline";
import type { PreparedReview } from "./reviewFormat";
import { MergeView, presentableDiff } from "@codemirror/merge";
import {
  diffContextLines,
  diffEditorLayout,
  jumpToDiffRegion,
  mergeChoiceContextLines,
  pinDiffPositions,
  pairedFolds,
  useDiffContext,
} from "./diffContext";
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
  sourceOffsetMapper,
} from "./sourceText";
import {
  setSourceChoices,
  sourceChoiceGutter,
  type SourceChoice,
} from "./sourceChoices";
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

export type SourceContext = {
  left?: { from: number; to: number };
  right?: { from: number; to: number };
  reveal?: "left" | "right";
  visible: boolean;
};

type ReviewProps = {
  sourceContext?: SourceContext;
  sourceChoices?: Record<"left" | "right", readonly SourceChoice[]>;
  dark: boolean;
  readOnly?: boolean;
  beforeLabel?: string;
  afterLabel?: string;
  applyUnchangedDraft?: boolean;
  applyTarget?: HTMLElement | null;
  applyLabel?: string;
  compact?: boolean;
  hideFormatSwitch?: boolean;
  alignKeys?: boolean;
  onCopyRegion?: (region: CopyRegion) => void;
  startInExactText?: boolean;
  onFormattingUnavailable?: () => void;
  before: string;
  after: string;
  initialDraft?: string;
  onChange?: (draft: string) => void;
  onApply?: (draft: string) => Promise<void>;
  busy?: boolean;
};

export default function ReviewDiff(props: ReviewProps) {
  const { before, after } = props;
  const showSource = !!props.sourceContext;
  const [draft, setDraft] = useState(props.initialDraft ?? after);
  const [mode, setMode] = useState<"pending" | "json" | "text">(
    showSource ||
      props.startInExactText ||
      (props.initialDraft ?? after) !== after
      ? "text"
      : "pending",
  );
  const onFormattingUnavailable = useRef(props.onFormattingUnavailable);
  onFormattingUnavailable.current = props.onFormattingUnavailable;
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
    if (showSource) return;
    let worker: Worker | undefined;
    let active = true;
    const finish = (result: PreparedReview | null) => {
      worker?.terminate();
      if (!active) return;
      setPrepared({ before, draft, result });
      if (!result) onFormattingUnavailable.current?.();
      setMode((current) =>
        current === "pending" ? (result ? "json" : "text") : current,
      );
    };
    const timer = window.setTimeout(() => {
      worker = new ReviewFormatWorker();
      worker.onmessage = ({ data }: MessageEvent<PreparedReview | null>) =>
        finish(data);
      worker.onerror = () => finish(null);
      worker.postMessage({ before, after: draft, alignKeys: props.alignKeys });
    }, 120);
    return () => {
      active = false;
      clearTimeout(timer);
      worker?.terminate();
    };
  }, [showSource, before, draft, props.alignKeys]);
  const current = prepared?.before === before && prepared.draft === draft;
  const preview = current ? prepared.result : null;
  const exactText = mode === "text" || (mode === "json" && current && !preview);
  useEffect(() => {
    if (!focusSwitch.current) return;
    const control = exactText ? exactSwitch.current : previewSwitch.current;
    control?.focus();
    focusSwitch.current = false;
  }, [exactText]);
  function switchFormat(checked: boolean) {
    focusSwitch.current = true;
    setTextOpened(true);
    setMode(checked ? "text" : "json");
  }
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
      onClick={() => switchFormat(checked)}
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
      {props.hideFormatSwitch && exactText && (
        <p className="diff-preparing" role="status">
          Formatting comparison is unavailable. Showing exact text.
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
          controls={
            showSource || props.hideFormatSwitch ? null : formatSwitch(false)
          }
        />
      )}
      {mode === "json" && preview && (
        <ComparisonView
          before={preview.before}
          after={preview.after}
          dark={props.dark}
          beforeLabel={props.beforeLabel}
          afterLabel={
            props.applyUnchangedDraft ? "Result preview" : props.afterLabel
          }
          preview
          alignKeys={props.alignKeys}
          onCopyRegion={draft === after ? props.onCopyRegion : undefined}
          compact={props.compact}
          formattingOnly={before !== draft && preview.before === preview.after}
          controls={
            props.hideFormatSwitch ? null : (
              <>
                {formatSwitch(true)}
                {props.applyUnchangedDraft && (
                  <button onClick={() => switchFormat(true)}>
                    Edit result
                  </button>
                )}
              </>
            )
          }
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
  applyTarget,
  applyLabel,
  compact = false,
  preview = false,
  alignKeys = false,
  onCopyRegion,
  formattingOnly = false,
  controls,
  sourceContext,
  sourceChoices,
}: ReviewProps & {
  hidden?: boolean;
  preview?: boolean;
  formattingOnly?: boolean;
  controls?: ReactNode;
}) {
  const parent = useRef<HTMLDivElement>(null),
    merge = useRef<MergeView | null>(null);
  const copy = useRef(onCopyRegion);
  copy.current = onCopyRegion;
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
  const [active, setActive] = useState(-1);
  const showSource = sourceContext !== undefined;
  const leftOffset = useMemo(
    () => sourceOffsetMapper(showSource ? before : ""),
    [before, showSource],
  );
  const rightOffset = useMemo(
    () => sourceOffsetMapper(showSource ? after : ""),
    [after, showSource],
  );
  const foldLines = showSource ? mergeChoiceContextLines : diffContextLines;
  const context = useDiffContext(merge, comparisonLimited, foldLines);
  function jump(direction: number) {
    const view = merge.current;
    if (!view) return;
    const index = jumpToDiffRegion(view, active, direction);
    if (index !== undefined) setActive(index);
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
      ...(showSource ? sourceChoiceGutter : []),
      lineNumbers(),
      foldTrack,
      ...(preview && alignKeys ? [pairedFolds(merge)] : []),
      appearance.current.of(editorTheme(dark)),
      drawSelection(),
      restoreScopeDecorations,
      highlightActiveLine(),
      context.observe,
      json(),
      diffEditorLayout,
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
            "aria-label": compact ? beforeLabel : "Saved version",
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
            "aria-label":
              compact && afterLabel
                ? afterLabel
                : preview || readOnly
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
      revertControls:
        (preview || readOnly) && !onCopyRegion ? undefined : "a-to-b",
      renderRevertControl: () => {
        if (alignKeys)
          return copyActions((index, forward) => {
            const view = merge.current;
            const chunk = view?.chunks[index];
            if (!view || !chunk) return;
            const doc = view.a.state.doc;
            const first = doc.lineAt(Math.min(chunk.fromA, doc.length)).number;
            const last = doc.lineAt(
              Math.min(doc.length, Math.max(chunk.fromA, chunk.toA - 1)),
            ).number;
            copy.current?.({ first, last, forward });
          });
        const button = document.createElement("button");
        button.type = "button";
        button.textContent = "→";
        button.title = compact
          ? "Use this change from the file"
          : "Restore this change from saved version (undoable)";
        button.setAttribute(
          "aria-label",
          compact
            ? "Copy this change from the file to the result"
            : "Restore this changed region from saved version into draft",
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
        button.addEventListener("mousedown", (event) =>
          event.stopPropagation(),
        );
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
      collapseUnchanged: foldLines,
      diffConfig: {
        override: (a, b) => {
          if (preview && alignKeys) return alignedChanges(a, b);
          const result = compareReviewText(a, b);
          if (showSource) {
            const changes = result.complete
              ? result.changes
              : presentableDiff(a, b, { scanLimit: 1400, timeout: 80 });
            return pinDiffPositions(
              changes,
              sourceChoices?.left.map((choice) =>
                leftOffset(choice.position),
              ) ?? [],
              sourceChoices?.right.map((choice) =>
                rightOffset(choice.position),
              ) ?? [],
              a.length,
              b.length,
            );
          }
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
      revertControls:
        (locked && !onCopyRegion) || comparisonLimited ? undefined : "a-to-b",
    });
  }, [busy, applying, comparisonLimited, preview, readOnly, onCopyRegion]);
  useEffect(() => {
    if (comparisonLimited)
      merge.current?.reconfigure({
        highlightChanges: false,
        gutter: false,
        collapseUnchanged: undefined,
        revertControls: undefined,
      });
  }, [comparisonLimited]);
  useEffect(() => {
    const view = merge.current;
    if (!sourceContext?.visible || !view) return;
    for (const [editor, offset, side] of [
      [view.a, leftOffset, "left"],
      [view.b, rightOffset, "right"],
    ] as const) {
      const span = sourceContext[side];
      const range = span
        ? { from: offset(span.from), to: offset(span.to) }
        : null;
      editor.dispatch({
        effects: [
          restoreScope.of(range),
          ...(range && sourceContext.reveal === side
            ? [
                EditorView.scrollIntoView(range.from, {
                  y: "center",
                  x: "nearest",
                }),
              ]
            : []),
        ],
      });
    }
  }, [leftOffset, rightOffset, sourceContext]);
  useEffect(() => {
    const view = merge.current;
    if (!view || !sourceChoices) return;
    for (const [editor, offset, choices] of [
      [view.a, leftOffset, sourceChoices.left],
      [view.b, rightOffset, sourceChoices.right],
    ] as const) {
      editor.dispatch({
        effects: setSourceChoices.of(
          choices.map((choice) => ({
            ...choice,
            position: offset(choice.position),
          })),
        ),
      });
    }
  }, [leftOffset, rightOffset, sourceChoices]);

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
  const applyButton = (draft !== after || applyUnchangedDraft) && (
    <button
      className={applyUnchangedDraft ? "primary" : undefined}
      title={
        valid
          ? "Apply as one undoable change"
          : "Valid JSON is required to apply changes"
      }
      disabled={!valid || busy || applying || !onApply}
      onClick={() => void apply()}
    >
      {applyLabel ?? (applyUnchangedDraft ? "Apply result" : "Apply changes")}
    </button>
  );
  return (
    <section
      className={alignKeys ? "diff-review compare-source" : "diff-review"}
      hidden={hidden}
    >
      {!sourceContext && (
        <div className="diff-tools">
          <span>
            {comparisonLimited
              ? "Comparison unavailable"
              : count
                ? active >= 0
                  ? `Change ${active + 1} of ${count}`
                  : `${count} changed region${count === 1 ? "" : "s"}`
                : formattingOnly
                  ? alignKeys
                    ? "Same values · formatting or key order differs"
                    : "Formatting changes only"
                  : "No changes"}
          </span>
          <button
            disabled={comparisonLimited}
            onClick={() => context.toggle(active)}
          >
            {context.label}
          </button>
          {controls}
          <div className="spacer" />
          {applyTarget === undefined && applyButton}
          {applyTarget && createPortal(applyButton, applyTarget)}
          {draft !== after && (
            <button disabled={busy || applying} onClick={discard}>
              {applyUnchangedDraft ? "Reset result" : "Discard draft"}
            </button>
          )}
          {(!compact || count > 1 || (alignKeys && count > 0)) && (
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
          )}
        </div>
      )}
      {comparisonLimited && (
        <p role="alert">
          {compact
            ? "This comparison is too large to highlight accurately. You can still read the text in both panes."
            : "This comparison exceeded its accuracy budget. Highlighting and restore are paused; reopen Review to compare again."}
        </p>
      )}
      {error && <p role="alert">{error}</p>}

      {sourceContext && !comparisonLimited && (
        <div className="merge-source-headings">
          <button onClick={() => context.toggle(-1)}>{context.label}</button>
        </div>
      )}
      <div className="diff-headings">
        <strong>{beforeLabel}</strong>
        <div className="diff-heading">
          <strong>
            {afterLabel ?? (preview ? "Current" : "Current draft")}
          </strong>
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
