import { Text } from "@codemirror/state";
import { expect, it } from "vitest";
import { bracketPairs } from "../src/editor/foldTrack";

it("finds distant closing brackets even when strings contain escapes and brackets", () => {
  const source = JSON.stringify(
    { nested: Array(10000).fill('"}]\\[') },
    null,
    2,
  );
  const doc = Text.of(source.split("\n"));
  const pairs = bracketPairs(doc);
  expect(pairs.size).toBe(2);
  expect(pairs.get(1)).toBe(source.length - 1);
  expect(pairs.get(source.indexOf("[") + 1)).toBe(source.lastIndexOf("]"));
});
