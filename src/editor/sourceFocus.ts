import { EditorState, StateEffect, StateField } from "@codemirror/state";
import {
  codeFolding,
  foldEffect,
  foldInside,
  foldedRanges,
  forceParsing,
  syntaxTree,
  unfoldEffect,
} from "@codemirror/language";
import { EditorView } from "@codemirror/view";

type SourceRange = { from: number; to: number };
const rememberFolds = StateEffect.define<SourceRange[] | null>();
export const resetSourceFocus = rememberFolds.of(null);

export const sourceFocus = StateField.define<SourceRange[] | null>({
  create: () => null,
  update(previous, transaction) {
    for (const effect of transaction.effects) {
      if (effect.is(rememberFolds)) return effect.value;
    }
    if (!previous || !transaction.docChanged) return previous;
    return previous.flatMap((range) => {
      const from = transaction.changes.mapPos(range.from, 1);
      const to = transaction.changes.mapPos(range.to, -1);
      return from < to &&
        transaction.startState.sliceDoc(range.from - 1, range.from) ===
          transaction.newDoc.sliceString(from - 1, from) &&
        transaction.startState.sliceDoc(range.to, range.to + 1) ===
          transaction.newDoc.sliceString(to, to + 1)
        ? [{ from, to }]
        : [];
    });
  },
});

export const sourceFolding = codeFolding({
  preparePlaceholder(state, range) {
    const first = syntaxTree(state).resolveInner(range.from, 1);
    const last = syntaxTree(state).resolveInner(range.to, -1);
    if (first.name !== "{" && first.name !== "[") return 0;
    if (last.name !== "}" && last.name !== "]") return 0;
    const start = first.parent;
    const end = last.parent;
    if (start?.parent?.name !== "Array" || !end ||
        end.parent?.from !== start.parent.from || start.from === end.from)
      return 0;
    let count = 1;
    for (let node = start.nextSibling; node && node.from <= end.from; node = node.nextSibling) {
      if (node.name === "Object" || node.name === "Array") count++;
    }
    return count;
  },
  placeholderDOM(_view, expand, count: number) {
    const placeholder = document.createElement("span");
    placeholder.className = count
      ? "cm-foldPlaceholder source-fold-summary"
      : "cm-foldPlaceholder";
    placeholder.textContent = count ? `… ${count} items` : "…";
    placeholder.title = count ? `Expand ${count} folded array items` : "Expand section";
    placeholder.setAttribute("aria-label", placeholder.title);
    placeholder.onclick = expand;
    return placeholder;
  },
});

function currentFolds(state: EditorState): SourceRange[] {
  const ranges: SourceRange[] = [];
  foldedRanges(state).between(0, state.doc.length, (from, to) => {
    ranges.push({ from, to });
  });
  return ranges;
}

export function toggleSourceFocus(editor: EditorView, target: SourceRange | null) {
  const previous = editor.state.field(sourceFocus);
  if (previous) {
    // Apply the clear and restore separately so overlapping folds are replaced too.
    editor.dispatch({ effects: currentFolds(editor.state).map((range) => unfoldEffect.of(range)) });
    editor.dispatch({ effects: [
      ...previous.map((range) => foldEffect.of(range)),
      resetSourceFocus,
    ] });
    return;
  }
  if (!target) return;
  if (!forceParsing(editor, editor.state.doc.length, 60))
    return "Source is still parsing. Try Fold other sections again.";

  const { state } = editor;
  const folds: SourceRange[] = [];
  let previousArrayItem: { from: number; to: number; parent: number } | null = null;
  syntaxTree(state).iterate({
    enter(node) {
      if (node.from >= target.from && node.to <= target.to) return false;
      if (node.from < target.to && node.to > target.from) return;
      if (node.name !== "Array" && node.name !== "Object") return;
      if (state.doc.lineAt(node.from).number === state.doc.lineAt(node.to).number)
        return false;
      const range = foldInside(node.node);
      if (!range || node.node.lastChild?.type.isError) return;
      const parent = node.node.parent;
      if (parent?.name === "Array") {
        const previous = previousArrayItem;
        if (previous?.parent === parent.from &&
            /^\s*,\s*$/.test(state.sliceDoc(previous.to, node.from))) {
          folds[folds.length - 1] = { from: previous.from, to: node.to };
          previousArrayItem = { from: previous.from, to: node.to, parent: parent.from };
        } else {
          folds.push(range);
          previousArrayItem = { from: node.from, to: node.to, parent: parent.from };
        }
      } else {
        folds.push(range);
        previousArrayItem = null;
      }
      return false;
    },
  });

  const before = currentFolds(state);
  const hidingTarget = before.filter((fold) => fold.from < target.to && fold.to > target.from);
  if (!folds.length && !hidingTarget.length) {
    editor.dispatch({ effects: EditorView.scrollIntoView(target.from, { y: "center" }) });
    return "No multiline blocks to fold around this selection.";
  }
  const overlappingFolds = before.filter((fold) => {
    let low = 0;
    let high = folds.length;
    while (low < high) {
      const mid = (low + high) >>> 1;
      if (folds[mid].to <= fold.from) low = mid + 1;
      else high = mid;
    }
    const overlap = folds[low];
    return overlap && overlap.from < fold.to &&
      (overlap.from !== fold.from || overlap.to !== fold.to);
  });
  editor.dispatch({
    selection: { anchor: target.from },
    effects: [
      ...hidingTarget.concat(overlappingFolds).map((range) => unfoldEffect.of(range)),
      ...folds.map((range) => foldEffect.of(range)),
      rememberFolds.of(before),
      EditorView.scrollIntoView(target.from, { y: "center" }),
    ],
  });
}
