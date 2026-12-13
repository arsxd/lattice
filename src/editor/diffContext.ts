import { useEffect, useRef, useState, type RefObject } from "react";
import { Change, uncollapseUnchanged, type MergeView } from "@codemirror/merge";
import { EditorView } from "@codemirror/view";

export const diffContextLines = { margin: 3, minSize: 8 };
export const mergeChoiceContextLines = { margin: 1, minSize: 3 };

// Keep each choice line visible even when its value begins well before the
// changed text (for example, the opening line of a long array).
export function pinDiffPositions(
  changes: readonly Change[],
  left: readonly number[],
  right: readonly number[],
  leftLength: number,
  rightLength: number,
) {
  const leftPositions = [...left].sort((a, b) => a - b);
  const rightPositions = [...right].sort((a, b) => a - b);
  const result: Change[] = [];
  let a = 0,
    b = 0,
    ai = 0,
    bi = 0;
  function pinGap(toA: number, toB: number) {
    const offsets = new Set<number>();
    const width = Math.min(toA - a, toB - b);
    while (ai < leftPositions.length && leftPositions[ai] < toA) {
      const offset = leftPositions[ai++] - a;
      if (offset >= 0 && offset < width) offsets.add(offset);
    }
    while (bi < rightPositions.length && rightPositions[bi] < toB) {
      const offset = rightPositions[bi++] - b;
      if (offset >= 0 && offset < width) offsets.add(offset);
    }
    for (const offset of [...offsets].sort((a, b) => a - b))
      result.push(new Change(a + offset, a + offset, b + offset, b + offset));
  }
  for (const change of changes) {
    pinGap(change.fromA, change.fromB);
    result.push(change);
    a = change.toA;
    b = change.toB;
  }
  pinGap(leftLength, rightLength);
  return result;
}

export const diffEditorLayout = EditorView.theme({
  "&": { fontSize: "13px" },
  ".cm-scroller": { fontFamily: "ui-monospace, Consolas, monospace" },
  ".cm-gutters": { background: "var(--chrome)", color: "var(--muted)" },
});

export function useDiffContext(
  merge: RefObject<MergeView | null>,
  limited: boolean,
  lines = diffContextLines,
) {
  const pendingRegion = useRef(-1);
  const [collapsed, setCollapsed] = useState(true);
  const [manuallyExpanded, setManuallyExpanded] = useState(false);

  useEffect(() => {
    const view = merge.current;
    if (!view) return;
    view.reconfigure({
      collapseUnchanged: collapsed && !limited ? lines : undefined,
    });
    if (!limited) revealRegion(view, pendingRegion.current);
    pendingRegion.current = -1;
  }, [merge, collapsed, limited, lines]);

  return {
    label:
      collapsed && !manuallyExpanded
        ? "Show unchanged lines"
        : "Hide unchanged lines",
    toggle(active: number) {
      const view = merge.current;
      if (!view || limited) return;
      if (collapsed && manuallyExpanded) {
        // Re-collapse the gaps opened individually.
        view.reconfigure({ collapseUnchanged: lines });
        revealRegion(view, active);
      } else {
        pendingRegion.current = active;
        setCollapsed(!collapsed);
      }
      setManuallyExpanded(false);
    },
    observe: EditorView.updateListener.of((update) => {
      if (
        update.transactions.some((transaction) =>
          transaction.effects.some((effect) => effect.is(uncollapseUnchanged)),
        )
      )
        setManuallyExpanded(true);
    }),
  };
}

export function jumpToDiffRegion(
  view: MergeView,
  active: number,
  direction: number,
) {
  const count = view.chunks.length;
  if (!count) return;
  const index =
    active < 0
      ? direction > 0
        ? 0
        : count - 1
      : (active + direction + count) % count;
  revealRegion(view, index, true);
  return index;
}

function revealRegion(view: MergeView, index: number, select = false) {
  const chunk = view.chunks[index];
  if (!chunk) return;
  const first = chunk.changes[0];
  const last = chunk.changes.at(-1);
  for (const [editor, from, to] of [
    [view.a, chunk.fromA + (first?.fromA ?? 0), chunk.fromA + (last?.toA ?? 0)],
    [view.b, chunk.fromB + (first?.fromB ?? 0), chunk.fromB + (last?.toB ?? 0)],
  ] as const) {
    const start = Math.max(0, Math.min(from, editor.state.doc.length));
    const end = Math.max(start, Math.min(to, editor.state.doc.length));
    editor.dispatch({
      selection: select ? { anchor: end, head: start } : undefined,
      effects: EditorView.scrollIntoView(start, { y: "center" }),
    });
  }
  if (!select) return;
  const removedOnly = chunk.changes.every(
    (change) => change.fromB === change.toB,
  );
  (removedOnly ? view.a : view.b).focus();
}
