/**
 * Synchronous menu state + bounded undo/redo history with text-field coalescing.
 *
 * `menuRef` is updated synchronously on every edit so rapid back-to-back changes
 * always build on each other, and consecutive keystrokes in the same text field
 * collapse into a single undo step.
 */

import { useRef, useState } from "react";
import type { RelationshipMenu } from "../model/menu";

const MAX_UNDO_STEPS = 100;

export const useMenuUndo = (initial: RelationshipMenu = {}) => {
  const [menu, setMenuState] = useState<RelationshipMenu>(initial);
  const menuRef = useRef<RelationshipMenu>(initial);
  const undoStack = useRef<RelationshipMenu[]>([]);
  const redoStack = useRef<RelationshipMenu[]>([]);
  // The text field last edited, so a run of keystrokes in one field is one undo step.
  const lastTextEdit = useRef<string | null>(null);

  /** Replaces the menu (e.g. when loading or adopting a synced update) without recording an undo step. */
  const setMenu = (next: RelationshipMenu) => {
    menuRef.current = next;
    undoStack.current = [];
    redoStack.current = [];
    lastTextEdit.current = null;
    setMenuState(next);
  };

  /** Records `next` as an undoable edit, coalescing consecutive edits to the same `textEdit` key. */
  const commitEdit = (next: RelationshipMenu, textEdit: string | null) => {
    const prev = menuRef.current;
    if (!textEdit || textEdit !== lastTextEdit.current) {
      undoStack.current = [...undoStack.current.slice(-(MAX_UNDO_STEPS - 1)), prev];
    }
    lastTextEdit.current = textEdit;
    redoStack.current = [];
    menuRef.current = next;
    setMenuState(next);
  };

  const undo = () => {
    const prev = undoStack.current.pop();
    if (!prev) return;
    redoStack.current.push(menuRef.current);
    lastTextEdit.current = null;
    menuRef.current = prev;
    setMenuState(prev);
  };

  const redo = () => {
    const next = redoStack.current.pop();
    if (!next) return;
    undoStack.current.push(menuRef.current);
    lastTextEdit.current = null;
    menuRef.current = next;
    setMenuState(next);
  };

  return {
    menu,
    menuRef,
    setMenu,
    commitEdit,
    undo,
    redo,
    canUndo: undoStack.current.length > 0,
    canRedo: redoStack.current.length > 0,
  };
};
