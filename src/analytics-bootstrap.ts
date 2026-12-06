import { isGiftPath } from "./sync/gift-link";
import { currentCampaign, startVisit } from "./visit";
import { track } from "./analytics";

const PROPERTY = "G-JGP1J62LL4";

/** How long analytics wait for the network check before going ahead without it (PR-5). */
export const NETWORK_CHECK_MS = 1500;

/** What kind of network this visit comes from (PR-5): set as the `network_type` user property. */
export type NetworkType = "datacenter" | "consumer" | "unknown";

/** Asks the app's Worker what kind of network this visit comes from (PR-5). Never throws. */
export const checkNetwork = async (timeoutMs = NETWORK_CHECK_MS): Promise<NetworkType> => {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch("/v1/visitor", { signal: controller.signal, credentials: "omit", cache: "no-store" });
    if (!response.ok) return "unknown";
    const { network } = (await response.json()) as { network?: unknown };
    return network === "datacenter" || network === "consumer" ? network : "unknown";
  } catch {
    return "unknown";
  } finally {
    clearTimeout(timer);
  }
};

/** The owner's own browsers: `localStorage.analytics_internal = "1"` (docs/analytics.md). */
const isInternal = (): boolean => {
  try {
    return localStorage.getItem("analytics_internal") === "1";
  } catch {
    return false;
  }
};

/** Sends `first_interaction` on the first real tap, click or key press of this page load. */
const watchFirstInteraction = (): void => {
  const types = ["pointerdown", "keydown", "touchstart"] as const;
  const options = { capture: true, passive: true } as const;
  const onInput = (event: Event) => {
    // Scripted events (isTrusted false) don't count: only a real input device.
    if (!event.isTrusted) return;
    for (const type of types) window.removeEventListener(type, onInput, options);
    track("first_interaction");
  };
  for (const type of types) window.addEventListener(type, onInput, options);
};

export type AnalyticsOptions = {
  /** Whether this page reports to Google Analytics. Default: wantsandwonts.com, not automated, not the gift page. */
  production?: boolean;
  /** For tests: the network check. */
  checkNetwork?: () => Promise<NetworkType>;
  /** For tests: loads gtag.js. */
  loadScript?: () => void;
};

/** Installs the site's Google tag after private link fragments have been removed. */
export const startAnalytics = (options: AnalyticsOptions = {}): void => {
  const analyticsWindow = window as Window & { dataLayer?: IArguments[] };
  const dataLayer = (analyticsWindow.dataLayer ??= []);
  const send: (...args: unknown[]) => void = function () {
    // gtag.js reads `arguments` objects, not arrays.
    dataLayer.push(arguments);
  };

  // Until the visit is classified, the app's events wait here, so that every one
  // of them is sent after the settings that say which kind of visit it is.
  const waiting: IArguments[] = [];
  let ready = false;
  window.gtag = function () {
    if (ready) dataLayer.push(arguments);
    else waiting.push(arguments);
  };

  // How this visit began (src/visit.ts), worked out before anything rewrites the address.
  startVisit();

  // Menu URLs contain answers. Send only the path (plus any plain campaign tags),
  // with no automatic page views.
  const config: Gtag.ConfigParams & { page_referrer?: string; debug_mode?: boolean; traffic_type?: string } = {
    send_page_view: false,
    page_location: location.origin + location.pathname + currentCampaign(),
    page_referrer: document.referrer ? document.referrer.split(/[?#]/)[0] : undefined,
  };
  try {
    if (localStorage.getItem("analytics_debug") === "1") config.debug_mode = true;
  } catch {
    // Storage can be blocked. This just leaves DebugView disabled.
  }

  // Keep third-party scripts off the gift document, including while someone
  // reopens the link there. Local and automated runs also only queue events.
  const production =
    options.production ??
    (location.hostname === "wantsandwonts.com" && !navigator.webdriver && !isGiftPath(location.pathname));

  const begin = (network: NetworkType | null) => {
    send("js", new Date());
    if (network) send("set", "user_properties", { network_type: network });
    // GA's data filters leave out "internal" (the owner) and "datacenter" visits (PR-5).
    const trafficType = isInternal() ? "internal" : network === "datacenter" ? "datacenter" : undefined;
    send("config", PROPERTY, trafficType ? { ...config, traffic_type: trafficType } : config);
    ready = true;
    for (const args of waiting.splice(0)) dataLayer.push(args);
    if (production) (options.loadScript ?? loadGtag)();
  };

  if (production) void (options.checkNetwork ?? checkNetwork)().then(begin);
  else begin(null);

  watchFirstInteraction();
};

const loadGtag = (): void => {
  const script = document.createElement("script");
  script.async = true;
  script.src = `https://www.googletagmanager.com/gtag/js?id=${PROPERTY}`;
  document.head.appendChild(script);
};
