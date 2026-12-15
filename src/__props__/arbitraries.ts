/** Shared fast-check generators for property tests (spec §11). */
import fc from "fast-check";
import { MENU_ITEM_VALUES, RelationshipMenu, RelationshipMenuItemValue } from "../model/menu";
import { createDict, defineProp, hasOwn } from "../lib/dict";

export const answerArb: fc.Arbitrary<RelationshipMenuItemValue> = fc.constantFrom(...MENU_ITEM_VALUES);

/** Short texts that collide often (case, spacing) plus awkward JS names. */
export const textArb = fc.oneof(
  fc.constantFrom("Kissing", "kissing", " Kissing ", "KISSING", "Trust", "trust  ", "a  b", "a b", "__proto__", "constructor", "toString", ""),
  fc.string({ maxLength: 6 })
);

/** Notes: usually short, sometimes blank or over the 280-character cap. */
export const noteArb = fc.oneof(
  fc.constantFrom("only on weekends", "  ask first  ", "", "   "),
  fc.string({ maxLength: 8 }),
  fc.string({ minLength: 279, maxLength: 300 })
);

export const itemArb = fc.record(
  { item: textArb, value: answerArb, note: noteArb },
  { requiredKeys: ["item"] }
);

/** A menu as the app stores it: an ordered object of groups (built prototype-free). */
export const menuArb: fc.Arbitrary<RelationshipMenu> = fc
  .array(fc.tuple(textArb, fc.array(itemArb, { maxLength: 5 })), { maxLength: 5 })
  .map((pairs) => {
    const menu: RelationshipMenu = createDict();
    for (const [name, items] of pairs) {
      if (!hasOwn(menu, name)) {
        defineProp(menu, name, items);
      }
    }
    return menu;
  });
