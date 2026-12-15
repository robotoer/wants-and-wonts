import { createDict, defineProp } from "../lib/dict";
import { RelationshipMenu } from "../model/menu";
import {
  editKind,
  editorDoc,
  ensureItemIds,
  hasMenuContent,
  sameMenu,
  stripMenuIds,
  validateItemToGroup,
} from "./editor-model";

describe("menu/editor-model", () => {
  it("assigns and strips item IDs safely including __proto__ group names", () => {
    const raw: RelationshipMenu = createDict();
    defineProp(raw, "__proto__", [{ item: "Kissing", value: "must-have" }]);
    const withIds = ensureItemIds(raw);
    expect(Object.getPrototypeOf(withIds)).toBeNull();
    expect(withIds["__proto__"][0].id).toMatch(/^item_\d+$/);

    const stripped = stripMenuIds(withIds);
    expect(Object.getPrototypeOf(stripped)).toBeNull();
    expect(stripped["__proto__"][0]).toEqual({ item: "Kissing", value: "must-have" });
  });

  it("builds editorDoc and compares encoded menus ignoring item IDs", () => {
    const menu = ensureItemIds({ Affection: [{ item: "Hugs", value: "like-to-have" }] });
    const doc = editorDoc("My menu", menu, { name: "  Ana  " });
    expect(doc.title).toBe("My menu");
    expect(doc.person).toEqual({ name: "Ana" });
    expect(sameMenu(doc.encoded, menu)).toBe(true);
    expect(sameMenu("not-valid-base64", menu)).toBe(false);
  });

  it("validates item-to-group conversion and checks menu content", () => {
    const menu: RelationshipMenu = { Affection: [{ item: "Hugs" }] };
    expect(hasMenuContent({})).toBe(false);
    expect(hasMenuContent(menu)).toBe(true);
    expect(validateItemToGroup(menu, "   ")).toBe("Give the item some text first");
    expect(validateItemToGroup(menu, "Affection")).toBe("There's already a group with this name");
    expect(validateItemToGroup(menu, "Time together")).toBeUndefined();
  });

  it("classifies structural edits for analytics", () => {
    const prev: RelationshipMenu = { G: [{ item: "A" }] };
    expect(editKind(prev, { kind: "item", group: "G", itemIndex: 1, value: { item: "B" } })).toBe("item_added");
    expect(editKind(prev, { kind: "item", group: "G", itemIndex: 0, value: { item: "A2" } })).toBe("item_edited");
    expect(editKind(prev, { kind: "item", group: "G", itemIndex: 0, value: { value: "maybe" } })).toBeNull();
    expect(editKind(prev, { kind: "item", group: "G", itemIndex: 0 })).toBe("item_deleted");
    expect(editKind(prev, { kind: "group", newGroup: "H" })).toBe("group_added");
    expect(editKind(prev, { kind: "group", oldGroup: "G", newGroup: "H" })).toBe("group_renamed");
    expect(editKind(prev, { kind: "group", oldGroup: "G" })).toBe("group_deleted");
    expect(editKind(prev, { kind: "move-item", group: "G", itemIndex: 0, offset: 1 })).toBe("reordered");
  });
});
