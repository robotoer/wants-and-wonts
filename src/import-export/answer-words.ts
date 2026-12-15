/**
 * Shared types, answer-word normalization, and menu-building helpers for
 * third-party menu importers (spec SV-16).
 */

import { createDict } from "../lib/dict";
import { Person, RelationshipMenu, RelationshipMenuItemValue } from "../model/menu";

/** A menu read from a file, before it gets a title or a saved id. */
export type ImportedMenu = {
  title: string;
  menu: RelationshipMenu;
  person?: Person;
};

export type FormatSource = "relationshipmenu" | "table" | "outline";

export type FormatImport = {
  source: FormatSource;
  menus: ImportedMenu[];
  /** Rows, sections or items the reader couldn't use, for an honest summary. */
  skipped: number;
};

export const text = (value: unknown): string => (typeof value === "string" ? value.trim() : "");

/** Words people answer with, in every spelling we've seen, mapped to our five values. */
const ANSWER_WORDS: [RegExp, RelationshipMenuItemValue][] = [
  [/^(must|must[-\s]?have|must have|need|needed|required|essential|yes|yep|definitely|absolutely|😍|❤️|♥️|⭐|🌟|★|✅|✔️|☑️|✔|🔴|■|▪|2)$/i, "must-have"],
  [
    /^(like|like[-\s]?to[-\s]?have|like to have|would like|want|wanted|prefer|preferred|happy with|nice to have|would be nice|🙂|😊|👍|💚|💙|🟢|✅✅|⭕|♥|1)$/i,
    "like-to-have",
  ],
  [/^(maybe|perhaps|unsure|not sure|open|open to it|sometimes|it depends|depends|neut(ral)?|🤷|🤔|❔|❓|❓❓|❓❌❓|\?|🟡|0)$/i, "maybe"],
  [/^(soft[\s-]?no|rather not|would rather not|prefer not|i'd rather not|leaning no|not really|🔶|🟠)$/i, "soft-no"],
  [
    /^(off|off[-\s]?limits|off limits|no|nope|never|hard no|not for me|boundary|deal ?breaker|🚫|⛔|❌|✖️|✖|✕|✗|✘|🛑|🔴)$/i,
    "off-limits",
  ],
];

/** Our value for an answer as written, or undefined (blank, a dash, "n/a"). */
export const answerValue = (raw: unknown): RelationshipMenuItemValue | undefined => {
  if (typeof raw !== "string" && typeof raw !== "number") return undefined;
  const value = String(raw)
    .replace(/[()[\]{}"'.:;!*_`]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!value || /^(n\/?a|none|null|-|—|–)$/i.test(value)) return undefined;
  for (const [pattern, answer] of ANSWER_WORDS) if (pattern.test(value)) return answer;
  return undefined;
};

export const newMenu = (): RelationshipMenu => createDict() as RelationshipMenu;

/** Adds an item, keeping the first answer and note when a file repeats it. */
export const addItem = (
  menu: RelationshipMenu,
  group: string,
  item: string,
  value?: RelationshipMenuItemValue,
  note?: string
) => {
  const name = group.trim() || "Menu";
  const label = item.replace(/\s+/g, " ").trim();
  if (!label) return;
  const items = (menu[name] ??= []);
  const existing = items.find((entry) => entry.item.toLowerCase() === label.toLowerCase());
  if (existing) {
    existing.value ??= value;
    if (!existing.note && note) existing.note = note;
    return;
  }
  items.push({ item: label, ...(value ? { value } : {}), ...(note ? { note } : {}) });
};

export const countItems = (menu: RelationshipMenu) =>
  Object.values(menu).reduce((total, items) => total + (Array.isArray(items) ? items.length : 0), 0);

export const hasAnswers = (menu: RelationshipMenu) =>
  Object.values(menu).some((items) => items?.some((item) => item.value !== undefined));
