import { findNodeAtLocation, parseTree, type Node } from "jsonc-parser";
import type { Cell, Projection, Row } from "../document/engine";

export type MatchKey = { kind: "object" } | { kind: "field"; field: string };
type Input = { text: string; view: Projection };
type RowPair = { id: string; left?: Row; right?: Row };

function fieldIndex(view: Projection, name: string) {
  return view.headers.findIndex(
    (header, i) => header === name && view.columnKinds[i] === "field",
  );
}

export function compareTableRaw(
  text: string,
  tree: Node | undefined,
  cell: Cell | undefined,
) {
  if (!tree || !cell || cell.type === "missing") return undefined;
  const node = findNodeAtLocation(tree, cell.path);
  return node ? text.slice(node.offset, node.offset + node.length) : undefined;
}

function matchKey(input: Input, tree: Node, key: MatchKey) {
  const { view, text } = input;
  const col = key.kind === "field" ? fieldIndex(view, key.field) : -1;
  if (key.kind === "field" && col < 0) return;
  const result = new Map<string, Row>();
  for (const row of view.rows) {
    const cell = row.cells[col];
    let identity: string | undefined;
    if (key.kind === "object") {
      if (typeof row.path[0] !== "string") return;
      identity = row.path[0];
    } else if (cell?.type === "number") {
      // Compare exact numeric tokens without rounding large IDs.
      identity = compareTableRaw(text, tree, cell);
    } else if (cell?.type === "string") {
      const node = findNodeAtLocation(tree, cell.path);
      if (typeof node?.value === "string" && node.value.trim())
        identity = JSON.stringify(node.value);
    }
    if (identity === undefined || result.has(identity)) return;
    result.set(identity, row);
  }
  return result;
}

export function prepareTableComparison(left: Input, right: Input) {
  // Projection is paged. A unique key on one page is not enough to align a file.
  if (
    left.view.pages > 1 ||
    right.view.pages > 1 ||
    left.view.diagnostics.length ||
    right.view.diagnostics.length ||
    left.text.length + right.text.length > 2 * 1024 * 1024
  )
    return;
  const leftTree = parseTree(left.text.replace(/^\uFEFF/, " "));
  const rightTree = parseTree(right.text.replace(/^\uFEFF/, " "));
  if (!leftTree || !rightTree) return;
  const options: MatchKey[] = [];
  if (leftTree.type === "object" && rightTree.type === "object")
    options.push({ kind: "object" });
  if (leftTree.type === "array" && rightTree.type === "array") {
    for (const [i, field] of left.view.headers.entries()) {
      if (
        left.view.columnKinds[i] !== "field" ||
        fieldIndex(right.view, field) < 0
      )
        continue;
      const candidate = { kind: "field", field } as const;
      if (
        matchKey(left, leftTree, candidate) &&
        matchKey(right, rightTree, candidate)
      )
        options.push(candidate);
    }
  }
  return {
    options,
    align(key: MatchKey): RowPair[] {
      const a = matchKey(left, leftTree, key);
      const b = matchKey(right, rightTree, key);
      if (!a || !b) return [];
      return [...new Set([...a.keys(), ...b.keys()])].map((id) => ({
        id,
        left: a.get(id),
        right: b.get(id),
      }));
    },
    leftTree,
    rightTree,
  };
}
