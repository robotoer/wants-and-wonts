import { useEffect, useState } from "react";

/** Phone-sized screens: the width the app's phone layouts switch at. */
export const NARROW_QUERY = "(max-width: 640px)";

/** Whether the screen is phone-sized right now (false where matchMedia is missing, as in tests). */
export const isNarrow = (): boolean =>
  typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia(NARROW_QUERY).matches;

/** `isNarrow`, kept up to date as the window is resized or the phone is turned. */
export const useNarrow = (): boolean => {
  const [narrow, setNarrow] = useState(isNarrow);
  useEffect(() => {
    if (typeof window.matchMedia !== "function") return;
    const query = window.matchMedia(NARROW_QUERY);
    const update = () => setNarrow(query.matches);
    update();
    query.addEventListener?.("change", update);
    return () => query.removeEventListener?.("change", update);
  }, []);
  return narrow;
};
