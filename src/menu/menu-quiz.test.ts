import { firstOpenStep, quizProgress, quizSteps } from "./menu-quiz";
import { RelationshipMenu } from "../model/menu";

const menu: RelationshipMenu = {
  Touch: [
    { id: "a", item: "Kissing", value: "must-have" },
    { id: "b", item: "Cuddling" },
  ],
  Home: [{ id: "c", item: "Living together" }],
};

describe("one question at a time: steps (ED-24)", () => {
  it("asks each item, then 'anything else?' per group, then done", () => {
    expect(quizSteps(menu).map((s) => s.key)).toEqual(["item:a", "item:b", "add:Touch", "item:c", "add:Home", "done"]);
  });

  it("starts at the first unanswered item, or done when all are answered", () => {
    expect(firstOpenStep(menu)).toBe("item:b");
    const all = { Touch: menu.Touch.map((i) => ({ ...i, value: "maybe" as const })), Home: [{ id: "c", item: "x", value: "maybe" as const }] };
    expect(firstOpenStep(all)).toBe("done");
  });

  it("keeps a step's key when other items change", () => {
    const added = { ...menu, Touch: [...menu.Touch, { id: "d", item: "Hugging" }] };
    expect(quizSteps(added).findIndex((s) => s.key === "item:c")).toBe(4);
  });

  it("counts answered items, ignoring blank ones", () => {
    expect(quizProgress({ ...menu, Home: [...menu.Home, { item: "  " }] })).toEqual({ answered: 1, total: 3 });
  });
});
