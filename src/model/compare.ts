import { RelationshipMenuItemValue } from "./menu";

/** The five focus zones used to group and filter comparison items. */
export type Zone = "conflict" | "talk" | "open" | "quick" | "aligned";

/** Filters on the compare page: a zone, everything, or items with notes. */
export type FocusFilter = "all" | Zone | "notes";

/**
 * One menu's answer for a compared item:
 * - a preference value when one was selected,
 * - `undefined` when the item is on that menu but has no preference selected,
 * - `null` when the item is not on that menu at all.
 */
export type ComparedMenuItemValue = RelationshipMenuItemValue | null | undefined;

/**
 * Represents a compared menu item.
 */
export type ComparedMenuItem = {
  item: string;
  values: ComparedMenuItemValue[];
  /**
   * Present only when someone wrote a note on this item: one entry per compared
   * menu, holding that person's note (or undefined).
   */
  notes?: (string | undefined)[];
};

/**
 * Represents a group of compared menu items.
 */
export type ComparedMenuGroup = ComparedMenuItem[];

/**
 * Represents a comparison of menus.
 */
export type MenuComparison = {
  [key: string]: ComparedMenuGroup;
};

/**
 * Human readable labels for each comparison cell state.
 */
export const COMPARE_VALUE_LABELS: { [className: string]: string } = {
  "must-have": "Must Have",
  "like-to-have": "Like to Have",
  maybe: "Maybe",
  "soft-no": "Soft No",
  "off-limits": "Off Limits",
  unknown: "No preference",
  absent: "Not on this menu",
};

/**
 * A symbol for each answer, drawn inside its colored square so answers can be told
 * apart without relying on color (AX-3).
 */
export const COMPARE_VALUE_GLYPHS: { [className: string]: string } = {
  "must-have": "★",
  "like-to-have": "✓",
  maybe: "?",
  "soft-no": "~",
  "off-limits": "✕",
  unknown: "–",
  absent: "",
};

/**
 * CSS class used for a comparison cell: the preference itself, "unknown" when the item
 * has no preference selected, or "absent" when the item is not on that menu.
 */
export const compareValueClass = (value: ComparedMenuItemValue): string =>
  value === null ? "absent" : value || "unknown";
