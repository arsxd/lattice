import { closeSearchPanel, openSearchPanel, search, searchKeymap, searchPanelOpen } from "@codemirror/search";
import { sourceFindPanel } from "./sourceFind";
import { closeBrackets, closeBracketsKeymap } from "@codemirror/autocomplete";
import { resetSourceFocus, sourceFocus, sourceFolding, toggleSourceFocus } from "./sourceFocus";
import { sourceDiagnostics } from "./sourceDiagnostics";
import { editorTheme } from "./editorTheme";
import { sourceDocumentText, sourceLineSeparator, sourceTextMatches } from "./sourceText";
import { sourceRawRangeToDocument } from "./sourceScope";
import { useEffect, useRef, useState } from "react";
import {
  EditorState,
  StateEffect,
  StateField,
  Transaction,
  Compartment,
} from "@codemirror/state";
import {
  EditorView,
  ViewPlugin,
  lineNumbers,
  Decoration,
  GutterMarker,
  gutter,
  drawSelection,
  highlightActiveLine,
  highlightActiveLineGutter,
  keymap,
} from "@codemirror/view";
import {
  history,
  historyKeymap,
  isolateHistory,
  redo,
  defaultKeymap,
  indentWithTab,
} from "@codemirror/commands";
import {
  syntaxHighlighting,
  defaultHighlightStyle,
  foldable, foldedRanges, foldEffect, unfoldEffect, foldKeymap,
  unfoldAll, foldInside, forceParsing,
  syntaxTree, indentOnInput, indentUnit, bracketMatching,
} from "@codemirror/language";
import { json } from "@codemirror/lang-json";
const sourceLocation = StateEffect.define<{
  from: number;
  to: number;
} | null>();
const sourceLocationField = StateField.define<{
  from: number;
  to: number;
} | null>({
  create: () => null,
  update(location, transaction) {
    if (transaction.docChanged && location) {
      const from = transaction.changes.mapPos(location.from, -1);
      const to = transaction.changes.mapPos(location.to, 1);
      location = from < to ? { from, to } : null;
    }
    for (const effect of transaction.effects)
      if (effect.is(sourceLocation)) location = effect.value;
    return location;
  },
  provide: (field) =>
    EditorView.decorations.compute([field], (state) => {
      const location = state.field(field);
      if (!location || location.from >= location.to) return Decoration.none;
      return Decoration.set([
        Decoration.mark({ class: "source-cell-location" }).range(location.from, location.to),
      ]);
    }),
});

function enclosingBlock(state: EditorState, pos: number) {
  const tree = syntaxTree(state);
  for (let node = tree.resolveInner(pos, 1); node; node = node.parent!) {
    if ((node.name === "Array" || node.name === "Object") &&
        state.doc.lineAt(node.from).number !== state.doc.lineAt(node.to).number)
      return node;
  }
  return null;
}

function foldedOnLine(state: EditorState, from: number, to: number) {
  const cursor = foldedRanges(state).iter(from);
  return cursor.value && cursor.from >= from && cursor.from <= to
    ? { from: cursor.from, to: cursor.to } : null;
}

function allSourceFolded(state: EditorState) {
  const document = syntaxTree(state).topNode;
  const root = document.getChild("Object") ?? document.getChild("Array");
  const range = root && foldInside(root);
  if (!range) return false;
  const cursor = foldedRanges(state).iter(range.from);
  return !!cursor.value && cursor.from === range.from && cursor.to === range.to;
}

function foldSourceRecursively(editor: EditorView) {
  const { state } = editor;
  const effects: StateEffect<unknown>[] = [];
  syntaxTree(state).iterate({
    enter(node) {
      if (node.name !== "Object" && node.name !== "Array") return;
      if (state.doc.lineAt(node.from).number === state.doc.lineAt(node.to).number)
        return false;
      const range = foldInside(node.node);
      if (range && !node.node.lastChild?.type.isError)
        effects.push(foldEffect.of(range));
    },
  });
  if (!effects.length) return false;
  if (state.field(sourceFocus)) unfoldAll(editor);
  editor.dispatch({ effects: [...effects, resetSourceFocus] });
  return true;
}

