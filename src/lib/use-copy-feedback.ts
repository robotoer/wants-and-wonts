/**
 * Transient "Copied!" clipboard feedback with automatic timer cleanup on
 * re-copy or unmount.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import { platform } from "../platform";

export const useCopyFeedback = <K extends string = "copied">(timeoutMs = 1500) => {
  const [copiedKey, setCopiedKey] = useState<K | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearTimer = useCallback(() => {
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  useEffect(() => clearTimer, [clearTimer]);

  const markCopied = useCallback(
    (key: K = "copied" as K) => {
      clearTimer();
      setCopiedKey(key);
      timerRef.current = setTimeout(() => {
        timerRef.current = null;
        setCopiedKey(null);
      }, timeoutMs);
    },
    [clearTimer, timeoutMs]
  );

  const copyText = useCallback(
    async (text: string, key: K = "copied" as K): Promise<boolean> => {
      try {
        await platform().copyText(text);
        markCopied(key);
        return true;
      } catch (e) {
        console.error("Copy failed:", e);
        return false;
      }
    },
    [markCopied]
  );

  const isCopied = useCallback(
    (key: K = "copied" as K) => copiedKey === key,
    [copiedKey]
  );

  return { copiedKey, isCopied, markCopied, copyText };
};
