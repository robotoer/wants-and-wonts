/**
 * How menus are filled in (spec ED-24): one question at a time, or the full list.
 * Phones start with one question at a time, wider screens with the list; once
 * someone picks, this browser remembers their choice (a convenience only: if
 * storage is blocked, the default applies).
 */

export type EntryMode = "quiz" | "list";

const KEY = "menu-entry-mode";

export const savedEntryMode = (): EntryMode | null => {
  try {
    const value = localStorage.getItem(KEY);
    return value === "quiz" || value === "list" ? value : null;
  } catch {
    return null;
  }
};

export const saveEntryMode = (mode: EntryMode) => {
  try {
    localStorage.setItem(KEY, mode);
  } catch {
    // Storage blocked: the choice lasts for this page only.
  }
};

export const defaultEntryMode = (narrow: boolean): EntryMode => (narrow ? "quiz" : "list");
