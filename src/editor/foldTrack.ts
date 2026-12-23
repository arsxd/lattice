import {
  EditorState,
  StateEffect,
  StateField,
  type Text,
} from "@codemirror/state";
import { EditorView, ViewPlugin, GutterMarker, gutter } from "@codemirror/view";
import {
  foldable,
  foldedRanges,
  foldEffect,
  unfoldEffect,
  syntaxTree,
} from "@codemirror/language";
import { sourceFolding } from "./sourceFocus";

// CodeMirror parses incrementally. A visible opening delimiter can have its
// closing delimiter far outside the parsed viewport. Index matched pairs once
// per immutable document when the syntax tree cannot supply a fold.
const pairs = new WeakMap<Text, Map<number, number>>();
export function bracketPairs(doc: Text) {
  const cached = pairs.get(doc);
  if (cached) return cached;
  const result = new Map<number, number>();
  const stack: { from: number; close: string }[] = [];
  let offset = 0,
    quoted = false,
    escape = false;
  for (const part of doc.iter()) {
    for (let i = 0; i < part.length; i++) {
      const ch = part[i];
      if (quoted) {
        if (escape) escape = false;
        else if (ch === "\\") escape = true;
        else if (ch === '"') quoted = false;
      } else if (ch === '"') quoted = true;
      else if (ch === "{" || ch === "[")
        stack.push({ from: offset + i + 1, close: ch === "{" ? "}" : "]" });
      else if (ch === "}" || ch === "]") {
        const open = stack.pop();
        if (open?.close === ch) result.set(open.from, offset + i);
        else stack.length = 0;
      }
    }
    offset += part.length;
  }
  pairs.set(doc, result);
  return result;
}

function section(state: EditorState, from: number, to: number) {
  const parsed = foldable(state, from, to);
  if (parsed || from === to || to === state.doc.length) return parsed;
  const text = state.doc.sliceString(from, to);
  if (!text.includes("{") && !text.includes("[")) return parsed;
  const matches = bracketPairs(state.doc);
  for (let i = 0; i < text.length; i++) {
    if (text[i] !== "{" && text[i] !== "[") continue;
    const start = from + i + 1;
    const end = matches.get(start);
    if (end !== undefined && end > to) return { from: start, to: end };
  }
  return parsed;
}

function enclosingBlock(state: EditorState, pos: number) {
  const tree = syntaxTree(state);
  for (let node = tree.resolveInner(pos, 1); node; node = node.parent!) {
    if (
      (node.name === "Array" || node.name === "Object") &&
      state.doc.lineAt(node.from).number !== state.doc.lineAt(node.to).number
    )
      return node;
  }
  return null;
}

function foldedOnLine(state: EditorState, from: number, to: number) {
  const cursor = foldedRanges(state).iter(from);
  return cursor.value && cursor.from >= from && cursor.from <= to
    ? { from: cursor.from, to: cursor.to }
    : null;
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
    return (
      this.rail === other.rail &&
      this.activeRail === other.activeRail &&
      this.exit === other.exit &&
      this.control === other.control
    );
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

const setHoveredFold = StateEffect.define<{
  from: number;
  to: number;
} | null>();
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

const clearFoldHover = ViewPlugin.fromClass(
  class {
    clear = (event: Event) => {
      if (
        event.type === "pointermove" &&
        event.target instanceof Element &&
        event.target.closest(".fold-box")
      )
        return;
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
  },
);

const sourceFolds = gutter({
  class: "source-fold-track",
  lineMarker(view, line) {
    const { state } = view;
    const row = state.doc.lineAt(line.from);
    const folded = foldedOnLine(state, row.from, row.to);
    const open = !folded && section(state, row.from, row.to);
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
      continuesBelow ||=
        last > row.number && node.from !== (folded && folded.from - 1);
      closesBlock ||= first < row.number && last === row.number;
    }

    const current = state.field(hoveredFold);
    const active = current && row.to >= current.from && row.from <= current.to;
    const activeStart = active && row.from <= current.from;
    const activeEnd = active && row.to >= current.to && !folded;
    const activeRail =
      active && !(activeStart && folded)
        ? `active ${activeStart ? "starts" : ""} ${activeEnd ? "ends" : ""}`
        : "";

    return new FoldGuide(
      continuesAbove || continuesBelow
        ? `${continuesAbove ? "" : "starts"} ${continuesBelow ? "" : "ends"}`
        : "",
      activeRail,
      activeEnd ? "active-exit" : closesBlock ? "exit" : "",
      folded || open
        ? `${folded ? "closed" : "open"} ${active ? "active" : ""}`
        : "",
    );
  },
  lineMarkerChange: (update) =>
    update.docChanged ||
    update.startState.field(hoveredFold) !== update.state.field(hoveredFold) ||
    syntaxTree(update.startState) !== syntaxTree(update.state) ||
    foldedRanges(update.startState) !== foldedRanges(update.state),
  domEventHandlers: {
    pointermove(view, line, event) {
      if (
        !(event.target instanceof Element) ||
        !event.target.closest(".fold-box")
      )
        return false;
      const row = view.state.doc.lineAt(line.from);
      const range = foldedOnLine(view.state, row.from, row.to)
        ? { from: row.to, to: row.to }
        : section(view.state, row.from, row.to);
      const current = view.state.field(hoveredFold);
      if (range && (current?.from !== range.from || current.to !== range.to))
        view.dispatch({ effects: setHoveredFold.of(range) });
      return false;
    },
    click(view, line) {
      const row = view.state.doc.lineAt(line.from);
      const folded = foldedOnLine(view.state, row.from, row.to);
      const range = folded || section(view.state, row.from, row.to);
      if (!range) return false;
      view.dispatch({
        effects: [
          setHoveredFold.of(null),
          (folded ? unfoldEffect : foldEffect).of(range),
        ],
      });
      return true;
    },
  },
});

export const foldTrack = [
  hoveredFold,
  clearFoldHover,
  sourceFolds,
  sourceFolding,
];
