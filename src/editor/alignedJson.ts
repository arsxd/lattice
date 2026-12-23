import { visit } from "jsonc-parser";

// Build only the fields needed for display. Keep raw literals (including
// large numbers and escapes) instead of serializing JavaScript values.
type Value = {
  token: string;
  start: number;
  end: number;
  member: number;
  row: number;
  lastRow: number;
  children?: Value[];
  key?: string;
  label?: string;
};

function read(text: string): Value {
  let root: Value | undefined;
  let member: number | undefined;
  let key: string | undefined, label: string | undefined;
  const stack: Value[] = [];
  function invalid(): never {
    throw new SyntaxError("Invalid comparison input");
  }
  function push(token: string, start: number, children?: Value[]) {
    const value = {
      token,
      children,
      key,
      label,
      start,
      end: start + token.length,
      member: member ?? start,
      row: 0,
      lastRow: 0,
    };
    member = undefined;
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
      onObjectBegin: (offset) => push("{", offset, []),
      onArrayBegin: (offset) => push("[", offset, []),
      onObjectEnd: (offset) => {
        stack.pop()!.end = offset + 1;
      },
      onArrayEnd: (offset) => {
        stack.pop()!.end = offset + 1;
      },
      onObjectProperty(name, offset, length) {
        member = offset;
        key = name;
        label = text.slice(offset, offset + length);
      },
      onLiteralValue(_value, offset, length) {
        push(text.slice(offset, offset + length), offset);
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
function layout(first: Value, second: Value, rowsOnly = false) {
  const left: string[] = [],
    right: string[] = [];
  function render(
    a: Value | undefined,
    b: Value | undefined,
    depth: number,
    commaA: boolean,
    commaB: boolean,
  ) {
    if (a) a.row = left.length + 1;
    if (b) b.row = right.length + 1;
    const indent = rowsOnly ? "" : "  ".repeat(depth);
    const open = (item: Value) =>
      indent + (item.label ? item.label + ": " : "") + item.token;
    if (a)
      left.push(rowsOnly ? "" : open(a) + (!a.children && commaA ? "," : ""));
    if (b)
      right.push(rowsOnly ? "" : open(b) + (!b.children && commaB ? "," : ""));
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
    if (a) a.lastRow = left.length;
    if (b) b.lastRow = right.length;
    while (left.length < right.length) left.push("");
    while (right.length < left.length) right.push("");
  }
  render(first, second, 0, false, false);
  return rowsOnly
    ? { before: "", after: "" }
    : { before: left.join("\n"), after: right.join("\n") };
}

const withoutBom = (text: string) => text.replace(/^\uFEFF/, "");
export function alignJson(before: string, after: string) {
  return layout(read(withoutBom(before)), read(withoutBom(after)));
}

export type CopyRegion = { first: number; last: number; forward: boolean };

// Match with the same row plan as the preview. Splice original tokens, never
// the preview's indentation, blank rows or reordered object properties.
export function copyRegion(before: string, after: string, region: CopyRegion) {
  const left = withoutBom(before),
    right = withoutBom(after);
  const a = read(left),
    b = read(right);
  layout(a, b, true);
  const { first, last, forward } = region;
  const source = forward ? left : right,
    target = forward ? right : left;
  function merge(one?: Value, two?: Value): string | undefined {
    const from = forward ? one : two,
      to = forward ? two : one;
    const row = (from ?? to)!.row;
    const selected = row >= first && row <= last;
    const original = to && target.slice(to.member, to.end);
    if (row > last || Math.max(from?.lastRow ?? 0, to?.lastRow ?? 0) < first)
      return original;
    if (
      !from ||
      !to ||
      !from.children ||
      !to.children ||
      from.token !== to.token
    ) {
      if (from && to && from.label === to.label) {
        if (!from.children && from.token === to.token) return original;
        return (
          target.slice(to.member, to.start) + source.slice(from.start, from.end)
        );
      }
      return from && source.slice(from.member, from.end);
    }
    const values = new Map<Value, string>();
    const items: string[] = [];
    const pair: Pair = (x, y) => {
      const item = forward ? y : x;
      const text = merge(x, y);
      if (text === undefined) return;
      if (item && to.token === "{") values.set(item, text);
      else items.push(text);
    };
    const children = to.children;
    if (to.token === "{") {
      properties(one!.children!, two!.children!, pair);
      const additions = items.splice(0);
      for (const child of children) {
        const text = values.get(child);
        if (text !== undefined) items.push(text);
      }
      for (const text of additions) items.push(text);
    } else elements(one!.children!, two!.children!, pair);
    const prefix =
      selected && from.label !== to.label
        ? source.slice(from.member, from.start)
        : target.slice(to.member, to.start);
    const leading = target.slice(
      to.start + 1,
      children[0]?.member ?? to.end - 1,
    );
    const trailing = children.length
      ? target.slice(children.at(-1)!.end, to.end - 1)
      : "";
    const separator =
      children.length > 1
        ? target.slice(children[0].end, children[1].member)
        : "," + leading;
    let result = prefix + to.token + leading;
    for (let i = 0; i < items.length; i++) {
      if (i)
        result +=
          i < children.length
            ? target.slice(children[i - 1].end, children[i].member)
            : separator;
      result += items[i];
    }
    return result + trailing + target[to.end - 1];
  }
  const root = forward ? b : a;
  const bom = (forward ? after : before).startsWith("\uFEFF") ? "\uFEFF" : "";
  return (
    bom + target.slice(0, root.start) + merge(a, b) + target.slice(root.end)
  );
}
