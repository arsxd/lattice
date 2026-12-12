import { prepareReview } from "../src/editor/reviewFormat";
import fc from "fast-check";
import { expect, it, vi } from "vitest";
import { compareReviewText } from "../src/editor/reviewComparison";
it("keeps unchanged JSON lines outside changes when edits are far apart", () => {
  const before = JSON.stringify(
    Array.from({ length: 240 }, (_, id) => ({
      id,
      logo: null,
      name: null,
      prices: Array.from({ length: 24 }, (_, i) => ({
        amount: i,
        category: "regular",
      })),
    })),
    null,
    2,
  );
  let after = before;
  for (const id of [1, 40, 80, 120, 160, 200])
    after = after.replace(`"id": ${id},`, '"id": 445,');
  const result = compareReviewText(before, after);
  expect(result.complete).toBe(true);
  expect(result.changes).toHaveLength(6);
  for (const change of result.changes) {
    expect(before.slice(change.fromA, change.toA)).toMatch(/^\d+$/);
    expect(after.slice(change.fromB, change.toB)).toMatch(/^\d+$/);
  }
});
it("handles inserted and removed lines without losing offsets or Unicode", () => {
  const a = '[\n  "α",\n  "keep",\n  "remove"\n]\n',
    b = '[\n  "α",\n  "insert",\n  "keep"\n]\n';
  const result = compareReviewText(a, b);
  let restored = a;
  for (const change of [...result.changes].reverse())
    restored =
      restored.slice(0, change.fromA) +
      b.slice(change.fromB, change.toB) +
      restored.slice(change.toA);
  expect(restored).toBe(b);
  expect(result.complete).toBe(true);
});
it("reports an exhausted budget instead of inventing broad replacements", () => {
  expect(
    compareReviewText("before\n", "after\n", { maxEditLength: 0 }),
  ).toEqual({ changes: [], complete: false });
});
it("reports timeout exhaustion before refining a changed region", () => {
  const clock = vi
    .spyOn(performance, "now")
    .mockReturnValueOnce(0)
    .mockReturnValue(201);
  try {
    expect(compareReviewText("before\n", "after\n")).toEqual({
      changes: [],
      complete: false,
    });
  } finally {
    clock.mockRestore();
  }
});
it("retains exact emoji, whitespace, and newline changes", () => {
  for (const [a, b] of [
    ["😀 α\nkeep\n", "😀 β\nkeep\n"],
    ["a\n", "a"],
    ["a", "a\n"],
    [" x\n", "  x\n"],
  ]) {
    const result = compareReviewText(a, b);
    let text = a;
    for (const c of [...result.changes].reverse())
      text =
        text.slice(0, c.fromA) + b.slice(c.fromB, c.toB) + text.slice(c.toA);
    expect(result.complete).toBe(true);
    expect(text).toBe(b);
  }
});
it("creates precise display chunks rather than one large unchanged region", async () => {
  const { Chunk } = await import("@codemirror/merge");
  const { sourceDocumentText } = await import("../src/editor/sourceText");
  const before = Array.from(
    { length: 1000 },
    (_, i) => `{"id":${i},"unchanged":"${"x".repeat(100)}"}\n`,
  ).join("");
  let after = before;
  for (const id of [1, 200, 400, 600, 800, 999])
    after = after.replace(`"id":${id},`, '"id":445,');
  const chunks = Chunk.build(
    sourceDocumentText(before),
    sourceDocumentText(after),
    { override: (a, b) => compareReviewText(a, b).changes },
  );
  expect(chunks).toHaveLength(6);
  expect(chunks.every((c) => c.toA - c.fromA < 200)).toBe(true);
});

