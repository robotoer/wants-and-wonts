/**
 * Defensive browser storage and clipboard helpers.
 *
 * Safari private browsing, restricted iframes, and full quotas can throw on any
 * localStorage/sessionStorage access; these helpers absorb storage errors cleanly.
 */

const safeGet = (storage: () => Storage, key: string): string | null => {
  try {
    return storage().getItem(key);
  } catch {
    return null;
  }
};

const safeSet = (storage: () => Storage, key: string, value: string): boolean => {
  try {
    storage().setItem(key, value);
    return true;
  } catch {
    return false;
  }
};

const safeRemove = (storage: () => Storage, key: string): boolean => {
  try {
    storage().removeItem(key);
    return true;
  } catch {
    return false;
  }
};

export const safeGetLocal = (key: string): string | null => safeGet(() => localStorage, key);
export const safeSetLocal = (key: string, value: string): boolean => safeSet(() => localStorage, key, value);
export const safeRemoveLocal = (key: string): boolean => safeRemove(() => localStorage, key);

export const safeGetSession = (key: string): string | null => safeGet(() => sessionStorage, key);
export const safeSetSession = (key: string, value: string): boolean => safeSet(() => sessionStorage, key, value);
export const safeRemoveSession = (key: string): boolean => safeRemove(() => sessionStorage, key);

/** Copies `text` to the clipboard if available; returns whether it succeeded. */
export const copyToClipboard = async (text: string): Promise<boolean> => {
  try {
    if (!navigator.clipboard?.writeText) return false;
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
};
