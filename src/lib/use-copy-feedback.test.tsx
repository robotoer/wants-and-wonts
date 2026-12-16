import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { resetPlatform, setPlatform } from "../platform";
import { useCopyFeedback } from "./use-copy-feedback";

describe("useCopyFeedback", () => {
  afterEach(() => {
    resetPlatform();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("copies text, reports copied state, and resets after timeoutMs", async () => {
    vi.useFakeTimers();
    const copyText = vi.fn(async () => {});
    setPlatform({ copyText });

    const { result } = renderHook(() => useCopyFeedback<"link" | "summary">(1500));
    expect(result.current.copiedKey).toBeNull();

    await act(async () => {
      const ok = await result.current.copyText("https://example.test", "link");
      expect(ok).toBe(true);
    });
    expect(copyText).toHaveBeenCalledWith("https://example.test");
    expect(result.current.isCopied("link")).toBe(true);
    expect(result.current.isCopied("summary")).toBe(false);

    act(() => {
      vi.advanceTimersByTime(1500);
    });
    expect(result.current.copiedKey).toBeNull();
  });

  it("returns false and logs when clipboard copy fails", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    setPlatform({ copyText: vi.fn(async () => { throw new Error("denied"); }) });

    const { result } = renderHook(() => useCopyFeedback());
    await act(async () => {
      const ok = await result.current.copyText("hello");
      expect(ok).toBe(false);
    });
    expect(result.current.isCopied()).toBe(false);
    expect(error).toHaveBeenCalled();
  });

  it("clears pending timer on unmount", async () => {
    vi.useFakeTimers();
    setPlatform({ copyText: vi.fn(async () => {}) });

    const { result, unmount } = renderHook(() => useCopyFeedback(1500));
    await act(async () => {
      await result.current.copyText("hello");
    });
    unmount();
    expect(() => vi.advanceTimersByTime(2000)).not.toThrow();
  });

  it("does not start a feedback timer when a deferred copy resolves after unmount", async () => {
    vi.useFakeTimers();
    let resolveCopy!: () => void;
    setPlatform({
      copyText: vi.fn(
        () =>
          new Promise<void>((resolve) => {
            resolveCopy = resolve;
          })
      ),
    });

    const { result, unmount } = renderHook(() => useCopyFeedback(1500));
    const pending = result.current.copyText("hello");
    unmount();

    await act(async () => {
      resolveCopy();
      expect(await pending).toBe(true);
    });
    expect(vi.getTimerCount()).toBe(0);
  });
});
