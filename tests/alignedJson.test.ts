import { expect, it } from "vitest";
import { alignJson, copyRegion } from "../src/editor/alignedJson";
import { alignedChanges } from "../src/editor/reviewComparison";

it("matches reordered keys under the same parent without rounding numbers", () => {
  const { before, after } = alignJson(
    '{"a":{"id":9007199254740993,"n":2},"b":{"n":3}}',
    '{"b":{"n":3},"a":{"n":2,"id":9007199254740993}}',
  );
  expect(before).toContain("9007199254740993");
  expect(after).toBe(before);
  expect(alignedChanges(before, after)).toEqual([]);
});

it("aligns after insertions and type changes, keeping array order", () => {
  const a = {
    list: [{ id: 1 }, { id: 3 }],
    only: { x: 1 },
    node: false,
    end: "ok",
  };
  const b = {
    end: "ok",
    list: [{ id: 1 }, { id: 2 }, { id: 3 }],
    node: { n: 3 },
    extra: true,
  };
  const { before, after } = alignJson(JSON.stringify(a), JSON.stringify(b));
  expect(JSON.parse(before)).toEqual(a);
  expect(JSON.parse(after)).toEqual(b);
  for (const text of ['"id": 3', '"end":', '"node":'])
    expect(before.split("\n").findIndex((l) => l.includes(text))).toEqual(
      after.split("\n").findIndex((l) => l.includes(text)),
    );
});
it("retains duplicate properties and highlights each differing emoji intact", () => {
  const { before, after } = alignJson('{"k":"😀","k":2}', '{"k":"😃","k":3}');
  const edits = alignedChanges(before, after);
  expect(edits.map((c) => before.slice(c.fromA, c.toA))).toEqual(["😀", "2"]);
  expect(edits.map((c) => after.slice(c.fromB, c.toB))).toEqual(["😃", "3"]);
});
it("handles more than 8 MiB and 500k tokens with dense repeated changes", () => {
  const text = (n: number) =>
    "[" +
    ('{"v":' + n + ',"name":"' + "x".repeat(64) + '"},').repeat(60000) +
    "null]";
  const { before, after } = alignJson(text(1), text(2));
  expect(alignedChanges(before, after)).toHaveLength(60000);
});

it("copies a selected value in either direction while preserving unrelated text", () => {
  const left = '{"a":{"id":9007199254740993,"keep":1},"b":2}';
  const right = '\uFEFF{\r\n  "b": 7, "a": {"keep":4, "id": 3}\r\n}\r\n';
  const range = { first: 3, last: 3 };
  expect(copyRegion(left, right, { ...range, forward: true })).toBe(
    right.replace('"id": 3', '"id": 9007199254740993'),
  );
  expect(copyRegion(left, right, { ...range, forward: false })).toBe(
    left.replace("9007199254740993", "3"),
  );
});

it("copies added and removed members, type changes and array inserts without losing neighbors", () => {
  for (const [left, right] of [
    ['{"a":{"x":[1,2]},"b":4}', '{"b":4}'],
    ["[1,2,3]", "[1,3]"],
    ['{"a":false}', '{"a":[{"b":true}]}'],
    ['{"a":1}', '{"b":2}'],
    ['{"a":{}}', '{"a":{"b":2,"c":3}}'],
  ]) {
    for (const forward of [true, false]) {
      const result = copyRegion(left, right, { first: 1, last: 100, forward });
      expect(JSON.parse(result)).toEqual(JSON.parse(forward ? left : right));
    }
  }
});
