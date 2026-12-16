import { act, renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { RelationshipMenu } from "../model/menu";
import { useMenuUndo } from "./use-menu-undo";

const m = (text: string): RelationshipMenu => ({ A: [{ item: text }] });

describe("useMenuUndo", () => {
  it("coalesces consecutive edits to the same text field into one undo step", () => {
    const { result } = renderHook(() => useMenuUndo(m("a")));

    act(() => {
      result.current.commitEdit(m("ab"), "item:A:0");
      result.current.commitEdit(m("abc"), "item:A:0");
    });
    expect(result.current.menu.A[0].item).toBe("abc");
    expect(result.current.canUndo).toBe(true);

    act(() => result.current.undo());
    expect(result.current.menu.A[0].item).toBe("a");
    expect(result.current.canUndo).toBe(false);
    expect(result.current.canRedo).toBe(true);

    act(() => result.current.redo());
    expect(result.current.menu.A[0].item).toBe("abc");
  });

  it("clears undo/redo history when setMenu replaces the menu", () => {
    const { result } = renderHook(() => useMenuUndo(m("a")));
    act(() => result.current.commitEdit(m("b"), null));
    expect(result.current.canUndo).toBe(true);

    act(() => result.current.setMenu(m("loaded")));
    expect(result.current.menu.A[0].item).toBe("loaded");
    expect(result.current.canUndo).toBe(false);
    expect(result.current.canRedo).toBe(false);
  });
});
