/**
 * Keyboard navigation & post-render focus restoration for the menu editor
 * (see `src/menu/keyboard.ts`, ED-7, ED-23).
 */

import { KeyboardEvent, RefObject, useEffect, useLayoutEffect, useRef } from "react";
import { KeyAction, PREFERENCE_CYCLE, SEQUENCE_TIMEOUT_MS, resolveKey } from "../../menu/keyboard";
import type { MenuChange } from "../../menu/menu-editing";
import type { RelationshipMenu, RelationshipMenuItemValue } from "../../model/menu";

/** Where focus goes after an edit: a row, its text field, or its ▲/▼ (ED-23). */
export type FocusMode = "row" | "input" | "move-up" | "move-down";

export type FocusTarget = {
  rowKey: string;
  mode: FocusMode;
  index?: number;
};

export const useMenuKeyboardNav = ({
  pageRef,
  menu,
  groupNames,
  disabled,
  pendingItemIdFor,
  makeGroupBlockedReason,
  retainIfFiltered,
  handleEdit,
  deleteGroup,
  handleUndo,
  handleRedo,
  openHelp,
}: {
  pageRef: RefObject<HTMLDivElement | null>;
  menu: RelationshipMenu;
  groupNames: string[];
  disabled: boolean;
  pendingItemIdFor: (group: string) => string;
  makeGroupBlockedReason: (text: string) => string | undefined;
  retainIfFiltered: (rowKey: string | undefined, nextValue: RelationshipMenuItemValue | undefined) => void;
  handleEdit: (change: MenuChange) => void;
  deleteGroup: (group: string) => void;
  handleUndo: () => void;
  handleRedo: () => void;
  openHelp: () => void;
}) => {
  const sequence = useRef<{ key: string; at: number } | null>(null);
  // Row to focus after the next render (rows can move or disappear on edits).
  // `index` is a fallback for when that row no longer exists (e.g. undo removed it).
  const focusAfterRender = useRef<FocusTarget | null>(null);
  const openHelpRef = useRef(openHelp);
  openHelpRef.current = openHelp;

  const rowElements = () =>
    Array.from(
      pageRef.current?.querySelectorAll<HTMLElement>("[data-row-key]") ?? []
    );

  const focusRow = (row: HTMLElement | undefined, mode: FocusMode) => {
    if (!row) return;
    if (mode === "move-up" || mode === "move-down") {
      // The same ▲/▼ on the moved row, so it can be pressed again; at an end, the other one.
      const [want, other] = mode === "move-up" ? ["up", "down"] : ["down", "up"];
      const button =
        row.querySelector<HTMLButtonElement>(`[data-move="${want}"]:not(:disabled)`) ??
        row.querySelector<HTMLButtonElement>(`[data-move="${other}"]`);
      if (button) {
        button.focus();
        button.scrollIntoView?.({ block: "nearest" });
        return;
      }
    }
    if (mode === "input") {
      // The row's first text field: an item's textarea, or a group title's input.
      const input = row.querySelector<HTMLInputElement | HTMLTextAreaElement>("input, textarea");
      if (input) {
        input.focus();
        const end = input.value.length;
        input.setSelectionRange?.(end, end);
        return;
      }
    }
    row.focus();
    row.scrollIntoView?.({ block: "nearest" });
  };

  useLayoutEffect(() => {
    const target = focusAfterRender.current;
    if (!target) return;
    focusAfterRender.current = null;
    const rows = rowElements();
    const match = rows.find((row) => row.dataset.rowKey === target.rowKey);
    const fallback =
      target.index === undefined
        ? undefined
        : rows[Math.min(target.index, rows.length - 1)];
    focusRow(match ?? fallback, target.mode);
  });

  // Pressing j/k (or ?) with nothing focused starts keyboard navigation.
  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.target !== document.body || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === "?") {
        e.preventDefault();
        openHelpRef.current();
      } else if (e.key === "j" || e.key === "k") {
        e.preventDefault();
        focusRow(rowElements()[0], "row");
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const perform = (action: KeyAction, row: HTMLElement) => {
    const rows = rowElements();
    const index = rows.indexOf(row);
    const kind = row.dataset.rowKind;
    const groupIndex = Number(row.dataset.groupIndex);
    const group = Number.isNaN(groupIndex) ? undefined : groupNames[groupIndex];
    const itemIndex = Number(row.dataset.itemIndex);
    const item = kind === "item" && group !== undefined ? menu[group][itemIndex] : undefined;
    const isHeader = (r: HTMLElement) =>
      r.dataset.rowKind === "group" || r.dataset.rowKind === "new-group";
    const byKey = (key: string) => rows.find((r) => r.dataset.rowKey === key);

    switch (action.type) {
      case "next":
        return focusRow(rows[index + 1], "row");
      case "prev":
        return focusRow(rows[index - 1], "row");
      case "first":
        return focusRow(rows[0], "row");
      case "last":
        return focusRow(rows[rows.length - 1], "row");
      case "next-group":
        return focusRow(rows.slice(index + 1).find(isHeader), "row");
      case "prev-group":
        return focusRow(rows.slice(0, index).reverse().find(isHeader), "row");
      case "edit":
        return focusRow(row, "input");
      case "stop-editing":
        return focusRow(row, "row");
      case "next-row-input":
        return focusRow(rows[index + 1], "input");
      case "prev-row-input":
        return focusRow(rows[index - 1], "input");
      case "set-preference":
        if (item && group !== undefined && item.item.trim()) {
          retainIfFiltered(row.dataset.rowKey, action.value);
          handleEdit({ kind: "item", group, itemIndex, value: { value: action.value } });
        }
        return;
      case "cycle-preference":
        if (item && group !== undefined && item.item.trim()) {
          const n = PREFERENCE_CYCLE.length;
          const at = PREFERENCE_CYCLE.indexOf(item.value);
          const value = PREFERENCE_CYCLE[(at + action.direction + n) % n];
          retainIfFiltered(row.dataset.rowKey, value);
          handleEdit({ kind: "item", group, itemIndex, value: { value } });
        }
        return;
      case "new-item":
        if (group === undefined) return focusRow(row, "input");
        return focusRow(byKey(pendingItemIdFor(group)), "input");
      case "new-group":
        return focusRow(byKey("new-group"), "input");
      case "move":
        if (item && group !== undefined) {
          focusAfterRender.current = { rowKey: row.dataset.rowKey!, mode: "row" };
          handleEdit({ kind: "move-item", group, itemIndex, offset: action.offset });
        } else if (kind === "group" && group !== undefined) {
          const to = groupIndex + action.offset;
          if (to >= 0 && to < groupNames.length) {
            focusAfterRender.current = { rowKey: `group-${to}`, mode: "row" };
            handleEdit({ kind: "move-group", group, offset: action.offset });
          }
        }
        return;
      case "delete":
        if (item && group !== undefined) {
          const neighbour = rows[index + 1] ?? rows[index - 1];
          if (neighbour) {
            focusAfterRender.current = { rowKey: neighbour.dataset.rowKey!, mode: "row" };
          }
          handleEdit({ kind: "item", group, itemIndex });
        } else if (kind === "group" && group !== undefined) {
          focusAfterRender.current = {
            rowKey: groupIndex < groupNames.length - 1 ? `group-${groupIndex}` : "new-group",
            mode: "row",
          };
          deleteGroup(group);
        }
        return;
      case "note": {
        if (!item) return;
        const toggle = row.querySelector<HTMLButtonElement>(".menu-item-note-toggle");
        const field = row.querySelector<HTMLInputElement>(".menu-item-note input");
        if (field) field.focus();
        else toggle?.click(); // opens the note field and focuses it
        return;
      }
      case "make-group":
        if (item && group !== undefined && !makeGroupBlockedReason(item.item)) {
          focusAfterRender.current = { rowKey: `group-${groupIndex + 1}`, mode: "row" };
          handleEdit({ kind: "item-to-group", group, itemIndex });
        }
        return;
      case "undo":
      case "redo":
        focusAfterRender.current = { rowKey: row.dataset.rowKey!, mode: "row", index };
        return action.type === "undo" ? handleUndo() : handleRedo();
      case "help":
        return openHelp();
    }
  };

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (disabled || e.nativeEvent.isComposing) return;
    const target = e.target as HTMLElement;
    const row = target.closest<HTMLElement>("[data-row-key]");
    if (!row) return;
    if (target.tagName === "SELECT" || target.tagName === "BUTTON") {
      // Let the picker and buttons handle their own keys; Esc returns to the row.
      if (e.key === "Escape") {
        e.preventDefault();
        focusRow(row, "row");
      }
      return;
    }
    const mode = target === row ? "row" : "input";
    const now = Date.now();
    const pending =
      sequence.current && now - sequence.current.at < SEQUENCE_TIMEOUT_MS
        ? sequence.current.key
        : null;
    const { action, pending: nextPending } = resolveKey(e, mode, pending);
    sequence.current = nextPending ? { key: nextPending, at: now } : null;
    if (nextPending) e.preventDefault();
    if (!action) return;
    e.preventDefault();
    perform(action, row);
  };

  return { focusAfterRender, onKeyDown };
};
