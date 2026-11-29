import { describe, expect, it } from "vitest";
import { moveItem, orderedSkillIds } from "./helpers";

describe("moveItem", () => {
  it("moves an item up or down and leaves the input untouched", () => {
    const list = ["a", "b", "c"];
    expect(moveItem(list, 0, 2)).toEqual(["b", "c", "a"]);
    expect(moveItem(list, 2, 0)).toEqual(["c", "a", "b"]);
    expect(moveItem(list, 5, 0)).toEqual(list);
    expect(list).toEqual(["a", "b", "c"]);
  });
});

describe("orderedSkillIds", () => {
  it("sorts links by order", () => {
    expect(
      orderedSkillIds([
        { agent_id: "a", skill_id: "second", order: 1 },
        { agent_id: "a", skill_id: "first", order: 0 },
      ]),
    ).toEqual(["first", "second"]);
  });
});
