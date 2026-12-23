import { foldTrack } from "./foldTrack";
import { useEffect, useRef, useState } from "react";
import { MergeView } from "@codemirror/merge";
import { getLocation } from "jsonc-parser";
import {
  diffContextLines,
  diffEditorLayout,
  jumpToDiffRegion,
  useDiffContext,
} from "./diffContext";
import { defaultKeymap, history, historyKeymap } from "@codemirror/commands";
import { json } from "@codemirror/lang-json";
import {
  defaultHighlightStyle,
  syntaxHighlighting,
} from "@codemirror/language";
import { Compartment, EditorState, Transaction } from "@codemirror/state";
import {
  EditorView,
  drawSelection,
  highlightActiveLine,
  keymap,
  lineNumbers,
} from "@codemirror/view";
import { compareReviewText } from "./reviewComparison";
import { editorTheme } from "./editorTheme";
import {
  sourceDocumentText,
  sourceLineSeparator,
  sourceRestoreChange,
  sourceTextMatches,
} from "./sourceText";

const sourceExtensions = [
  lineNumbers(),
  foldTrack,
  drawSelection(),
  highlightActiveLine(),
  diffEditorLayout,
  json(),
  syntaxHighlighting(defaultHighlightStyle, { fallback: true }),
  keymap.of([...historyKeymap, ...defaultKeymap]),
];

type SoloSourceProps = {
  text: string;
  label: string;
  dark: boolean;
  busy: boolean;
  onEdit: (text: string) => void;
};

function sourceAppearance(dark: boolean, busy: boolean) {
  return [
    editorTheme(dark),
    EditorState.readOnly.of(busy),
    EditorView.editable.of(!busy),
  ];
}

export function CompareSingleSource({
  text,
  label,
  dark,
  busy,
  onEdit,
}: SoloSourceProps) {
  const parent = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView>(null);
  const callback = useRef(onEdit);
  callback.current = onEdit;
  const syncing = useRef(false);
  const initial = useRef({ text, label, dark, busy });
  const configuration = useRef(new Compartment());
  const separator = useRef(new Compartment());
  useEffect(() => {
    if (!parent.current) return;
    const start = initial.current;
    const editor = new EditorView({
      parent: parent.current,
      doc: start.text,
      extensions: [
        ...sourceExtensions,
        history(),
        configuration.current.of(sourceAppearance(start.dark, start.busy)),
        separator.current.of(
          EditorState.lineSeparator.of(sourceLineSeparator(start.text)),
        ),
        EditorView.contentAttributes.of({ "aria-label": start.label }),
        EditorView.updateListener.of((update) => {
          if (update.docChanged && !syncing.current)
            callback.current(update.state.sliceDoc());
        }),
      ],
    });
    view.current = editor;
    return () => {
      view.current = null;
      editor.destroy();
    };
  }, []);

  useEffect(() => {
    const editor = view.current;
    if (!editor) return;
    const lineSeparator = sourceLineSeparator(text);
    if (
      editor.state.lineBreak === lineSeparator &&
      sourceTextMatches(editor.state, text)
    )
      return;
    syncing.current = true;
    try {
      editor.dispatch({
        changes: {
          from: 0,
          to: editor.state.doc.length,
          insert: sourceDocumentText(text),
        },
        effects: separator.current.reconfigure(
          EditorState.lineSeparator.of(lineSeparator),
        ),
        annotations: Transaction.addToHistory.of(false),
      });
    } finally {
      syncing.current = false;
    }
  }, [text]);

  useEffect(() => {
    view.current?.dispatch({
      effects: configuration.current.reconfigure(sourceAppearance(dark, busy)),
    });
  }, [dark, busy]);

  return <div className="compare-single-source" ref={parent} />;
}