class FoldGuide extends GutterMarker {
  constructor(
    readonly rail: string,
    readonly activeRail: string,
    readonly exit: string,
    readonly control: string,
  ) {
    super();
  }

  eq(other: FoldGuide) {
    return this.rail === other.rail && this.activeRail === other.activeRail &&
      this.exit === other.exit && this.control === other.control;
  }

  toDOM() {
    const guide = document.createElement("span");
    guide.className = `fold-guide ${this.exit}`;
    for (const style of [this.rail, this.activeRail]) {
      if (!style) continue;
      const rail = document.createElement("span");
      rail.className = `fold-rail ${style}`;
      guide.append(rail);
    }
    if (this.control) {
      const box = document.createElement("span");
      box.className = `fold-box ${this.control}`;
      const collapsed = this.control.includes("closed");
      box.textContent = collapsed ? "+" : "−";
      box.title = collapsed ? "Expand section" : "Collapse section";
      guide.append(box);
    }
    return guide;
  }
}

const setHoveredFold = StateEffect.define<{ from: number; to: number } | null>();
const hoveredFold = StateField.define<{ from: number; to: number } | null>({
  create: () => null,
  update(range, transaction) {
    if (transaction.docChanged) range = null;
    for (const effect of transaction.effects) {
      if (effect.is(setHoveredFold)) range = effect.value;
    }
    return range;
  },
});

const clearFoldHover = ViewPlugin.fromClass(class {
  clear = (event: Event) => {
    if (event.type === "pointermove" && event.target instanceof Element &&
        event.target.closest(".fold-box")) return;
    if (this.view.state.field(hoveredFold))
      this.view.dispatch({ effects: setHoveredFold.of(null) });
  };

  constructor(readonly view: EditorView) {
    view.dom.addEventListener("pointermove", this.clear);
    view.dom.addEventListener("pointerleave", this.clear);
  }

  destroy() {
    this.view.dom.removeEventListener("pointermove", this.clear);
    this.view.dom.removeEventListener("pointerleave", this.clear);
  }
});

const sourceFolds = gutter({
  class: "source-fold-track",
  lineMarker(view, line) {
    const { state } = view;
    const row = state.doc.lineAt(line.from);
    const folded = foldedOnLine(state, row.from, row.to);
    const open = !folded && foldable(state, row.from, row.to);
    const firstToken = row.from + (row.text.match(/^\s*/)?.[0].length ?? 0);
    const block = enclosingBlock(state, firstToken);
    if (!folded && !open && !block) return null;

    let continuesAbove = false;
    let continuesBelow = false;
    let closesBlock = false;
    for (let node = block; node; node = node.parent) {
      if (node.name !== "Object" && node.name !== "Array") continue;
      const first = state.doc.lineAt(node.from).number;
      const last = state.doc.lineAt(node.to).number;
      continuesAbove ||= first < row.number;
      continuesBelow ||= last > row.number && node.from !== (folded && folded.from - 1);
      closesBlock ||= first < row.number && last === row.number;
    }

    const current = state.field(hoveredFold);
    const active = current && row.to >= current.from && row.from <= current.to;
    const activeStart = active && row.from <= current.from;
    const activeEnd = active && row.to >= current.to && !folded;
    const activeRail = active && !(activeStart && folded)
      ? `active ${activeStart ? "starts" : ""} ${activeEnd ? "ends" : ""}`
      : "";

    return new FoldGuide(
      continuesAbove || continuesBelow
        ? `${continuesAbove ? "" : "starts"} ${continuesBelow ? "" : "ends"}`
        : "",
      activeRail,
      activeEnd ? "active-exit" : closesBlock ? "exit" : "",
      folded || open ? `${folded ? "closed" : "open"} ${active ? "active" : ""}` : "",
    );
  },
  lineMarkerChange: (update) =>
    update.docChanged ||
    update.startState.field(hoveredFold) !== update.state.field(hoveredFold) ||
    syntaxTree(update.startState) !== syntaxTree(update.state) ||
    foldedRanges(update.startState) !== foldedRanges(update.state),
  domEventHandlers: {
    pointermove(view, line, event) {
      if (!(event.target instanceof Element) || !event.target.closest(".fold-box"))
        return false;
      const row = view.state.doc.lineAt(line.from);
      const range = foldedOnLine(view.state, row.from, row.to)
        ? { from: row.to, to: row.to }
        : foldable(view.state, row.from, row.to);
      const current = view.state.field(hoveredFold);
      if (range && (current?.from !== range.from || current.to !== range.to))
        view.dispatch({ effects: setHoveredFold.of(range) });
      return false;
    },
    click(view, line) {
      const row = view.state.doc.lineAt(line.from);
      const folded = foldedOnLine(view.state, row.from, row.to);
      const range = folded || foldable(view.state, row.from, row.to);
      if (!range) return false;
      view.dispatch({ effects: [setHoveredFold.of(null), (folded ? unfoldEffect : foldEffect).of(range)] });
      return true;
    },
  },
});

