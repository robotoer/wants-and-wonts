/** Sort order for saved menus in the Library view. */
export type LibrarySort = "edited" | "created" | "title";

/**
 * All valid preference values for a relationship menu item, in display/picker order.
 * "soft-no" is a lean-no: not a boundary, but not something they want (spec SV-18).
 */
export const MENU_ITEM_VALUES = [
  "must-have",
  "like-to-have",
  "maybe",
  "soft-no",
  "off-limits",
] as const;

/**
 * Represents the value of a relationship menu item.
 */
export type RelationshipMenuItemValue = (typeof MENU_ITEM_VALUES)[number];

const MENU_ITEM_VALUE_SET: ReadonlySet<string> = new Set(MENU_ITEM_VALUES);

/** Type guard for untrusted input (links, imports, storage). */
export const isMenuItemValue = (value: unknown): value is RelationshipMenuItemValue =>
  typeof value === "string" && MENU_ITEM_VALUE_SET.has(value);

/** Answers in order from "no" to "yes", used to score menus and measure answer gaps. */
export const ANSWER_RANK: Record<RelationshipMenuItemValue, number> = {
  "off-limits": 0,
  "soft-no": 1,
  maybe: 2,
  "like-to-have": 3,
  "must-have": 4,
};

/**
 * Represents a relationship menu item.
 */
export type RelationshipMenuItem = {
  id?: string;
  item: string;
  value?: RelationshipMenuItemValue;
  /**
   * Optional note on this item ("only on weekends"). Personal like the answer:
   * included in menu links, left out of template links.
   */
  note?: string;
};

/** Longest note kept when reading a link. */
export const ITEM_NOTE_LIMIT = 280;

/**
 * Represents a group of relationship menu items.
 */
export type RelationshipMenuGroup = RelationshipMenuItem[];

/**
 * Represents a relationship menu.
 * @typedef {Object.<string, RelationshipMenuGroup>} RelationshipMenu
 */
export type RelationshipMenu = {
  [key: string]: RelationshipMenuGroup;
};

/**
 * Represents a relationship menu document.
 */
/**
 * Optional information about the person a menu belongs to. It travels with shared
 * menu links (never with template links) so comparisons can show who's who.
 */
export type Person = {
  name?: string;
  pronouns?: string;
  note?: string;
};

export type RelationshipMenuDocument = {
  /**
   * Random id (spec SY-20): the key this menu is saved under, in this browser and in
   * sync. Never part of a link. Absent until the menu is first saved.
   */
  id?: string;
  /**
   * With sync on, the menu's local revision when it was read (spec SY-24). An
   * editor passes it back with its next save, so a change synced in meanwhile is
   * kept as well, never overwritten. Never part of a link or the stored menu.
   */
  revision?: number;
  title: string;
  encoded: string;
  /** When this menu was first saved in this browser (ms since epoch). */
  createdAt?: number;
  /** When this menu was last saved (ms since epoch). */
  updatedAt?: number;
  person?: Person;
};
