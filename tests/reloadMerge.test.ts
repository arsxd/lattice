import { expect, test } from "vitest";
import {
  assembleReloadMerge,
  planReloadMerge,
  suggestReloadMerge,
} from "../src/workspace/reloadMerge";

test("keeps a local edit and one of two adjacent disk edits", () => {
  const base = '{\n  "price": 10,\n  "stock": 2,\n  "title": "Old"\n}';
  const local = base.replace("10", "12");
  const disk = base.replace("2,", "4,").replace("Old", "New");
  const plan = planReloadMerge(base, local, disk)!;
  expect(plan.regions.map((region) => region.kind)).toEqual([
    "local",
    "disk",
    "disk",
  ]);
  expect(suggestReloadMerge(plan)).toBe(disk.replace("10", "12"));
  const result = assembleReloadMerge(plan, (region, index) =>
    index === 2
      ? region.original
      : region.kind === "disk"
        ? region.disk
        : region.local,
  );
  expect(JSON.parse(result)).toEqual({ price: 12, stock: 4, title: "Old" });
});

test("groups an overlapping replacement and keeps a separate edit selectable", () => {
  const base = '{\n  "price": 10,\n  "stock": 2\n}';
  const local = base.replace("10", "12");
  const disk = base.replace("10", "14").replace("2\n", "4\n");
  const plan = planReloadMerge(base, local, disk)!;
  expect(plan.regions.map((region) => region.kind)).toEqual([
    "conflict",
    "disk",
  ]);
  expect(suggestReloadMerge(plan)).toBeUndefined();
  expect(assembleReloadMerge(plan, (region) => region.local)).toBe(local);
  expect(assembleReloadMerge(plan, (region) => region.disk)).toBe(disk);
});