it("reconstructs arbitrary small text changes with exact UTF-16 offsets", () => {
  const text = fc
    .array(fc.constantFrom("a", "b", "\n", "\r", "😀", "α", " ", "\t"), {
      maxLength: 60,
    })
    .map((parts) => parts.join(""));
  fc.assert(
    fc.property(text, text, (before, after) => {
      const result = compareReviewText(before, after);
      expect(result.complete).toBe(true);
      let restored = before;
      for (const c of [...result.changes].reverse())
        restored =
          restored.slice(0, c.fromA) +
          after.slice(c.fromB, c.toB) +
          restored.slice(c.toA);
      expect(restored).toBe(after);
    }),
    { numRuns: 250 },
  );
});
it("completes scattered edits within a bounded edit distance per region", () => {
  // Keep the large fixture, but bound algorithmic work instead of wall time.
  // An unsplit diff exceeds this edit limit; individual edited regions do not.
  const words = [
    "id",
    "type",
    "actor",
    "login",
    "repo",
    "name",
    "payload",
    "ref",
    "size",
    "url",
  ];
  const rows = Array.from({ length: 300_000 }, (_, i) => {
    const w = words[i % words.length];
    return `${" ".repeat(2 + (i % 5) * 2)}"${w}": ${i % 3 ? `"v${i}-${(i * 7919) % 100003}"` : i},`;
  });
  const join = (r: string[]) => ["{", ...r, '  "last": 0', "}"].join("\n");
  const before = join(rows);
  const edit = (at: number[]) => {
    const copy = [...rows];
    for (const i of at) copy[i] = copy[i].replace(/"[^"]*"|\d+/, '"CHANGED"');
    return join(copy);
  };
  const limits = { timeout: Infinity, maxEditLength: 32 };
  const one = compareReviewText(before, edit([5000]), limits);
  expect(one.complete).toBe(true);
  expect(one.changes.length).toBe(1);
  const spreads = [
    [10, 70_000, 140_000, 210_000, 290_000],
    Array.from({ length: 50 }, (_, i) => 100 + i * 5_800),
    Array.from({ length: 300 }, (_, i) => 100 + i * 990),
  ];
  for (const spread of spreads) {
    const result = compareReviewText(before, edit(spread), limits);
    expect(result.complete).toBe(true);
    expect(result.changes.length).toBe(spread.length);
    for (const change of result.changes)
      expect(change.toA - change.fromA).toBeLessThan(80); // one edited line each
  }
}, 30_000);
it("handles an edit on the first and last line, and a swap of everything", () => {
  const a = "first\nmiddle\nlast";
  expect(compareReviewText(a, "FIRST\nmiddle\nLAST").changes.length).toBe(2);
  const everything = compareReviewText("a\nb\nc", "x\ny\nz");
  expect(everything.complete).toBe(true);
  expect(everything.changes.length).toBeGreaterThan(0);
  expect(compareReviewText("same", "same").changes).toEqual([]);
});

it("compares equivalent JSON across indentation, line endings and compact layout", () => {
  const before =
    '{\r\n  "id": 9007199254740993,\r\n  "notes": ["a  b", "\\u0041"]\r\n}\r\n';
  const after = '{"id":9007199254740993,"notes":["a  b","\\u0041"]}';
  const result = prepareReview(before, after);
  expect(result?.before).toBe(result?.after);
  expect(result?.after).toContain("9007199254740993");
  expect(result?.after).toContain('"a  b"');
  expect(result?.after).toContain('"\\u0041"');
});

it("keeps value edits and property order visible after removing formatting noise", () => {
  const result = prepareReview(
    '{\n  "id": 9007199254740993,\n  "message": "a  b"\n}',
    '{"id":9007199254740994,"message":"a b"}',
  );
  expect(result?.before).toContain('"message": "a  b"');
  expect(result?.after).toContain('"message": "a b"');
  expect(result?.after).toContain("9007199254740994");
  expect(prepareReview('{"a":1,"b":2}', '{"b":2,"a":1}')?.before).not.toBe(
    prepareReview('{"a":1,"b":2}', '{"b":2,"a":1}')?.after,
  );
  expect(prepareReview('{"a":1}', '{"a":}')).toBeNull();
});
