/**
 * Pure menu-editor model helpers: stable item IDs for React keys, stripping IDs
 * for backward-compatible encoding, document snapshots, and item-to-group validation.
 */

import { createDict, defineProp, hasOwn } from "../lib/dict";
import { decodeData, encodeData } from "../links/data-encoder";
import { Person, RelationshipMenu, RelationshipMenuDocument } from "../model/menu";
import { MenuChange } from "./menu-editing";
import { sanitizePerson } from "./person";

let _nextItemId = 0;

/** Generates a session-unique item id for React reconciliation during editing. */
export const generateItemId = (): string => `item_${++_nextItemId}`;

/** Assigns stable IDs to any menu items that don't already have one (prototype-free). */
export const ensureItemIds = (menu: RelationshipMenu): RelationshipMenu => {
  const result: RelationshipMenu = createDict();
  for (const group of Object.keys(menu)) {
    defineProp(
      result,
      group,
      menu[group].map((item) => ({
        ...item,
        id: item.id || generateItemId(),
      }))
    );
  }
  return result;
};

/** Strips `id` fields from every item so encoded data stays backward-compatible. */
export const stripMenuIds = (menu: RelationshipMenu): RelationshipMenu => {
  const result: RelationshipMenu = createDict();
  for (const group of Object.keys(menu)) {
    defineProp(
      result,
      group,
      menu[group].map(({ id: _, ...rest }) => rest)
    );
  }
  return result;
};

/** Builds the stored document snapshot for the editor's current title, menu and person. */
export const editorDoc = (title: string, menu: RelationshipMenu, person: Person): RelationshipMenuDocument => {
  const cleanPerson = sanitizePerson(person);
  return {
    title,
    encoded: encodeData(stripMenuIds(menu)),
    ...(cleanPerson ? { person: cleanPerson } : {}),
  };
};

/** Whether a stored encoded menu has the same groups, items and answers as `menu`. */
export const sameMenu = (encoded: string, menu: RelationshipMenu): boolean => {
  try {
    return JSON.stringify(stripMenuIds(decodeData(encoded))) === JSON.stringify(stripMenuIds(menu));
  } catch {
    return false;
  }
};

/** Whether a menu has at least one group. */
export const hasMenuContent = (menu: RelationshipMenu): boolean => Object.keys(menu).length > 0;

/** Why an item can't become a group right now, or undefined if it can (ED-14). */
export const validateItemToGroup = (menu: RelationshipMenu, text: string): string | undefined => {
  const name = text.trim();
  if (!name) return "Give the item some text first";
  if (hasOwn(menu, name)) return "There's already a group with this name";
  return undefined;
};

export type StructuralEditKind =
  | "item_added"
  | "item_edited"
  | "item_deleted"
  | "group_added"
  | "group_renamed"
  | "group_deleted"
  | "reordered";

/** Which kind of structural edit `change` made to `prev`, for analytics (if any). */
export const editKind = (prev: RelationshipMenu, change: MenuChange): StructuralEditKind | null => {
  switch (change.kind) {
    case "item": {
      if (!change.value) return "item_deleted";
      const items = hasOwn(prev, change.group) ? prev[change.group] : [];
      if (change.itemIndex >= items.length) return "item_added";
      return "item" in change.value ? "item_edited" : null;
    }
    case "group":
      if (change.oldGroup === undefined) return change.newGroup !== undefined ? "group_added" : null;
      return change.newGroup === undefined ? "group_deleted" : "group_renamed";
    case "move-item":
    case "move-group":
      return "reordered";
    default:
      return null;
  }
};
