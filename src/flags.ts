/**
 * Prototype switches, off unless turned on in this browser. A switch is turned on
 * or off by opening any page with `?<name>=on` or `?<name>=off`; the choice is kept
 * in this browser only (a convenience: if storage is blocked, it lasts for the page).
 *
 * - `triage`: plan Talk it through one topic at a time before talking (TalkTriage).
 */

export type Flag = "triage";

const key = (flag: Flag) => `flag-${flag}`;
const memory: Partial<Record<Flag, boolean>> = {};

/** Reads `?triage=on|off` from the address and remembers it. Call once at start-up. */
export const readFlagsFromUrl = (search: string = typeof window === "undefined" ? "" : window.location.search) => {
  const params = new URLSearchParams(search);
  for (const flag of ["triage"] as Flag[]) {
    const value = params.get(flag);
    if (value !== "on" && value !== "off") continue;
    memory[flag] = value === "on";
    try {
      if (value === "on") localStorage.setItem(key(flag), "on");
      else localStorage.removeItem(key(flag));
    } catch {
      // Storage blocked: the switch lasts for this page only.
    }
  }
};

export const flagOn = (flag: Flag): boolean => {
  if (memory[flag] !== undefined) return memory[flag]!;
  try {
    return localStorage.getItem(key(flag)) === "on";
  } catch {
    return false;
  }
};

/** For tests. */
export const resetFlags = () => {
  for (const flag of Object.keys(memory) as Flag[]) delete memory[flag];
};
