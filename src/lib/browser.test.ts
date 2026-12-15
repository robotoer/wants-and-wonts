import {
  copyToClipboard,
  safeGetLocal,
  safeGetSession,
  safeRemoveLocal,
  safeRemoveSession,
  safeSetLocal,
  safeSetSession,
} from "./browser";

describe("lib/browser", () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
  });

  it("reads, writes, and removes localStorage and sessionStorage safely", () => {
    expect(safeSetLocal("k", "v")).toBe(true);
    expect(safeGetLocal("k")).toBe("v");
    expect(safeRemoveLocal("k")).toBe(true);
    expect(safeGetLocal("k")).toBeNull();

    expect(safeSetSession("s", "1")).toBe(true);
    expect(safeGetSession("s")).toBe("1");
    expect(safeRemoveSession("s")).toBe(true);
    expect(safeGetSession("s")).toBeNull();
  });

  it("returns false / null when storage throws", () => {
    const spy = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("QuotaExceededError");
    });
    expect(safeSetLocal("k", "v")).toBe(false);
    spy.mockRestore();
  });

  it("copies text to clipboard when available and returns false on failure", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    expect(await copyToClipboard("hello")).toBe(true);
    expect(writeText).toHaveBeenCalledWith("hello");

    writeText.mockRejectedValueOnce(new Error("denied"));
    expect(await copyToClipboard("hello")).toBe(false);
  });
});
