import { textMatcher, searchPattern } from "./search";
import { compactJson } from "./compactJson";
import {
  selectedCellCount,
  type SheetSelection,
  type Span,
} from "./sheetSelection";
import {
  createScanner,
  SyntaxKind,
  parseTree,
  printParseErrorCode,
  ParseErrorCode,
  type Node,
  type ParseError,
} from "jsonc-parser";

export type Path = (string | number)[];
export type Kind =
  "object" | "array" | "string" | "number" | "boolean" | "null";
export type Diagnostic = {
  message: string;
  offset: number;
  length?: number;
  line: number;
  column: number;
};
export type Cell = {
  path: Path;
  type: Kind | "missing";
  display: string;
  container: boolean;
  empty?: boolean;
  writable?: boolean;
  inputKind?: Kind;
};
export type OutlineEntry = {
  label: string;
  path: Path;
  kind: Kind;
  expandable: boolean;
};
export type OutlineResult = { children: OutlineEntry[]; truncated: boolean };
export type Row = {
  id: string;
  label: string;
  path: Path;
  canOpenAsTable: boolean;
  cells: Cell[];
};
export type Query = {
  showIndex?: boolean;
  path: Path;
  records: boolean;
  search: string;
  searchCaseSensitive?: boolean;
  searchWholeWord?: boolean;
  searchResult?: number;
  /** Longest text preview to send per cell; reduced automatically for large pages. */
  previewChars?: number;
  filters?: Record<string, string>;
  valueFilters?: Record<string, string[]>;
  optionsColumn?: number;
  sort?: { column: number; direction: "ASC" | "DESC" };
  page: number;
};
export type SelectedCell = { cell: Cell; identifier?: string };
export type ColumnKind = "index" | "key" | "field" | "value" | "mixed";
export type Projection = {
  sheets?: { label: string; path: Path; kind: Kind }[];
  sheetsTruncated?: boolean;
  sheetParent?: { path: Path; kind: "object" | "array"; size: number };
  filterOptions?: { key: string; label: string }[];
  filterOptionsTruncated?: boolean;
  revision: number;
  locatedRow?: number;
  searchMatchCount?: number;
  /** Field columns whose names contain the Find text. */
  searchHeaderMatches?: number[];
  searchIndex?: number;
  searchSelection?: { row: number; column: number };
  dirty: boolean;
  undo: boolean;
  redo: boolean;
  diagnostics: Diagnostic[];
  path: Path;
  kind?: Kind;
  headers: string[];
  columnKinds: ColumnKind[];
  rows: Row[];
  total: number;
  matched: number;
  page: number;
  pages: number;
  children: { label: string; path: Path; kind: Kind }[];
  truncatedChildren: boolean;
  recordsAvailable: boolean;
  rootKind?: Kind;
  bytes: number;
};
export type AtomicMutation =
  | { action: "column-edit"; path: Path; key: string; name?: string }
  | {
      action: "relative-row";
      path: Path;
      where: "before" | "after";
      duplicate?: boolean;
    }
  | { action: "add-row"; path: Path }
  | { action: "add-column"; path: Path; key: string }
  | { action: "replace"; path: Path; raw: string }
  | { action: "remove"; path: Path }
  | { action: "rename"; path: Path; key: string }
  | { action: "insert"; path: Path; raw: string; key?: string };
export type Mutation =
  AtomicMutation | { action: "batch"; commands: AtomicMutation[] };