export function SourceEditor({
  value,
  dark,
  onChange,
  target,
  onFormatReady,
  formatSource,
  wrapLines,
  onWrapLinesChange,
  onNotice,
  onLocateReady,
  onFindToggleReady,
  onFoldAllReady,
  onFoldAllChange,
  onFindOpenChange,
  onOpenSelection,
  selectionScopeLabel,
}: {
  value: string;
  dark: boolean;
  wrapLines: boolean;
  onFoldAllReady: (toggle: (() => void) | null) => void;
  onFoldAllChange: (folded: boolean) => void;
  onFindToggleReady: (toggle: (() => void) | null) => void;
  onFindOpenChange: (open: boolean) => void;
  onLocateReady: (locate: (() => void) | null) => void;
  onOpenSelection?: () => void;
  selectionScopeLabel: string;
  onWrapLinesChange: (wrap: boolean) => void;
  onNotice: (notice: string) => void;
  onFormatReady: (
    format: ((action: "pretty" | "compact" | "minify") => Promise<void>) | null,
  ) => void;
  formatSource: (
    text: string,
    action: "pretty" | "compact" | "minify",
  ) => Promise<string>;
  target?: { from: number; to: number; id: number } | null;
  onChange: (text: string) => void;
}) {
  const parent = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView>(null);
  const syncing = useRef(false);
  const appearance = useRef(new Compartment());
  const wrapping = useRef(new Compartment());
  const lineSeparator = useRef(new Compartment());
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const menuElement = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!menu) return;
    const element = menuElement.current;
    if (element) {
      element.style.left = `${Math.max(4, Math.min(menu.x, window.innerWidth - element.offsetWidth - 4))}px`;
      element.style.top = `${Math.max(4, Math.min(menu.y, window.innerHeight - element.offsetHeight - 4))}px`;
      element.querySelector("button")?.focus({ preventScroll: true });
    }
    const dismiss = (event: Event) => {
      if (event.target instanceof Node && !element?.contains(event.target))
        setMenu(null);
    };
    document.addEventListener("pointerdown", dismiss, true);
    document.addEventListener("focusin", dismiss);
    return () => {
      document.removeEventListener("pointerdown", dismiss, true);
      document.removeEventListener("focusin", dismiss);
    };
  }, [menu]);
  const callback = useRef(onChange);
  callback.current = onChange;
  const notice = useRef(onNotice);
  notice.current = onNotice;
  const formatter = useRef(formatSource);
  formatter.current = formatSource;
  useEffect(() => {
    if (!parent.current) return;
    const editor = new EditorView({
      parent: parent.current,
      state: EditorState.create({
        doc: value,
        extensions: [
          lineSeparator.current.of(EditorState.lineSeparator.of(sourceLineSeparator(value))),
          history(),
          search({ top: true, createPanel: sourceFindPanel }),
          appearance.current.of(editorTheme(dark)),
          wrapping.current.of(wrapLines ? EditorView.lineWrapping : []),
          sourceLocationField,
          sourceFocus,
          sourceDiagnostics,
          lineNumbers(),

          drawSelection(),
          highlightActiveLine(),
          highlightActiveLineGutter(),
          json(),
          closeBrackets(),
          hoveredFold,
          clearFoldHover,
          sourceFolds,
          sourceFolding,
          indentOnInput(),
          indentUnit.of("  "),
          bracketMatching(),
          syntaxHighlighting(defaultHighlightStyle, { fallback: true }),
          keymap.of([
            ...foldKeymap,
            ...searchKeymap,
            ...closeBracketsKeymap,
            ...historyKeymap,
            // CodeMirror binds Ctrl-Y (and Ctrl-Shift-Z only on Linux); Windows users expect both.
            { key: "Mod-Shift-z", run: redo, preventDefault: true },
            ...defaultKeymap,
            indentWithTab,
          ]),
          EditorView.updateListener.of((update) => {
            if (foldedRanges(update.startState) !== foldedRanges(update.state)) {
              const folded = allSourceFolded(update.state);
              if (folded !== allSourceFolded(update.startState))
                onFoldAllChange(folded);
            }
            const findOpen = searchPanelOpen(update.state);
            if (findOpen !== searchPanelOpen(update.startState))
              onFindOpenChange(findOpen);
            if (update.docChanged && !syncing.current)
              callback.current(update.state.sliceDoc());
          }),
          EditorView.contentAttributes.of({
            "aria-label": "JSON source draft",
          }),
          EditorView.theme({
            "&": { height: "100%", fontSize: "13px" },
            ".cm-scroller": {
              overflow: "auto",
              fontFamily: "ui-monospace, SFMono-Regular, Consolas, monospace",
            },
            ".cm-content": { padding: "12px 0" },
            ".cm-gutters": {
              background: "var(--chrome)",
              color: "var(--muted)",
            },
          }),
        ],
      }),
    });
    view.current = editor;
    onFoldAllReady(() => {
      if (allSourceFolded(editor.state)) {
        unfoldAll(editor);
      } else {
        if (!forceParsing(editor, editor.state.doc.length, 60)) {
          notice.current("Source is still parsing. Try Fold all again.");
          return;
        }
        if (!foldSourceRecursively(editor)) {
          notice.current("No multiline sections to fold.");
          return;
        }
      }
      if (editor.state.field(sourceFocus))
        editor.dispatch({ effects: resetSourceFocus });
      notice.current("");
    });
    onFindToggleReady(() => {
      if (searchPanelOpen(editor.state)) closeSearchPanel(editor);
      else openSearchPanel(editor);
    });
    onLocateReady(() => {
      const location = editor.state.field(sourceLocationField);
      if (!location) return;
      const reveal: StateEffect<unknown>[] = [];
      foldedRanges(editor.state).between(location.from, location.to, (from, to) => {
        if (from < location.to && to > location.from)
          reveal.push(unfoldEffect.of({ from, to }));
      });
      editor.dispatch({
        effects: [...reveal, EditorView.scrollIntoView(location.from, { y: "center" })],
      });
      editor.dom.querySelector(".source-cell-location")?.animate(
        [{ backgroundColor: "var(--selection)" }, { backgroundColor: "var(--source-location-fill)" }],
        { duration: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 420 },
      );
    });
    let alive = true;
    onFormatReady(async (action) => {
      const original = editor.state.doc;
      const text = editor.state.sliceDoc();
      const formatted = await formatter.current(text, action);
      if (!alive) return;
      if (!editor.state.doc.eq(original))
        throw new Error(
          "The draft changed while formatting. Try again; your latest edits have been kept.",
        );
      if (formatted !== text)
        editor.dispatch({
          changes: { from: 0, to: editor.state.doc.length, insert: formatted },
          annotations: isolateHistory.of("full"),
          effects: [sourceLocation.of(null), resetSourceFocus],
        });
      editor.focus();
    });
    return () => {
      alive = false;
      onFormatReady(null);
      onLocateReady(null);
      onFindToggleReady(null);
      onFoldAllReady(null);
      onFoldAllChange(false);
      onFindOpenChange(false);
      editor.destroy();
    };
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- editor is created once; theme, wrapping and value update via their own effects
  }, []);
  useEffect(() => {
    view.current?.dispatch({
      effects: appearance.current.reconfigure(editorTheme(dark)),
    });
  }, [dark]);
  useEffect(() => {
    view.current?.dispatch({
      effects: wrapping.current.reconfigure(
        wrapLines ? EditorView.lineWrapping : [],
      ),
    });
  }, [wrapLines]);
  useEffect(() => {
    const editor = view.current;
    const separator = sourceLineSeparator(value);
    if (editor && (editor.state.lineBreak !== separator || !sourceTextMatches(editor.state, value))) {
      syncing.current = true;
      try {
        editor.dispatch({
          changes: {
            from: 0,
            to: editor.state.doc.length,
            insert: sourceDocumentText(value),
          },
          annotations: Transaction.addToHistory.of(false),
          effects: [
            lineSeparator.current.reconfigure(EditorState.lineSeparator.of(separator)),
            sourceLocation.of(null),
            resetSourceFocus,
          ],
        });
      } finally {
        syncing.current = false;
      }
    }
  }, [value]);
  useEffect(() => {
    const editor = view.current;
    if (!editor) return;
    if (!target) {
      editor.dispatch({ effects: sourceLocation.of(null) });
      return;
    }
    const selection = sourceRawRangeToDocument(value, target);
    if (!selection || selection.to > editor.state.doc.length) return;
    editor.dispatch({
      effects: [
        sourceLocation.of(selection),
        EditorView.scrollIntoView(selection.from, { y: "center" }),
      ],
    });
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- jump only when the target changes, not on every keystroke
  }, [target]);
  const editor = view.current;
  const focused = editor?.state.field(sourceFocus) != null;
  const canFoldSelection = editor?.state.field(sourceLocationField) != null;
  const openMenu = (x: number, y: number) => {
    const state = view.current?.state;
    if (!onOpenSelection && !state?.field(sourceFocus) && !state?.field(sourceLocationField))
      return false;
    setMenu({ x, y });
    return true;
  };
  const closeMenu = () => {
    setMenu(null);
    view.current?.focus();
  };

  return (
    // oxlint-disable-next-line jsx-a11y/no-static-element-interactions -- CodeMirror owns the focusable textbox inside this event boundary
    <div
      className="source-editor"
      ref={parent}
      onContextMenu={(event) => {
        const editor = view.current;
        if (event.shiftKey || editor?.state.selection.ranges.some((range) => !range.empty))
          return;
        if (openMenu(event.clientX, event.clientY)) event.preventDefault();
      }}
      onKeyDown={(event) => {
        if (event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey && event.code === "KeyW") {
          event.preventDefault();
          event.stopPropagation();
          onWrapLinesChange(!wrapLines);
          return;
        }
        if (event.key !== "ContextMenu" && !(event.shiftKey && event.key === "F10")) return;
        const point = view.current?.coordsAtPos(view.current.state.selection.main.head);
        const bounds = event.currentTarget.getBoundingClientRect();
        if (openMenu(point?.left ?? bounds.left, point?.bottom ?? bounds.top))
          event.preventDefault();
      }}
    >
      {menu && (
        // oxlint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- Escape dismisses the popup while focus is on an action button
        <div
          className="source-editor-menu"
          role="group"
          aria-label="Source editor actions"
          ref={menuElement}
          onContextMenu={(event) => {
            event.preventDefault();
            event.stopPropagation();
          }}
          onKeyDown={(event) => {
            if (event.key !== "Escape") return;
            event.stopPropagation();
            closeMenu();
          }}
        >
          {(focused || canFoldSelection) && (
            <button onClick={() => {
              if (!editor) return;
              onNotice(toggleSourceFocus(editor, editor.state.field(sourceLocationField)) ?? "");
              closeMenu();
            }}>
              {focused ? "Restore previous folds" : "Fold other sections"}
            </button>
          )}
          {onOpenSelection && (
            <button onClick={() => {
              closeMenu();
              onOpenSelection();
            }}>
              Open {selectionScopeLabel.toLowerCase()}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
