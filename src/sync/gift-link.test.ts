import { afterEach, describe, expect, it, vi } from "vitest";
import { captureGiftFragment, forgetGift, pendingGift, subscribeToGift } from "./gift-link";

const token = "A".repeat(43);
const location = (pathname: string, hash = `#${token}`) => ({ pathname, search: "", hash });
const newHistory = () => ({ state: { idx: 1 }, replaceState: vi.fn() });

afterEach(() => forgetGift(pendingGift().version));

describe("private gift fragments", () => {
  it("scrubs the URL and preserves history state before publishing the token", () => {
    const history = newHistory();
    const unsubscribe = subscribeToGift(() => {
      expect(history.replaceState).toHaveBeenCalledWith(history.state, "", "/gift");
      expect(pendingGift().token).toBe(token);
    });
    try {
      captureGiftFragment(location("/gift"), history);
    } finally {
      unsubscribe();
    }
  });

  it("scrubs malformed gift fragments while ignoring unrelated paths", () => {
    const history = newHistory();
    captureGiftFragment(location("/pair"), history);
    expect(history.replaceState).not.toHaveBeenCalled();
    captureGiftFragment(location("/g%69ft/", "#invalid"), history);
    expect(history.replaceState).toHaveBeenCalledWith(history.state, "", "/g%69ft/");
    expect(pendingGift().token).toBeNull();
  });

  it("does not forget a newer gift when an older attempt finishes", () => {
    const history = newHistory();
    captureGiftFragment(location("/gift"), history);
    const first = pendingGift();
    captureGiftFragment(location("/gift"), history);
    expect(pendingGift().version).toBe(first.version + 1);
    forgetGift(first.version);
    expect(pendingGift().token).toBe(token);
    forgetGift(pendingGift().version);
    expect(pendingGift().token).toBeNull();
  });
});