// The parser returns plain nodes; the engine owns this tree exclusively.
type MutableNode = { -readonly [K in keyof Node]: Node[K] };
type Patch = { offset: number; before: string; after: string };
const MAX_CHARS = 64 * 1024 * 1024;
const MAX_DEPTH = 256;
const TYPE_ORDER = [
  "missing",
  "null",
  "boolean",
  "number",
  "string",
  "array",
  "object",
];
export const PAGE_SIZE = 500;
// Characters of cell text sent per page when a longer preview is requested.
const PREVIEW_BUDGET = 262144;
export const pointer = (path: Path) =>
  path.length
    ? "/" +
      path
        .map((p) => String(p).replace(/~/g, "~0").replace(/\//g, "~1"))
        .join("/")
    : "";
function normal(text: string) {
  return text.charCodeAt(0) === 0xfeff ? " " + text.slice(1) : text;
}
function preflight(text: string) {
  if (text.length > MAX_CHARS)
    throw new Error(
      "This build supports at most 64 Mi UTF-16 characters per document. The original file has not been changed.",
    );
  const scanner = createScanner(normal(text), true);
  let depth = 0,
    tokens = 0;
  for (
    let token = scanner.scan();
    token !== SyntaxKind.EOF;
    token = scanner.scan()
  ) {
    if (++tokens > 4_000_000)
      throw new Error(
        "This document exceeds the four-million-token indexing budget. The original file is unchanged.",
      );
    if (
      token === SyntaxKind.OpenBraceToken ||
      token === SyntaxKind.OpenBracketToken
    ) {
      if (++depth > MAX_DEPTH)
        throw new Error("Maximum nesting depth is 256 in this build.");
    }
    if (
      token === SyntaxKind.CloseBraceToken ||
      token === SyntaxKind.CloseBracketToken
    )
      depth--;
  }
}
type ParseIssue = Pick<Diagnostic, "message" | "offset" | "length">;

function describeParseError(text: string, error: ParseError): ParseIssue {
  const message = printParseErrorCode(error.error);
  const { offset, length } = error;
  switch (error.error) {
    case ParseErrorCode.InvalidUnicode:
    case ParseErrorCode.InvalidEscapeCharacter:
    case ParseErrorCode.InvalidCharacter: {
      const token = text.slice(offset, offset + length);
      if (error.error === ParseErrorCode.InvalidCharacter) {
        // oxlint-disable-next-line eslint/no-control-regex -- unescaped JSON control characters are the diagnostic target
        const control = token.search(/[\u0000-\u001f]/);
        if (control >= 0) return { message, offset: offset + control, length: 1 };
      } else {
        for (const escape of token.matchAll(/\\(?:u[0-9a-fA-F]{0,4}|[\s\S])/g)) {
          const sequence = escape[0];
          const body = sequence[1];
          const invalid = error.error === ParseErrorCode.InvalidUnicode
            ? body === "u" && sequence.length !== 6
            : !'"\\/bfnrtu'.includes(body);
          if (invalid)
            return { message, offset: offset + escape.index, length: sequence.length };
        }
      }
      return { message, offset, length };
    }
    case ParseErrorCode.InvalidSymbol:
    case ParseErrorCode.InvalidNumberFormat:
    case ParseErrorCode.UnexpectedEndOfNumber:
    case ParseErrorCode.InvalidCommentToken:
    case ParseErrorCode.UnexpectedEndOfComment:
      return { message, offset, length };
    default:
      return { message, offset };
  }
}

function parse(text: string): {
  root?: Node;
  issues: ParseIssue[];
} {
  preflight(text);
  const errors: ParseError[] = [];
  const source = normal(text);
  const root = parseTree(source, errors, {
    disallowComments: true,
    allowTrailingComma: false,
    allowEmptyContent: false,
  });
  const expectsEntry = (error: ParseError) =>
    error.error === ParseErrorCode.ValueExpected ||
    error.error === ParseErrorCode.PropertyNameExpected;
  const closingErrors = new Set(
    errors.filter((error) => expectsEntry(error) &&
      (source[error.offset] === "}" || source[error.offset] === "]"))
      .map(({ offset }) => offset),
  );
  const scanner = closingErrors.size ? createScanner(source, true) : null;
  const trailingCommas = new Map<number, number>();
  const duplicates: ParseIssue[] = [];
  if (root) {
    const pending = [root];
    while (pending.length) {
      const n = pending.pop()!;
      const closingOffset = n.offset + n.length - 1;
      if (scanner && closingErrors.has(closingOffset) &&
          (n.type === "object" || n.type === "array")) {
        const entry = n.children?.at(-1);
        const lastValue = n.type === "object" ? entry?.children?.[1] : entry;
        if (lastValue) {
          scanner.setPosition(lastValue.offset + lastValue.length);
          if (scanner.scan() === SyntaxKind.CommaToken) {
            const comma = scanner.getTokenOffset();
            const close = n.type === "object" ? SyntaxKind.CloseBraceToken : SyntaxKind.CloseBracketToken;
            if (scanner.scan() === close && scanner.getTokenOffset() === closingOffset)
              trailingCommas.set(closingOffset, comma);
          }
        }
      }
      if (n.type === "object") {
        const keys = new Set<string>();
        for (const prop of n.children ?? []) {
          const key = String(prop.children![0].value);
          if (keys.has(key))
            duplicates.push({
              message: `Duplicate key ${JSON.stringify(key)}. Repair in Source before table editing.`,
              offset: prop.offset,
            });
          keys.add(key);
        }
      }
      for (const c of n.children ?? []) pending.push(c);
    }
  }
  const reported = new Set<number>();
  const issues = errors.flatMap((error) => {
    const comma = expectsEntry(error) ? trailingCommas.get(error.offset) : undefined;
    if (comma === undefined)
      return [describeParseError(source, error)];
    // Objects can report both a missing property and a missing value at the same brace.
    if (reported.has(comma)) return [];
    reported.add(comma);
    return [{ message: "TrailingComma", offset: comma }];
  });
  return { root, issues: issues.concat(duplicates) };
}
function child(n: Node, segment: string | number): Node | undefined {
  if (n.type === "object" && typeof segment === "string")
    return n.children?.find((p) => p.children?.[0].value === segment)
      ?.children?.[1];
  if (n.type === "array" && typeof segment === "number")
    return n.children?.[segment];
}
function entries(n: Node): [string | number, Node][] {
  return n.type === "object"
    ? (n.children ?? []).map((p) => [
        String(p.children![0].value),
        p.children![1],
      ])
    : n.type === "array"
      ? (n.children ?? []).map((v, i) => [i, v])
      : [];
}
function rowFields(table: Node): Set<string> {
  const fields = new Set<string>();
  for (const item of table.children ?? []) {
    const row = table.type === "object" ? item.children![1] : item;
    if (row.type !== "object") continue;
    for (const property of row.children ?? [])
      fields.add(String(property.children![0].value));
    if (fields.size > 200)
      throw new Error("This table exceeds the 200-column editing limit.");
  }
  return fields;
}

function newRowContent(table: Node, raw?: string): string {
  const fields = rowFields(table);
  const value =
    raw ??
    "{" + [...fields].map((key) => JSON.stringify(key) + ": null").join(", ") + "}";
  if (table.type === "array") return value;

  const existing = new Set(
    (table.children ?? []).map((property) => String(property.children![0].value)),
  );
  let key: string;
  let max = "0";
  let numeric = true;
  for (const name of existing) {
    if (!/^(0|[1-9]\d*)$/.test(name)) {
      numeric = false;
      break;
    }
    if (name.length > max.length || (name.length === max.length && name > max))
      max = name;
  }
  if (numeric) key = String(BigInt(max) + 1n);
  else {
    let i = 1;
    while (existing.has(`row_${i}`)) i++;
    key = `row_${i}`;
  }
  return JSON.stringify(key) + ": " + value;
}

function numberParts(raw: string) {
  const m = /^(-?)(\d+)(?:\.(\d+))?(?:[eE]([+-]?\d+))?$/.exec(raw)!;
  const fraction = m[3] ?? "";
  const digits = (m[2] + fraction).replace(/^0+/, "");
  return {
    negative: !!m[1] && !!digits,
    digits,
    scale: BigInt(m[4] ?? 0) - BigInt(fraction.length) + BigInt(digits.length),
  };
}
export function compareNumbers(a: string, b: string) {
  const x = numberParts(a),
    y = numberParts(b);
  if (!x.digits && !y.digits) return 0;
  if (x.negative !== y.negative) return x.negative ? -1 : 1;
  let cmp = 0;
  if (!x.digits) cmp = -1;
  else if (!y.digits) cmp = 1;
  else if (x.scale !== y.scale) cmp = x.scale < y.scale ? -1 : 1;
  else {
    const length = Math.max(x.digits.length, y.digits.length);
    const xx = x.digits.padEnd(length, "0"),
      yy = y.digits.padEnd(length, "0");
    cmp = xx < yy ? -1 : xx > yy ? 1 : 0;
  }
  return x.negative ? -cmp : cmp;
}

export class DocumentEngine {
  private columnOrder = new Map<string, string[]>();
  text: string;
  revision = 0;
  private saved: string;
  private root?: Node;
  // Compacted previews of nested values. Building one means scanning up to
  // 4,096 characters of source, and every page asks for hundreds of them.
  private previews = new WeakMap<Node, { revision: number; text: string }>();
  // The filtered, sorted rows (and Find match positions) of the last few
  // queries. Every click, page change and value lookup asks again, and on a
  // large file recomputing them dominated each request. Keyed by revision.
  private rowCache: {
    key: string;
    filtered: [string | number, Node][];
    matches?: number[];
  }[] = [];
  diagnostics: Diagnostic[] = [];
  private past: Patch[] = [];
  private future: Patch[] = [];
  private historyChars = 0;
  constructor(text: string) {
    this.text = text;
    this.saved = text;
    this.reparse();
  }
  private reparse(parsed?: ReturnType<typeof parse>) {
    const { root, issues } = parsed ?? parse(this.text);
    this.root = root;
    if (!issues.length) {
      this.diagnostics = [];
      return;
    }
    const starts = [0];
    for (let i = 0; i < this.text.length; i++)
      if (this.text[i] === "\n") starts.push(i + 1);
    this.diagnostics = issues.slice(0, 100).map((e) => {
      let lo = 0,
        hi = starts.length;
      while (lo + 1 < hi) {
        const mid = (lo + hi) >> 1;
        if (starts[mid] <= e.offset) lo = mid;
        else hi = mid;
      }
      return { ...e, line: lo + 1, column: e.offset - starts[lo] + 1 };
    });
  }
  private node(path: Path) {
    let n = this.root;
    for (const s of path) n = n && child(n, s);
    if (!n)
      throw new Error("This value no longer exists. Refresh the selection.");
    return n;
  }
  outline(path: Path): OutlineResult {
    const node = this.node(path);
    const result: OutlineEntry[] = [];
    for (const [index, item] of (node.children ?? []).entries()) {
      const value = node.type === "object" ? item.children?.[1] : item;
      if (!value || (value.type !== "object" && value.type !== "array"))
        continue;
      if (result.length === 200) return { children: result, truncated: true };
      const key =
        node.type === "object" ? String(item.children![0].value) : index;
      result.push({
        label: String(key),
        path: [...path, key],
        kind: value.type as Kind,
        expandable: (value.children ?? []).some((child) => {
          const nested = value.type === "object" ? child.children?.[1] : child;
          return nested?.type === "object" || nested?.type === "array";
        }),
      });
    }
    return { children: result, truncated: false };
  }
  locate(path: Path, property = false) {
    let n = this.node(path);
    if (property && n.parent?.type === "property") n = n.parent;
    return { from: n.offset, to: n.offset + n.length, revision: this.revision };
  }
  raw(path: Path) {
    const n = this.node(path);
    return this.text.slice(n.offset, n.offset + n.length);
  }
  private guard(revision: number) {
    if (revision !== this.revision)
      throw new Error(
        "The document changed. Select the value again before editing.",
      );
  }
  private commit(next: string, strict: boolean, knownPatch?: Patch) {
    if (next === this.text) return;
    const result = parse(next);
    if (strict && result.issues.length)
      throw new Error(result.issues[0].message);
    const patch = knownPatch ?? this.changedRange(next);
    this.past.push(patch);
    this.historyChars += patch.before.length + patch.after.length;
    this.future = [];
    while (
      this.past.length > 1 &&
      (this.past.length > 1000 || this.historyChars > 32 * 1024 * 1024)
    ) {
      const p = this.past.shift()!;
      this.historyChars -= p.before.length + p.after.length;
    }
    this.text = next;
    this.revision++;
    this.reparse(result);
  }
  private changedRange(next: string): Patch {
    let start = 0;
    while (
      start < next.length &&
      start < this.text.length &&
      next[start] === this.text[start]
    )
      start++;
    let endOld = this.text.length,
      endNew = next.length;
    while (
      endOld > start &&
      endNew > start &&
      this.text[endOld - 1] === next[endNew - 1]
    ) {
      endOld--;
      endNew--;
    }
    return {
      offset: start,
      before: this.text.slice(start, endOld),
      after: next.slice(start, endNew),
    };
  }
  source(text: string, revision: number, strict = false) {
    this.guard(revision);
    this.commit(text, strict);
  }
  markSaved(text: string) {
    this.saved = text;
  }
  undo() {
    const p = this.past.pop();
    if (!p) return;
    this.text =
      this.text.slice(0, p.offset) +
      p.before +
      this.text.slice(p.offset + p.after.length);
    this.future.push(p);
    this.revision++;
    this.reparse();
  }
  redo() {
    const p = this.future.pop();
    if (!p) return;
    this.text =
      this.text.slice(0, p.offset) +
      p.after +
      this.text.slice(p.offset + p.before.length);
    this.past.push(p);
    this.revision++;
    this.reparse();
  }
  private appendItem(
    node: Node,
    content: string,
    splice: (offset: number, length: number, value: string) => void,
  ) {
    const children = node.children ?? [];
    const newline = this.text.indexOf("\n", node.offset);
    const multiline = newline >= 0 && newline < node.offset + node.length;
    const eol = multiline && this.text.includes("\r\n") ? "\r\n" : "\n";
    const indentAt = (offset: number) =>
      /^[\t ]*/.exec(
        this.text.slice(this.text.lastIndexOf("\n", offset) + 1, offset),
      )![0];
    const last = children.at(-1);
    if (last) {
      const separator = multiline ? eol + indentAt(children[0].offset) : " ";
      splice(last.offset + last.length, 0, "," + separator + content);
    } else {
      splice(
        node.offset + 1,
        0,
        multiline ? eol + indentAt(node.offset) + "  " + content : content,
      );
    }
  }
  mutate(command: Mutation, revision: number) {
    this.guard(revision);
    if (this.diagnostics.length)
      throw new Error(
        "Repair source errors and duplicate keys before table editing.",
      );
    if (command.action === "batch") {
      if (command.commands.length === 1) {
        this.mutate(command.commands[0], revision);
        return;
      }
      if (command.commands.length > 10000)
        throw new Error("Select at most 10,000 cells per operation.");
      const draft = new DocumentEngine(this.text);
      draft.columnOrder = new Map(
        [...this.columnOrder].map(([key, values]) => [key, [...values]]),
      );
      for (const operation of command.commands)
        draft.mutate(operation, draft.revision);
      this.commit(draft.text, true);
      this.columnOrder = draft.columnOrder;
      return;
    }
    const n = this.node(command.path);
    const splice = (offset: number, length: number, value: string) =>
      this.commit(
        this.text.slice(0, offset) + value + this.text.slice(offset + length),
        true,
        { offset, before: this.text.slice(offset, offset + length), after: value },
      );
    if (command.action === "column-edit") {
      const draft = new DocumentEngine(this.text);
      const rows = entries(n).filter(([, v]) => v.type === "object");
      if (command.name !== undefined && !command.name.trim())
        throw new Error("Enter a column name.");
      for (const [key, row] of rows) {
        if (!child(row, command.key)) continue;
        const path = [...command.path, key, command.key];
        draft.mutate(
          command.name !== undefined
            ? { action: "rename", path, key: command.name }
            : { action: "remove", path },
          draft.revision,
        );
      }
      this.commit(draft.text, true);
      if (command.name !== undefined) {
        const id = pointer(command.path),
          order = this.columnOrder.get(id);
        if (order)
          this.columnOrder.set(id, [
            ...new Set(
              order.flatMap((key) =>
                key === command.key ? [command.name!, key] : [key],
              ),
            ),
          ]);
      }
      return;
    }
    if (command.action === "relative-row") {
      if (!command.path.length) throw new Error("Select a row inside a table.");
      const parentPath = command.path.slice(0, -1),
        parent = this.node(parentPath);
      if (parent.type !== "object" && parent.type !== "array")
        throw new Error("Select a table row.");
      const content = newRowContent(
        parent,
        command.duplicate ? this.raw(command.path) : undefined,
      );
      const item = n.parent?.type === "property" ? n.parent : n;
      if (command.where === "before") splice(item.offset, 0, content + ", ");
      else splice(item.offset + item.length, 0, ", " + content);
      return;
    }
    if (command.action === "add-row" || command.action === "add-column") {
      if (n.type !== "object" && n.type !== "array")
        throw new Error("Select a table first.");
      if (command.action === "add-row") {
        this.appendItem(n, newRowContent(n), splice);
      } else {
        const keys = rowFields(n);
        const objects = entries(n).filter(([, value]) => value.type === "object");
        if (!command.key.trim()) throw new Error("Enter a column name.");
        if (keys.has(command.key))
          throw new Error("A column with this name already exists.");
        if (keys.size === 200)
          throw new Error("This build supports at most 200 table columns.");
        if (!objects.length)
          throw new Error("Add a row before adding a column.");
        // Append from right to left using original offsets; preserve every existing token.
        // Commit once so a column addition is one undoable transaction.
        const chunks: string[] = [];
        let end = this.text.length,
          size = this.text.length;
        for (let i = objects.length - 1; i >= 0; i--) {
          const row = objects[i][1];
          const last = row.children?.at(-1);
          const offset = last ? last.offset + last.length : row.offset + 1;
          const content =
            (last ? ", " : "") + JSON.stringify(command.key) + ": null";
          size += content.length;
          if (size > MAX_CHARS)
            throw new Error("Document exceeds this build’s size limit.");
          chunks.push(this.text.slice(offset, end), content);
          end = offset;
        }
        chunks.push(this.text.slice(0, end));
        this.commit(chunks.reverse().join(""), true);
      }
      return;
    }
    if (command.action === "replace" || command.action === "insert") {
      const p = parse(command.raw);
      if (p.issues.length || !p.root)
        throw new Error("Enter exactly one valid JSON value.");
    }
    if (command.action === "replace") {
      const replacement = parse(command.raw).root!;
      if (
        !["object", "array"].includes(n.type) &&
        !["object", "array"].includes(replacement.type)
      ) {
        // A validated scalar replacement cannot alter the surrounding syntax structure.
        // Update spans in place instead of allocating a second complete syntax tree.
        const offset = n.offset,
          oldLength = n.length,
          delta = command.raw.length - oldLength;
        if (this.text.length + delta > MAX_CHARS)
          throw new Error("Document exceeds this build’s size limit.");
        const before = this.text.slice(offset, offset + oldLength);
        if (before === command.raw) return;
        const ancestors = new Set<Node>();
        for (let p = n.parent; p; p = p.parent) ancestors.add(p);
        const pending = this.root ? [this.root] : [];
        while (pending.length) {
          const current = pending.pop()! as MutableNode;
          if (current !== n) {
            if (current.offset >= offset + oldLength) current.offset += delta;
            if (
              current.colonOffset !== undefined &&
              current.colonOffset >= offset + oldLength
            )
              current.colonOffset += delta;
            if (ancestors.has(current)) current.length += delta;
          }
          for (const c of current.children ?? []) pending.push(c);
        }
        const target = n as MutableNode;
        target.offset = offset + replacement.offset;
        target.length = replacement.length;
        target.type = replacement.type;
        target.value = replacement.value;
        this.text =
          this.text.slice(0, offset) +
          command.raw +
          this.text.slice(offset + oldLength);
        this.past.push({ offset, before, after: command.raw });
        this.historyChars += before.length + command.raw.length;
        this.future = [];
        while (
          this.past.length > 1 &&
          (this.past.length > 1000 || this.historyChars > 32 * 1024 * 1024)
        ) {
          const p = this.past.shift()!;
          this.historyChars -= p.before.length + p.after.length;
        }
        this.revision++;
      } else splice(n.offset, n.length, command.raw);
      return;
    }
    if (command.action === "rename") {
      if (n.parent?.type !== "property")
        throw new Error("Only object properties can be renamed.");
      const parent = n.parent.parent!;
      const keyNode = n.parent.children![0];
      if (
        parent.children?.some(
          (p) => p !== n.parent && p.children![0].value === command.key,
        )
      )
        throw new Error("A property with that key already exists.");
      splice(keyNode.offset, keyNode.length, JSON.stringify(command.key));
      return;
    }
    if (command.action === "remove") {
      if (command.path.length === 0)
        throw new Error(
          "The root cannot be removed. Replace its value instead.",
        );
      const item = n.parent?.type === "property" ? n.parent : n;
      const siblings = item.parent!.children!;
      const index = siblings.indexOf(item);
      if (siblings.length === 1) splice(item.offset, item.length, "");
      else if (index < siblings.length - 1)
        splice(item.offset, siblings[index + 1].offset - item.offset, "");
      else {
        const previous = siblings[index - 1];
        const start = previous.offset + previous.length;
        splice(start, item.offset + item.length - start, "");
      }
      return;
    }
    if (n.type !== "object" && n.type !== "array")
      throw new Error("Select an object or array to add an item.");
    if (
      n.type === "object" &&
      (command.key === undefined || entries(n).some(([k]) => k === command.key))
    )
      throw new Error("Choose a new, unique property key.");
    const content =
      n.type === "object"
        ? JSON.stringify(command.key) + ": " + command.raw
        : command.raw;
    this.appendItem(n, content, splice);
  }
  private compactPreview(n: Node): string {
    const hit = this.previews.get(n);
    if (hit && hit.revision === this.revision) return hit.text;
    const text = compactJson(
      this.text.slice(n.offset, n.offset + Math.min(n.length, 4096)),
    );
    this.previews.set(n, { revision: this.revision, text });
    return text;
  }
  private cell(
    n: Node | undefined,
    path: Path,
    textLimit = 240,
    focus?: RegExp,
  ): Cell {
    if (!n)
      return { path, type: "missing", display: "missing", container: false };
    const primitiveArray =
      n.type === "array" &&
      (n.children ?? []).every(
        (c) => c.type !== "object" && c.type !== "array",
      );
    const container =
      n.type === "object" || (n.type === "array" && !primitiveArray);
    const empty =
      (n.type === "string" && n.value === "") ||
      ((n.type === "object" || n.type === "array") && !n.children?.length);
    // Bound work before copying or formatting large nested values.
    let display =
      container || primitiveArray
        ? this.compactPreview(n) + (n.length > 4096 ? "…" : "")
        : n.type === "string"
          ? n.value === ""
            ? '""'
            : String(n.value)
          : this.text.slice(n.offset, n.offset + n.length);
    const limit = container || primitiveArray ? 4096 : textLimit;
    const nested = container || primitiveArray;
    const truncated = display.length > limit || (nested && n.length > 4096);
    if (display.length > limit) display = display.slice(0, limit - 3) + "…";
    if (focus && truncated) {
      // A match that already shows in the preview needs no help.
      focus.lastIndex = 0;
      const seen = focus.exec(display);
      const visible = !!seen && seen.index + seen[0].length < display.length;
      if (!visible) {
        // A Find match beyond the preview would be counted but invisible, so show
        // the text around the first match instead of the start of the value.
        const full = nested
          ? compactJson(this.text.slice(n.offset, n.offset + n.length))
          : n.type === "string"
            ? String(n.value)
            : this.text.slice(n.offset, n.offset + n.length);
        focus.lastIndex = 0;
        const m = focus.exec(full);
        if (m && m.index + m[0].length > limit - 3) {
          const start = m.index - Math.min(80, m.index);
          const end = Math.min(full.length, start + limit - 2);
          display =
            (start > 0 ? "…" : "") +
            full.slice(start, end) +
            (end < full.length ? "…" : "");
        }
      }
    }
    return { path, type: n.type as Kind, display, container, empty };
  }
  selection(
    query: Query,
    selection: SheetSelection,
    revision: number,
  ): SelectedCell[][] {
    this.guard(revision);
    if (this.diagnostics.length)
      throw new Error("Repair JSON before copying or pasting.");
    // Only the selected cells are needed: skip building the visible page.
    return this.project(query, selection, undefined, true).selectedCells ?? [];
  }
  deleteRows(query: Query, selection: SheetSelection, revision: number) {
    this.guard(revision);
    if (this.diagnostics.length)
      throw new Error("Repair source errors before deleting rows.");
    if (selection.mode !== "rows") throw new Error("Select rows to delete.");

    const table = this.node(query.path);
    if (table.type !== "array" && table.type !== "object")
      throw new Error("Select a table first.");
    const { rowKeys } = this.project(
      query, undefined, undefined, false, selection.spans,
    );
    const selected = new Set(rowKeys);
    if (!selected.size) return;

    const children = table.children ?? [];
    const parts: string[] = [];
    let start: number | undefined;
    let cursor = 0;
    for (const [index, item] of children.entries()) {
      const key = table.type === "array" ? index : String(item.children![0].value);
      if (selected.has(key)) {
        start ??= index;
        continue;
      }
      if (start !== undefined) {
        parts.push(this.text.slice(cursor, children[start].offset));
        cursor = item.offset;
        start = undefined;
      }
    }
    if (start !== undefined) {
      const last = children.at(-1)!;
      const previous = children[start - 1];
      // At the end of the container, the comma is before the removed rows.
      const from = previous
        ? previous.offset + previous.length
        : children[start].offset;
      parts.push(this.text.slice(cursor, from));
      cursor = last.offset + last.length;
    }
    parts.push(this.text.slice(cursor));
    this.commit(parts.join(""), true);
  }

  project(
    query: Query,
    selection?: SheetSelection,
    locateRowPath?: Path,
    selectionOnly = false,
    rowSpans?: Span[],
  ): Projection & { selectedCells?: SelectedCell[][]; rowKeys?: (string | number)[] } {
    let path = query.path;
    let n: Node | undefined;
    try {
      n = this.node(path);
    } catch {
      path = [];
      n = this.root;
    }
    let sheetRoot = this.diagnostics.length ? undefined : this.root,
      sheetPath: Path = [];
    while (sheetRoot?.type === "object" && sheetRoot.children?.length === 1) {
      const property = sheetRoot.children[0];
      const value = property.children?.[1];
      if (value?.type !== "object") break;
      sheetPath = [...sheetPath, String(property.children![0].value)];
      sheetRoot = value;
    }
    const sheets: NonNullable<Projection["sheets"]> = [];
    let sheetsTruncated = false;
    for (const [index, item] of (sheetRoot?.children ?? []).entries()) {
      const value = sheetRoot?.type === "object" ? item.children?.[1] : item;
      if (!value || (value.type !== "object" && value.type !== "array"))
        continue;
      if (sheets.length === 200) {
        sheetsTruncated = true;
        break;
      }
      const key =
        sheetRoot?.type === "object" ? String(item.children![0].value) : index;
      sheets.push({
        label: String(key),
        path: [...sheetPath, key],
        kind: value.type as Kind,
      });
    }
    const common = {
      sheets,
      sheetsTruncated,
      sheetParent:
        sheetRoot?.type === "object" || sheetRoot?.type === "array"
          ? ({
              path: sheetPath,
              kind: sheetRoot.type,
              size: sheetRoot.children?.length ?? 0,
            } satisfies NonNullable<Projection["sheetParent"]>)
          : undefined,
      revision: this.revision,
      dirty: this.text !== this.saved,
      undo: !!this.past.length,
      redo: !!this.future.length,
      diagnostics: this.diagnostics,
      path,
      kind: n?.type as Kind | undefined,
      rootKind: this.root?.type as Kind | undefined,
      bytes: new TextEncoder().encode(this.text).length,
    };
    if (!n || this.diagnostics.length)
      return {
        ...common,
        headers: [],
        columnKinds: [],
        rows: [],
        children: [],
        truncatedChildren: false,
        recordsAvailable: false,
        total: 0,
        matched: 0,
        page: 0,
        pages: 1,
      };
    const items = entries(n);
    let recordsAvailable =
      items.length > 0 && items.some(([, v]) => v.type === "object");
    let records = recordsAvailable && query.records;
    let headers: string[] = [],
      keys: string[] = [];
    const mixed = items.some(([, v]) => v.type !== "object");
    const inputKinds = new Map<string, Kind>();
    if (records) {
      const discovered = new Set<string>();
      const kinds = new Map<string, Set<Kind>>();
      for (const [, value] of items) {
        if (value.type !== "object") continue;
        for (const [key, cell] of entries(value)) {
          discovered.add(String(key));
          if (
            cell.type !== "null" &&
            !(cell.type === "string" && cell.value === "")
          ) {
            const set = kinds.get(String(key)) ?? new Set<Kind>();
            set.add(cell.type as Kind);
            kinds.set(String(key), set);
          }
        }
      }
      for (const [key, set] of kinds)
        if (set.size === 1) inputKinds.set(key, [...set][0]);
      const tableId = pointer(path);
      const established = this.columnOrder.get(tableId) ?? [];
      keys = [
        ...established.filter((k) => discovered.has(k)),
        ...[...discovered].filter((k) => !established.includes(k)),
      ];
      this.columnOrder.set(tableId, [...new Set([...established, ...keys])]);
      if (keys.length > 200) {
        records = false;
        recordsAvailable = false;
      }
      headers = [
        n.type === "array" ? "Index" : "Key",
        ...keys,
        ...(mixed ? ["Single value"] : []),
      ];
    }
    if (!records)
      headers =
        n.type === "object"
          ? ["Key", "Value"]
          : n.type === "array"
            ? ["Index", "Value"]
            : ["Value"];
    if (!records && n.type === "array") {
      const kinds = new Set(
        items.flatMap(([, value]) =>
          value.type === "null" ||
          (value.type === "string" && value.value === "")
            ? []
            : [value.type as Kind],
        ),
      );
      if (kinds.size === 1) inputKinds.set("$value", [...kinds][0]);
    }
    const hideIndex = n.type === "array" && query.showIndex === false;
    let columnKinds: ColumnKind[] = records
      ? [
          n.type === "array" ? "index" : "key",
          ...keys.map(() => "field" as const),
          ...(mixed ? ["mixed" as const] : []),
        ]
      : n.type === "object"
        ? ["key", "value"]
        : n.type === "array"
          ? ["index", "value"]
          : ["value"];
    if (hideIndex) {
      headers = headers.slice(1);
      columnKinds = columnKinds.slice(1);
    }
    const metadataColumn = (index: number) =>
      columnKinds[index] === "key" || columnKinds[index] === "index";
    // Keep only node references for the complete collection; construct cells for one page.
    const all = items.length
      ? items
      : n.type === "object" || n.type === "array"
        ? []
        : [["", n] as [string, Node]];
    const pathOf = (key: string | number): Path =>
      n!.type === "object" || n!.type === "array" ? [...path, key] : path;
    // Raised after paging, once the number of cells to send is known.
    let textLimit = 240;
    // Set only while building the visible page; filtering and sorting use plain cells.
    let focus: RegExp | undefined;
    const getCell = (item: [string | number, Node], column: number): Cell => {
      const [key, value] = item,
        p = pathOf(key),
        c = this.cell(value, p, textLimit, focus);
      if (records) {
        column += hideIndex ? 1 : 0;
        if (column === 0) return { ...c, display: String(key) };
        if (column > keys.length)
          return value.type !== "object"
            ? c
            : {
                path: p,
                type: "missing",
                display: "",
                container: false,
                writable: false,
              };
        if (value.type !== "object")
          return {
            path: p,
            type: "missing",
            display: "",
            container: false,
            writable: false,
          };
        const field = keys[column - 1];
        const result = this.cell(
          child(value, field),
          [...p, field],
          textLimit,
          focus,
        );
        if (result.type === "missing" || result.type === "null") {
          result.inputKind = inputKinds.get(field) ?? "string";
        }
        return result;
      }
      if (
        !records &&
        n!.type === "array" &&
        (c.type === "null" || c.type === "missing")
      )
        c.inputKind = inputKinds.get("$value") ?? "string";
      return column === headers.length - 1 ? c : { ...c, display: String(key) };
    };
    const total = all.length;
    const valueKey = (item: [string | number, Node], index: number) => {
      const c = getCell(item, index);
      const metadata = metadataColumn(index);
      const full = metadata
        ? c.display
        : c.type === "missing"
          ? ""
          : c.type === "string"
            ? String(this.node(c.path).value)
            : this.raw(c.path);
      return {
        key: JSON.stringify([metadata ? "label" : c.type, full]),
        label:
          c.type === "missing"
            ? "(Not set)"
            : c.type === "null"
              ? "(Blank / null)"
              : full === ""
                ? "(Empty text)"
                : full,
      };
    };
    let filterOptions: { key: string; label: string }[] | undefined,
      filterOptionsTruncated = false;
    if (
      query.optionsColumn !== undefined &&
      query.optionsColumn >= 0 &&
      query.optionsColumn < headers.length
    ) {
      const choices = new Map<string, string>();
      for (const item of all) {
        const v = valueKey(item, query.optionsColumn);
        if (choices.has(v.key)) continue;
        if (choices.size >= 2000) {
          filterOptionsTruncated = true;
          break;
        }
        choices.set(v.key, v.label);
      }
      filterOptions = [...choices].map(([key, label]) => ({ key, label }));
    }
    let filtered = all;
    const search = query.search;
    const matchesText = textMatcher(search, {
      caseSensitive: query.searchCaseSensitive,
      wholeWord: query.searchWholeWord,
    });
    const matchesCell = (item: [string | number, Node], column: number) => {
      const cell = getCell(item, column);
      if (metadataColumn(column)) return matchesText(cell.display);
      if (cell.type === "string")
        return matchesText(String(this.node(cell.path).value));
      if (matchesText(cell.display)) return true;
      if (cell.type !== "object" && cell.type !== "array") return false;
      // Nested values are previewed up to 4,096 characters; search the rest too.
      const node = this.node(cell.path);
      return (
        node.length > 4096 &&
        matchesText(
          compactJson(this.text.slice(node.offset, node.offset + node.length)),
        )
      );
    };
    const cacheKey = JSON.stringify([
      this.revision,
      pointer(path),
      records,
      headers,
      query.search,
      query.searchCaseSensitive,
      query.searchWholeWord,
      query.filters,
      query.valueFilters,
      query.sort,
    ]);
    const cached = this.rowCache.find((entry) => entry.key === cacheKey);
    if (cached) filtered = cached.filtered;
    else {
      if (search)
        filtered = all.filter((item) =>
          headers.some((_, i) => matchesCell(item, i)),
        );
      for (const [column, term] of Object.entries(query.filters ?? {})) {
        const index = Number(column);
        if (
          !term ||
          !Number.isInteger(index) ||
          index < 0 ||
          index >= headers.length
        )
          continue;
        filtered = filtered.filter((item) => {
          const cell = getCell(item, index);
          const text =
            cell.type === "string"
              ? String(this.node(cell.path).value)
              : cell.display;
          return text.toLocaleLowerCase().includes(term.toLocaleLowerCase());
        });
      }
      for (const [column, selected] of Object.entries(
        query.valueFilters ?? {},
      )) {
        const index = Number(column);
        if (index < 0 || index >= headers.length) continue;
        const allowed = new Set(selected);
        filtered = filtered.filter((item) =>
          allowed.has(valueKey(item, index).key),
        );
      }
      if (
        query.sort &&
        Number.isInteger(query.sort.column) &&
        query.sort.column >= 0 &&
        query.sort.column < headers.length
      ) {
        const { column, direction } = query.sort,
          sign = direction === "ASC" ? 1 : -1;
        // Cache sort values once; never compare truncated display text for numeric cells.
        const valueColumn = !metadataColumn(column);
        const indexed = filtered.map((item) => {
          const c = getCell(item, column);
          const node = c.type === "missing" ? undefined : this.node(c.path);
          const full =
            valueColumn && node
              ? node.type === "string"
                ? String(node.value)
                : this.raw(c.path)
              : c.display;
          return { item, cell: c, full };
        });
        indexed.sort((a, b) => {
          let cmp = 0;
          if (columnKinds[column] === "index")
            cmp = Number(a.cell.display) - Number(b.cell.display);
          else if (valueColumn && a.cell.type !== b.cell.type)
            cmp =
              TYPE_ORDER.indexOf(a.cell.type) - TYPE_ORDER.indexOf(b.cell.type);
          else if (valueColumn && a.cell.type === "number")
            cmp = compareNumbers(a.full, b.full);
          else cmp = a.full < b.full ? -1 : a.full > b.full ? 1 : 0;
          return sign * cmp;
        });
        filtered = indexed.map((x) => x.item);
      }
      this.rowCache.unshift({ key: cacheKey, filtered });
      this.rowCache.length = Math.min(this.rowCache.length, 3);
    }
    if (rowSpans) {
      const rowKeys: (string | number)[] = [];
      for (const [start, end] of rowSpans)
        for (
          let index = Math.max(0, start);
          index <= Math.min(end, filtered.length - 1);
          index++
        )
          rowKeys.push(filtered[index][0]);
      return { path, rowKeys } as never;
    }
    const searchHeaderMatches = search
      ? headers.flatMap((name, i) =>
          !metadataColumn(i) && matchesText(name) ? [i] : [],
        )
      : undefined;
    let searchMatchCount = 0;
    let searchSelection: { row: number; column: number } | undefined;
    let searchIndex: number | undefined;
    if (search && !selectionOnly) {
      const known = cached?.matches;
      const positions: number[] = [];
      let overflow = false;
      if (known) {
        searchMatchCount = known.length / 2;
        if (
          query.searchResult !== undefined &&
          query.searchResult < searchMatchCount
        ) {
          searchSelection = {
            row: known[query.searchResult * 2],
            column: known[query.searchResult * 2 + 1],
          };
          searchIndex = query.searchResult;
        }
      } else {
        for (let row = 0; row < filtered.length; row++) {
          for (let column = 0; column < headers.length; column++) {
            if (!matchesCell(filtered[row], column)) continue;
            if (!overflow) {
              positions.push(row, column);
              // Bound the memory kept for very large result sets.
              if (positions.length > 2_000_000) overflow = true;
            }
            if (
              query.searchResult !== undefined &&
              searchMatchCount === query.searchResult
            ) {
              searchSelection = { row, column };
              searchIndex = searchMatchCount;
            }
            searchMatchCount++;
          }
        }
        const entry = this.rowCache.find((e) => e.key === cacheKey);
        if (entry && !overflow) entry.matches = positions;
      }
    }
    const locatedIndex =
      locateRowPath === undefined
        ? -1
        : filtered.findIndex((item) => {
            const candidate = pathOf(item[0]);
            return (
              candidate.length === locateRowPath.length &&
              candidate.every((part, i) => part === locateRowPath[i])
            );
          });
    const locatedRow = locatedIndex < 0 ? undefined : locatedIndex;
    let selectedCells: SelectedCell[][] | undefined;
    if (selection) {
      if (selectedCellCount(selection, filtered.length, headers.length) > 10000)
        throw new Error(
          "Select at most 10,000 cells for clipboard operations.",
        );
      // Visit only selected coordinates after the cell-count guard. A one-cell copy
      // must not scan every column of every row in a large document.
      const indices = (axis: "rows" | "columns", limit: number): number[] => {
        const key = axis === "rows" ? "r" : "c";
        const spans =
          selection.mode === axis
            ? selection.spans
            : selection.mode === "cells"
              ? [
                  [
                    Math.min(selection.anchor[key], selection.end[key]),
                    Math.max(selection.anchor[key], selection.end[key]),
                  ],
                ]
              : [[0, limit - 1]];
        const result: number[] = [];
        for (const [start, end] of spans)
          for (let i = Math.max(0, start); i <= Math.min(limit - 1, end); i++)
            result.push(i);
        return result;
      };
      const columns = indices("columns", headers.length);
      selectedCells = columns.length
        ? indices("rows", filtered.length).map((r) =>
            columns.map((c) => ({
              cell: getCell(filtered[r], c),
              ...(metadataColumn(c)
                ? { identifier: String(filtered[r][0]) }
                : {}),
            })),
          )
        : [];
    }
    // Callers that only need the selected cells never use the rest.
    if (selectionOnly) return { selectedCells } as never;
    const matched = filtered.length,
      pages = Math.max(1, Math.ceil(matched / PAGE_SIZE)),
      page = Math.max(
        0,
        Math.min(
          searchSelection
            ? Math.floor(searchSelection.row / PAGE_SIZE)
            : query.page,
          pages - 1,
        ),
      );
    if (query.previewChars) {
      const pageCells =
        Math.min(PAGE_SIZE, Math.max(0, matched - page * PAGE_SIZE)) *
        Math.max(1, headers.length);
      const budget = Math.floor(PREVIEW_BUDGET / Math.max(1, pageCells));
      textLimit = Math.max(240, Math.min(4096, query.previewChars, budget));
    }
    if (search)
      focus = searchPattern(search, {
        caseSensitive: query.searchCaseSensitive,
        wholeWord: query.searchWholeWord,
      });
    const rows = filtered
      .slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE)
      .map((item) => {
        const p = pathOf(item[0]);
        return {
          id: pointer(p),
          label: String(item[0]),
          path: p,
          canOpenAsTable: item[1].type === "object" || item[1].type === "array",
          cells: headers.map((_, i) => getCell(item, i)),
        };
      });
    focus = undefined;
    const containers = items.filter(
      ([, v]) => v.type === "object" || v.type === "array",
    );
    return {
      ...common,
      headers,
      columnKinds,
      selectedCells,
      locatedRow,
      searchMatchCount,
      searchHeaderMatches,
      searchIndex,
      searchSelection,
      filterOptions,
      filterOptionsTruncated,
      rows,
      total,
      matched,
      page,
      pages,
      recordsAvailable,
      children: containers.slice(0, 200).map(([key, v]) => ({
        label: String(key),
        path: [...path, key],
        kind: v.type as Kind,
      })),
      truncatedChildren: containers.length > 200,
    };
  }
}
