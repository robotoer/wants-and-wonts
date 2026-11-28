/** The fragment is a bearer credential. Hold it in memory until it is used. */
export const GIFT_PATH = "/gift";
const GIFT_PATH_PATTERN = /^\/gift\/*$/i;
const GIFT_TOKEN_PATTERN = /^#[A-Za-z0-9_-]{43}$/;

export const isGiftPath = (pathname: string): boolean => {
  try {
    return GIFT_PATH_PATTERN.test(decodeURI(pathname));
  } catch {
    return false;
  }
};

let captured: { version: number; token: string | null } = { version: 0, token: null };
const listeners = new Set<() => void>();

const publish = (next: typeof captured): void => {
  captured = next;
  for (const listener of listeners) listener();
};

/** Remove even a malformed fragment before the browser starts analytics or the app. */
export const captureGiftFragment = (
  location: Pick<Location, "pathname" | "search" | "hash"> = window.location,
  history: Pick<History, "state" | "replaceState"> = window.history
): void => {
  if (!location.hash || !isGiftPath(location.pathname)) return;
  const token = GIFT_TOKEN_PATTERN.test(location.hash) ? location.hash.slice(1) : null;
  history.replaceState(history.state, "", location.pathname + location.search);
  publish({ version: captured.version + 1, token });
};

export const pendingGift = () => captured;

export const subscribeToGift = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
};

export const forgetGift = (version: number): void => {
  if (captured.version === version) publish({ version, token: null });
};
