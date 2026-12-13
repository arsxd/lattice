import {
  applyEdits,
  format,
  parseTree,
  type Node,
  type ParseError,
} from "jsonc-parser";
import { pointer, type Path } from "../document/engine";

export type MergeVersion = "left" | "right";
type SourceRange = { from: number; to: number };
type Difference = { path: string } & (
  | { kind: "one"; side: MergeVersion; value: string }
  | { kind: "both"; left: string; right: string }
);
type Value =
  string | { index: number } | { fields: { key: string; value: Value }[] };
type Source = {
  text: string;
  root: Node;
  objects: Map<Node, Map<string, Node>>;
};

function readSource(text: string): Source | undefined {
  const errors: ParseError[] = [];
  let root: Node | undefined;
  try {
    root = parseTree(text.replace(/^\uFEFF/, " "), errors, {
      disallowComments: true,
    });
  } catch {
    return;
  }
  if (!root || errors.length) return;
  const objects = new Map<Node, Map<string, Node>>();
  const pending = [{ node: root, depth: 0 }];
  while (pending.length) {
    const { node, depth } = pending.pop()!;
    if (depth > 256) return;
    if (node.type === "object") {
      const fields = new Map<string, Node>();
      for (const property of node.children ?? []) {
        const [key, value] = property.children ?? [];
        if (typeof key?.value !== "string" || !value || fields.has(key.value))
          return;
        fields.set(key.value, value);
        pending.push({ node: value, depth: depth + 1 });
      }
      objects.set(node, fields);
    } else if (node.type === "array") {
      for (const child of node.children ?? [])
        pending.push({ node: child, depth: depth + 1 });
    }
  }
  return { text, root, objects };
}

function raw(source: Source, node: Node) {
  return source.text.slice(node.offset, node.offset + node.length);
}

function agree(left: Source, a: Node, right: Source, b: Node): boolean {
  if (a.type !== b.type) return false;
  if (a.type === "number") return raw(left, a) === raw(right, b);
  if (a.type === "array") {
    const aItems = a.children ?? [];
    const bItems = b.children ?? [];
    return (
      aItems.length === bItems.length &&
      aItems.every((value, i) => agree(left, value, right, bItems[i]))
    );
  }
  if (a.type === "object") {
    const aFields = left.objects.get(a)!;
    const bFields = right.objects.get(b)!;
    if (aFields.size !== bFields.size) return false;
    for (const [key, value] of aFields) {
      const counterpart = bFields.get(key);
      if (!counterpart || !agree(left, value, right, counterpart)) return false;
    }
    return true;
  }
  return a.value === b.value;
}

export function planNeutralMerge(leftText: string, rightText: string) {
  if (leftText.length + rightText.length > 1024 * 1024) return;
  const left = readSource(leftText);
  const right = readSource(rightText);
  if (!left || !right) return;
  const differences: Difference[] = [];
  const locations: Partial<Record<MergeVersion, SourceRange>>[] = [];

  function add(difference: Difference, a?: Node, b?: Node): Value | undefined {
    if (differences.length === 250) return;
    const index = differences.push(difference) - 1;
    locations.push({
      left: a && { from: a.offset, to: a.offset + a.length },
      right: b && { from: b.offset, to: b.offset + b.length },
    });
    return { index };
  }

  const merge = (
    a: Node | undefined,
    b: Node | undefined,
    path: Path,
  ): Value | undefined => {
    if (!a && b)
      return add(
        {
          kind: "one",
          path: pointer(path),
          side: "right",
          value: raw(right, b),
        },
        a,
        b,
      );
    if (a && !b)
      return add(
        {
          kind: "one",
          path: pointer(path),
          side: "left",
          value: raw(left, a),
        },
        a,
        b,
      );
    if (!a || !b) return;

    if (a.type === "object" && b.type === "object") {
      const aFields = left.objects.get(a)!;
      const bFields = right.objects.get(b)!;
      const fields: { key: string; value: Value }[] = [];
      for (const key of new Set([...aFields.keys(), ...bFields.keys()])) {
        const value = merge(aFields.get(key), bFields.get(key), [...path, key]);
        if (value === undefined) return;
        fields.push({ key, value });
      }
      return { fields };
    }
    // Arrays can contain reordered records and repeated values. Choose a whole array.
    return agree(left, a, right, b)
      ? raw(left, a)
      : add(
          {
            kind: "both",
            path: pointer(path),
            left: raw(left, a),
            right: raw(right, b),
          },
          a,
          b,
        );
  };

  const tree = merge(left.root, right.root, []);
  if (tree === undefined) return;
  return {
    differences,
    locations,
    assemble(choices: Readonly<Partial<Record<number, MergeVersion>>>) {
      if (
        differences.some((row, index) => row.kind === "both" && !choices[index])
      )
        return;
      function render(value: Value): string | undefined {
        if (typeof value === "string") return value;
        if ("index" in value) {
          const row = differences[value.index];
          const side = choices[value.index];
          if (row.kind === "one")
            return side === row.side ? row.value : undefined;
          return side ? row[side] : undefined;
        }
        const entries = value.fields.flatMap(({ key, value: field }) => {
          const text = render(field);
          return text === undefined ? [] : [`${JSON.stringify(key)}:${text}`];
        });
        return `{${entries.join(",")}}`;
      }
      const result = render(tree);
      if (result !== undefined)
        return (
          applyEdits(
            result,
            format(result, undefined, {
              insertSpaces: true,
              tabSize: 2,
              eol: "\n",
            }),
          ) + "\n"
        );
    },
  };
}

export type NeutralMergePlan = NonNullable<ReturnType<typeof planNeutralMerge>>;
