import { isGiftPath } from "./sync/gift-link";

/** Installs the site's Google tag after private link fragments have been removed. */
export const startAnalytics = (): void => {
  const analyticsWindow = window as Window & { dataLayer?: IArguments[] };
  const dataLayer = (analyticsWindow.dataLayer ??= []);
  window.gtag = function () {
    dataLayer.push(arguments);
  };
  window.gtag("js", new Date());

  // Menu URLs contain answers. Send only the path, with no automatic page views.
  const config: Gtag.ConfigParams & { page_referrer?: string; debug_mode?: boolean } = {
    send_page_view: false,
    page_location: location.origin + location.pathname,
    page_referrer: document.referrer ? document.referrer.split(/[?#]/)[0] : undefined,
  };
  try {
    if (localStorage.getItem("analytics_debug") === "1") config.debug_mode = true;
  } catch {
    // Storage can be blocked. This just leaves DebugView disabled.
  }
  const property = "G-JGP1J62LL4";
  window.gtag("config", property, config);

  // Keep third-party scripts off the gift document, including while someone
  // reopens the link there. Local and automated runs also only queue events.
  if (location.hostname === "wantsandwonts.com" && !navigator.webdriver && !isGiftPath(location.pathname)) {
    const script = document.createElement("script");
    script.async = true;
    script.src = `https://www.googletagmanager.com/gtag/js?id=${property}`;
    document.head.appendChild(script);
  }
};
