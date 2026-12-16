/**
 * Shared UI hooks for Sync settings panels: clearing secrets on pagehide (SY-3),
 * 1-second countdown clock, and focus management on panel reveal.
 */

import { useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";

export type Announce = (message: string) => void;

/**
 * While `active`, runs `clear` when the browser leaves the page, before it's
 * frozen in the back-forward cache, so the words aren't on screen if someone
 * comes back with the Back button (SY-3).
 */
export const useClearOnPageHide = (active: boolean, clear: () => void) => {
  const latest = useRef(clear);
  latest.current = clear;
  useEffect(() => {
    if (!active) return;
    const onPageHide = () => flushSync(() => latest.current());
    window.addEventListener("pagehide", onPageHide);
    return () => window.removeEventListener("pagehide", onPageHide);
  }, [active]);
};

/** The time, once a second while `active`. */
export const useNow = (active: boolean): number => {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [active]);
  return now;
};

/** Moves focus to an element when `when` becomes true, e.g. a panel's heading as it opens. */
export const useFocusWhen = <T extends HTMLElement>(when: boolean) => {
  const ref = useRef<T>(null);
  useEffect(() => {
    if (when) ref.current?.focus();
  }, [when]);
  return ref;
};
