/**
 * Accessible modal dialog behavior: focus initial control on mount, trap Tab /
 * Shift+Tab inside the dialog, close on Escape (and optional extra keys), and
 * restore focus to the previously focused element on unmount.
 */

import { RefObject, useEffect, useRef } from "react";

const FOCUSABLE_SELECTOR =
  "a[href], button:not([disabled]), input, textarea, select, summary, [tabindex]:not([tabindex='-1'])";

export type ModalDialogOptions = {
  onClose: () => void;
  /** Element to focus on mount. Defaults to the first input or button inside the dialog. */
  initialFocus?: () => HTMLElement | null;
  /** Additional keys (besides Escape) that close the dialog, e.g. ["?"]. */
  extraCloseKeys?: readonly string[];
};

export const useModalDialog = (
  dialogRef: RefObject<HTMLElement | null>,
  { onClose, initialFocus, extraCloseKeys }: ModalDialogOptions
) => {
  const initialFocusRef = useRef(initialFocus);
  initialFocusRef.current = initialFocus;
  const extraKeysRef = useRef(extraCloseKeys);
  extraKeysRef.current = extraCloseKeys;

  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    const initial =
      initialFocusRef.current?.() ??
      dialogRef.current?.querySelector<HTMLElement>("input, button");
    initial?.focus();

    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" || extraKeysRef.current?.includes(e.key)) {
        e.preventDefault();
        e.stopPropagation();
        onClose();
        return;
      }
      if (e.key !== "Tab" || !dialogRef.current) return;
      const focusable = Array.from(
        dialogRef.current.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)
      ).filter((el) => el.offsetParent !== null || el === document.activeElement);
      if (focusable.length === 0) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (focusable.length === 1) {
        e.preventDefault();
        first.focus();
      } else if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    };

    document.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("keydown", onKey, true);
      previous?.focus?.();
    };
  }, [dialogRef, onClose]);
};
