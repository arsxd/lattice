import { describe, expect, it } from "vitest";
import { planNeutralMerge } from "../src/workspace/neutralMerge";

describe("neutral JSON merge", () => {
  it("keeps agreements and includes only the one-sided fields requested", () => {
    const plan = planNeutralMerge(
      '{"same":9007199254740993,"details":{"target":true,"leftOnly":null}}',
      '{"details":{"target":"true","rightOnly":0},"same":9007199254740993}',
    )!;
    const positions = new Map(
      plan.differences.map((row, index) => [row.path, index]),
    );
    expect(plan.differences.map((row) => row.path)).toEqual([
      "/details/target",
      "/details/leftOnly",
      "/details/rightOnly",
    ]);
    expect(plan.assemble({})).toBeUndefined();
    const result = plan.assemble({
      [positions.get("/details/target")!]: "right",
      [positions.get("/details/leftOnly")!]: "left",
    })!;
    expect(result).toContain("9007199254740993");
    expect(JSON.parse(result).details).toEqual({
      target: "true",
      leftOnly: null,
    });
  });

  it("keeps a reordered array as one choice and preserves the chosen number token", () => {
    const plan = planNeutralMerge(
      '{"list":[0,9007199254740997],"value":1e400}',
      '{"list":[9007199254740997,0],"value":1e400}',
    )!;
    expect(plan.differences).toEqual([
      {
        path: "/list",
        kind: "both",
        left: "[0,9007199254740997]",
        right: "[9007199254740997,0]",
      },
    ]);
    expect(plan.assemble({ 0: "right" })).toMatch(
      /\[\s*9007199254740997,\s*0\s*\]/,
    );
    expect(plan.assemble({ 0: "right" })).toContain("1e400");
  });

  it("rejects duplicate keys even in a subtree found on only one side", () => {
    expect(
      planNeutralMerge('{"leftOnly":{"key":1,"key":2}}', "{}"),
    ).toBeUndefined();
  });
});
