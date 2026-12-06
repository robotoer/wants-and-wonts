import { checkNetwork, NetworkType, startAnalytics } from "./analytics-bootstrap";
import { track } from "./analytics";

type AnalyticsWindow = Window & { dataLayer?: IArguments[]; gtag?: unknown };

/** Every gtag call queued so far, as plain arrays. */
const calls = () => ((window as AnalyticsWindow).dataLayer ?? []).map((args) => Array.from(args));
const names = () => calls().map((c) => (c[0] === "event" ? `event:${String(c[1])}` : String(c[0])));

/** A network check the test resolves when it likes. */
const deferredCheck = () => {
  let resolve: (network: NetworkType) => void = () => {};
  const promise = new Promise<NetworkType>((r) => (resolve = r));
  return { check: () => promise, resolve };
};

beforeEach(() => {
  delete (window as AnalyticsWindow).dataLayer;
  delete (window as AnalyticsWindow).gtag;
  localStorage.clear();
});

afterEach(() => vi.restoreAllMocks());

describe("PR-5: analytics know what kind of visit this is", () => {
  it("off production, queues events straight away with no network settings (as before)", () => {
    const loadScript = vi.fn();
    startAnalytics({ production: false, loadScript });
    track("blank_menu_started");
    expect(names()).toEqual(["js", "config", "event:blank_menu_started"]);
    expect(calls()[1]?.[2]).not.toHaveProperty("traffic_type");
    expect(loadScript).not.toHaveBeenCalled();
  });

  it("on production, holds the app's events until the network is known, then sends them after the settings", async () => {
    const { check, resolve } = deferredCheck();
    const loadScript = vi.fn();
    startAnalytics({ production: true, checkNetwork: check, loadScript });
    track("blank_menu_started");
    expect(names()).toEqual([]);
    expect(loadScript).not.toHaveBeenCalled();

    resolve("datacenter");
    await vi.waitFor(() => expect(loadScript).toHaveBeenCalledOnce());
    expect(names()).toEqual(["js", "set", "config", "event:blank_menu_started"]);
    expect(calls()[1]).toEqual(["set", "user_properties", { network_type: "datacenter" }]);
    expect(calls()[2]?.[2]).toMatchObject({ traffic_type: "datacenter", send_page_view: false });

    // Later events go straight through.
    track("note_added");
    expect(names().at(-1)).toBe("event:note_added");
  });

  it("people's visits get no traffic type; the owner's browsers are internal", async () => {
    startAnalytics({ production: true, checkNetwork: async () => "consumer", loadScript: () => {} });
    await vi.waitFor(() => expect(names()).toContain("config"));
    expect(calls()[1]).toEqual(["set", "user_properties", { network_type: "consumer" }]);
    expect(calls()[2]?.[2]).not.toHaveProperty("traffic_type");

    delete (window as AnalyticsWindow).dataLayer;
    localStorage.setItem("analytics_internal", "1");
    startAnalytics({ production: true, checkNetwork: async () => "consumer", loadScript: () => {} });
    await vi.waitFor(() => expect(names()).toContain("config"));
    expect(calls()[2]?.[2]).toMatchObject({ traffic_type: "internal" });
  });
});

describe("PR-5: the network check", () => {
  const respond = (body: unknown, ok = true) =>
    vi.spyOn(globalThis, "fetch").mockResolvedValue({ ok, json: async () => body } as Response);

  it("asks /v1/visitor and passes on only a known class", async () => {
    const fetch = respond({ network: "datacenter" });
    expect(await checkNetwork()).toBe("datacenter");
    expect(fetch).toHaveBeenCalledWith("/v1/visitor", expect.objectContaining({ credentials: "omit", cache: "no-store" }));
    respond({ network: "consumer" });
    expect(await checkNetwork()).toBe("consumer");
    respond({ network: "something else" });
    expect(await checkNetwork()).toBe("unknown");
    respond({}, false);
    expect(await checkNetwork()).toBe("unknown");
    vi.spyOn(globalThis, "fetch").mockRejectedValue(new TypeError("offline"));
    expect(await checkNetwork()).toBe("unknown");
  });

  it("gives up after the timeout, so analytics never wait long", async () => {
    vi.useFakeTimers();
    try {
      vi.spyOn(globalThis, "fetch").mockImplementation(
        (_url, init) =>
          new Promise((_resolve, reject) =>
            (init?.signal as AbortSignal).addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")))
          )
      );
      const result = checkNetwork(1500);
      await vi.advanceTimersByTimeAsync(1500);
      expect(await result).toBe("unknown");
    } finally {
      vi.useRealTimers();
    }
  });
});
