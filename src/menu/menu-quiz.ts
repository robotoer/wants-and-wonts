/**
 * One question at a time (spec ED-24): a menu as a sequence of steps. Each item is
 * a question; after each group's items comes "anything else for this group?";
 * at the end, "done". Steps are keyed by item id, so a step keeps its place when
 * items are added, answered or reordered elsewhere.
 */

import { RelationshipMenu } from "../model/menu";

export type QuizStep =
  | { kind: "item"; key: string; group: string; itemIndex: number; groupIndex: number }
  | { kind: "add"; key: string; group: string; groupIndex: number }
  | { kind: "done"; key: "done" };

export const quizSteps = (menu: RelationshipMenu): QuizStep[] => [
  ...Object.entries(menu).flatMap(([group, items], groupIndex): QuizStep[] => [
    ...items.map(
      (item, itemIndex): QuizStep => ({
        kind: "item",
        key: `item:${item.id ?? `${group}\u0000${itemIndex}`}`,
        group,
        itemIndex,
        groupIndex,
      })
    ),
    { kind: "add", key: `add:${group}`, group, groupIndex },
  ]),
  { kind: "done", key: "done" },
];

/** Where to start: the first question nobody has answered yet, or "done" if all are. */
export const firstOpenStep = (menu: RelationshipMenu, steps: QuizStep[] = quizSteps(menu)): string => {
  const open = steps.find((s) => s.kind === "item" && !menu[s.group]?.[s.itemIndex]?.value);
  return open?.key ?? "done";
};

/** How many items are answered, of how many (blank items don't count). */
export const quizProgress = (menu: RelationshipMenu): { answered: number; total: number } => {
  const items = Object.values(menu).flat().filter((i) => i.item.trim());
  return { answered: items.filter((i) => i.value).length, total: items.length };
};
