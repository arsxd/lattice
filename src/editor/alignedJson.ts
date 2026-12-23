import { visit } from "jsonc-parser";

// Build only the fields needed for display. Keep raw literals (including
// large numbers and escapes) instead of serializing JavaScript values.
type Value = {
  token: string;
  children?: Value[];
  key?: string;
  label?: string;
};

function read(text: string): Value {
  let root: Value | undefined;
  let key: string | undefined, label: string | undefined;
  const stack: Value[] = [];
  function invalid(): never {
    throw new SyntaxError("Invalid comparison input");
  }
  function push(token: string, children?: Value[]) {
    const value = { token, children, key, label };
    if (stack.length) stack[stack.length - 1].children!.push(value);
    else root = value;
    key = label = undefined;
    if (children) {
      if (stack.length >= 256) invalid();
      stack.push(value);
    }
  }
  visit(
    text,
    {
      onObjectBegin: () => push("{", []),
      onArrayBegin: () => push("[", []),
      onObjectEnd: () => {
        stack.pop();
      },
      onArrayEnd: () => {
        stack.pop();
      },
      onObjectProperty(name, offset, length) {
        key = name;
        label = text.slice(offset, offset + length);
      },
      onLiteralValue(_value, offset, length) {
        push(text.slice(offset, offset + length));
      },
      onError: invalid,
    },
    { disallowComments: true, allowTrailingComma: false },
  );
  return root ?? invalid();
}

type Pair = (left?: Value, right?: Value) => void;

function properties(left: Value[], right: Value[], pair: Pair) {
  // Match only within the current parent. Retain duplicate keys in occurrence order.
  const byName = new Map<string, Value[]>();
  for (let i = right.length - 1; i >= 0; i--) {
    const item = right[i];
    const matches = byName.get(item.key!);
    if (matches) matches.push(item);
    else byName.set(item.key!, [item]);
  }
  const used = new Set<Value>();
  for (const item of left) {
    const match = byName.get(item.key!)?.pop();
    if (match) used.add(match);
    pair(item, match);
  }
  for (const item of right) if (!used.has(item)) pair(undefined, item);
}

function identity(item: Value) {
  if (!item.children) return item.token;
  const id = item.children.find((child) => child.key === "id");
  return id && !id.children ? "id:" + id.token : undefined;
}

// Arrays stay ordered. Anchor insertions/deletions on unique, ordered IDs
// or scalar values, and compare the intervening items by position.
function elements(left: Value[], right: Value[], pair: Pair) {
  let a = 0,
    b = 0;
  function gap(endA: number, endB: number) {
    while (a < endA || b < endB)
      pair(a < endA ? left[a++] : undefined, b < endB ? right[b++] : undefined);
  }
  if (left.length !== right.length && left.length && right.length) {
    const positions = new Map<string, number>();
    right.forEach((item, index) => {
      const id = identity(item);
      if (id !== undefined) positions.set(id, positions.has(id) ? -1 : index);
    });
    const seen = new Set<string>();
    for (const item of left) {
      const id = identity(item);
      if (id === undefined) continue;
      if (seen.has(id)) positions.delete(id);
      seen.add(id);
    }
    left.forEach((item, index) => {
      const id = identity(item);
      const match = id === undefined ? undefined : positions.get(id);
      if (match === undefined || match < b) return;
      gap(index, match);
      pair(left[a++], right[b++]);
    });
  }
  gap(left.length, right.length);
}

// Whitespace padding belongs only to the read-only comparison. Both columns
// remain valid JSON, including where a whole subtree exists on just one side.
export function alignJson(before: string, after: string) {
  const left: string[] = [],
    right: string[] = [];
  function render(
    a: Value | undefined,
    b: Value | undefined,
    depth: number,
    commaA: boolean,
    commaB: boolean,
  ) {
    const indent = "  ".repeat(depth);
    const open = (item: Value) =>
      indent + (item.label ? item.label + ": " : "") + item.token;
    if (a) left.push(open(a) + (!a.children && commaA ? "," : ""));
    if (b) right.push(open(b) + (!b.children && commaB ? "," : ""));
    const x = a?.children ?? [],
      y = b?.children ?? [];
    let i = 0,
      j = 0;
    const pair: Pair = (one, two) =>
      render(
        one,
        two,
        depth + 1,
        !!one && ++i < x.length,
        !!two && ++j < y.length,
      );
    if (x.length || y.length) {
      if (a?.token === "{" && b?.token === "{") properties(x, y, pair);
      else if (a?.token === "[" && b?.token === "[") elements(x, y, pair);
      else {
        for (const child of x) pair(child);
        for (const child of y) pair(undefined, child);
      }
    }
    function close(item: Value | undefined, lines: string[], comma: boolean) {
      if (!item?.children) return;
      lines.push(indent + (item.token === "{" ? "}" : "]"));
      if (comma) lines[lines.length - 1] += ",";
    }
    close(a, left, commaA);
    close(b, right, commaB);
    while (left.length < right.length) left.push("");
    while (right.length < left.length) right.push("");
  }
  render(
    read(before.replace(/^\uFEFF/, "")),
    read(after.replace(/^\uFEFF/, "")),
    0,
    false,
    false,
  );
  return { before: left.join("\n"), after: right.join("\n") };
}
