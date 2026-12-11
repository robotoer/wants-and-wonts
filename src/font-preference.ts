const STORAGE_KEY = "ui:font";

/** Whether the user has opted into the standard readable system font. */
export const isReadableFont = (): boolean => {
  try {
    return window.localStorage.getItem(STORAGE_KEY) === "readable";
  } catch {
    return false;
  }
};

/** Applies the chosen font mode to the document root and persists it when storage is available. */
export const setReadableFont = (readable: boolean): void => {
  if (typeof document !== "undefined") {
    if (readable) {
      document.documentElement.dataset.font = "readable";
    } else {
      delete document.documentElement.dataset.font;
    }
  }
  try {
    if (readable) {
      window.localStorage.setItem(STORAGE_KEY, "readable");
    } else {
      window.localStorage.removeItem(STORAGE_KEY);
    }
  } catch {
    // Blocked storage (e.g. private browsing / SecurityError): keep the in-memory preference.
  }
};

/** Restores any saved font preference on app boot without throwing when storage is blocked. */
export const applySavedFontPreference = (): void => {
  if (isReadableFont() && typeof document !== "undefined") {
    document.documentElement.dataset.font = "readable";
  }
};