export function CompareSource({
  left,
  right,
  leftId,
  rightId,
  hidden,
  dark,
  leftBusy,
  rightBusy,
  onEdit,
}: {
  left: string;
  right: string;
  leftId: number;
  rightId: number;
  hidden: boolean;
  dark: boolean;
  leftBusy: boolean;
  rightBusy: boolean;
  onEdit: (side: "left" | "right", text: string) => void;
}) {
  const host = useRef<HTMLDivElement>(null);
  const merge = useRef<MergeView | null>(null);
  const callback = useRef(onEdit);
  callback.current = onEdit;
  const initial = useRef({ left, right });
  const separators = useRef({
    left: new Compartment(),
    right: new Compartment(),
  });
  const editability = useRef({
    left: new Compartment(),
    right: new Compartment(),
  });
  const theme = useRef(new Compartment());
  const histories = useRef({
    left: new Compartment(),
    right: new Compartment(),
  });
  const historyIds = useRef({ left: leftId, right: rightId });
  const [limited, setLimited] = useState(false);
  const [count, setCount] = useState(0);
  const [active, setActive] = useState(-1);
  const repairing = useRef(false);
  const context = useDiffContext(merge, limited);
  const [locations, setLocations] = useState<string[]>([]);

  useEffect(() => {
    if (!host.current) return;
    let live = true;
    let complete = true;
    const editor = (side: "left" | "right") => ({
      doc: initial.current[side],
      extensions: [
        separators.current[side].of(
          EditorState.lineSeparator.of(
            sourceLineSeparator(initial.current[side]),
          ),
        ),
        editability.current[side].of([]),
        theme.current.of([]),
        ...sourceExtensions,
        context.observe,
        histories.current[side].of(history()),
        EditorView.contentAttributes.of({
          "aria-label":
            side === "left" ? "Left JSON source" : "Right JSON source",
        }),
        EditorView.updateListener.of((update) => {
          if (!update.docChanged) return;
          if (!repairing.current)
            callback.current(side, update.state.sliceDoc());
          queueMicrotask(() => {
            if (!live) return;
            setCount(merge.current?.chunks.length ?? 0);
            setActive(-1);
            setLocations([]);
          });
        }),
      ],
    });
    const view = new MergeView({
      parent: host.current,
      a: editor("left"),
      b: editor("right"),
      highlightChanges: true,
      gutter: true,
      collapseUnchanged: diffContextLines,
      revertControls: "a-to-b",
      renderRevertControl: () => {
        const actions = document.createElement("div");
        actions.className = "compare-copy-actions";
        actions.addEventListener("mousedown", (event) =>
          event.stopPropagation(),
        );
        for (const forward of [false, true]) {
          const button = document.createElement("button");
          button.type = "button";
          button.textContent = forward ? "→" : "←";
          button.title = forward ? "Copy block to right" : "Copy block to left";
          button.setAttribute("aria-label", button.title);
          button.onclick = (event) => {
            event.preventDefault();
            event.stopPropagation();
            const comparison = merge.current;
            const chunk = comparison?.chunks[Number(actions.dataset.chunk)];
            if (!comparison || !chunk || !complete) return;
            const from = forward ? comparison.a : comparison.b;
            const to = forward ? comparison.b : comparison.a;
            if (to.state.readOnly) return;
            const range = forward
              ? chunk
              : {
                  fromA: chunk.fromB,
                  toA: chunk.toB,
                  fromB: chunk.fromA,
                  toB: chunk.toA,
                };
            to.dispatch({
              changes: sourceRestoreChange(from.state.doc, to.state.doc, range),
              userEvent: "input.copyChange",
            });
          };
          actions.append(button);
        }
        return actions;
      },
      diffConfig: {
        override: (before, after) => {
          const result = compareReviewText(before, after);
          complete &&= result.complete;
          queueMicrotask(() => {
            if (live) setLimited(!complete);
          });
          return result.changes;
        },
      },
    });
    merge.current = view;
    setCount(view.chunks.length);
    return () => {
      live = false;
      merge.current = null;
      view.destroy();
    };
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- MergeView is created once; context.observe only updates React state.
  }, []);

  useEffect(() => {
    const view = merge.current;
    if (!view) return;
    repairing.current = true;
    try {
      for (const [side, editor, value, id] of [
        ["left", view.a, left, leftId],
        ["right", view.b, right, rightId],
      ] as const) {
        if (historyIds.current[side] !== id) {
          editor.dispatch({ effects: histories.current[side].reconfigure([]) });
          editor.dispatch({
            effects: histories.current[side].reconfigure(history()),
          });
          historyIds.current[side] = id;
        }
        const separator = sourceLineSeparator(value);
        if (
          editor.state.lineBreak !== separator ||
          !sourceTextMatches(editor.state, value)
        ) {
          editor.dispatch({
            changes: {
              from: 0,
              to: editor.state.doc.length,
              insert: sourceDocumentText(value),
            },
            effects: separators.current[side].reconfigure(
              EditorState.lineSeparator.of(separator),
            ),
            annotations: Transaction.addToHistory.of(false),
          });
        }
      }
    } finally {
      repairing.current = false;
    }
  }, [left, right, leftId, rightId]);

  useEffect(() => {
    const view = merge.current;
    if (!view) return;
    for (const [side, editor, locked] of [
      ["left", view.a, leftBusy],
      ["right", view.b, rightBusy],
    ] as const) {
      editor.dispatch({
        effects: [
          theme.current.reconfigure(editorTheme(dark)),
          editability.current[side].reconfigure([
            EditorState.readOnly.of(locked),
            EditorView.editable.of(!locked),
          ]),
        ],
      });
    }
  }, [dark, leftBusy, rightBusy]);

  useEffect(() => {
    if (limited)
      merge.current?.reconfigure({
        highlightChanges: false,
        gutter: false,
        revertControls: undefined,
      });
  }, [limited]);

  useEffect(() => {
    if (!hidden) {
      merge.current?.a.requestMeasure();
      merge.current?.b.requestMeasure();
    }
  }, [hidden]);

  function jump(direction: number) {
    const view = merge.current;
    if (!view) return;
    const index = jumpToDiffRegion(view, active, direction);
    if (index === undefined) return;
    setActive(index);
    // Long lines can hide their enclosing key well to the left of the change.
    const chunk = view.chunks[index];
    const first = chunk.changes[0];
    const paths = [
      [
        "Left",
        view.a,
        chunk.fromA + (first?.fromA ?? 0),
        first?.fromA !== first?.toA,
      ],
      [
        "Right",
        view.b,
        chunk.fromB + (first?.fromB ?? 0),
        first?.fromB !== first?.toB,
      ],
    ] as const;
    setLocations(
      paths.flatMap(([side, editor, position, hasText]) => {
        const { doc } = editor.state;
        if (
          !hasText ||
          position > doc.length ||
          doc.length > 2 * 1024 * 1024 ||
          position - doc.lineAt(position).from < 80
        )
          return [];
        const { path } = getLocation(
          doc.toString().replace(/^\uFEFF/, " "),
          position,
        );
        return path.length && path.at(-1) !== ""
          ? [
              `${side} /${path.map((key) => String(key).replaceAll("~", "~0").replaceAll("/", "~1")).join("/")}`,
            ]
          : [];
      }),
    );
  }

  return (
    <section className="diff-review compare-source" hidden={hidden}>
      <div className="diff-tools">
        <span role="status">
          {limited
            ? "Comparison unavailable"
            : active >= 0
              ? `Change ${active + 1} of ${count}`
              : count
                ? `${count} changed region${count === 1 ? "" : "s"}`
                : "No changes"}
        </span>
        <button disabled={limited} onClick={() => context.toggle(active)}>
          {context.label}
        </button>
        <div className="spacer" />
        <div
          className="diff-navigation"
          role="group"
          aria-label="Change navigation"
        >
          <button disabled={limited || !count} onClick={() => jump(-1)}>
            Previous change
          </button>
          <button disabled={limited || !count} onClick={() => jump(1)}>
            Next change
          </button>
        </div>
      </div>
      {limited && (
        <p role="alert">
          These files are too different to highlight accurately. Both sources
          are available to read and edit.
        </p>
      )}
      {!!locations.length && !limited && (
        <div
          className="compare-change-location"
          aria-label="First change in this region"
        >
          {locations.map((path) => (
            <code key={path}>{path}</code>
          ))}
        </div>
      )}
      <div className="diff-host" ref={host} />
    </section>
  );
}
