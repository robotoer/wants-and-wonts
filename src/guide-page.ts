/**
 * Analytics for the guide pages (src/guides.ts), which are plain HTML without the
 * app. Without this, a visit that lands on a guide from a search and then opens
 * the app looks "direct": the search that brought it is lost (PR-6).
 *
 * It uses the app's own setup (PR-2, PR-5): the same people-only settings, the
 * page path plus plain campaign tags only, and `first_interaction`. Clicks on links
 * send only what kind of link it was, never the address.
 */
import { startAnalytics } from "./analytics-bootstrap";
import { GuideLinkKind, track } from "./analytics";
import { isGuidePage } from "./guides";
import { currentCampaign } from "./visit";

/** What kind of link this is, on the page at `pageUrl`. */
export const guideLinkKind = (href: string, pageUrl: string): GuideLinkKind => {
  let page: URL;
  let url: URL;
  try {
    page = new URL(pageUrl);
    url = new URL(href, page);
  } catch {
    return "other";
  }
  // Other sites, and jumps within this page.
  if (url.origin !== page.origin || url.pathname === page.pathname) return "other";
  if (url.pathname === "/menu") return url.searchParams.has("template") ? "template" : "blank_menu";
  if (url.pathname === "/compare") return "compare";
  if (url.pathname === "/") return "home";
  if (isGuidePage(url.pathname)) return "guide";
  if (url.pathname.startsWith("/pdf/")) return "pdf";
  return "other";
};

/** Starts analytics on a guide page: one page view, then a note of each link followed. */
export const startGuidePage = (options: Parameters<typeof startAnalytics>[0] = {}): void => {
  startAnalytics(options);
  window.gtag?.("event", "page_view", {
    page_path: location.pathname,
    page_location: location.origin + location.pathname + currentCampaign(),
  });
  document.addEventListener("click", (event) => {
    const link = event.target instanceof Element ? event.target.closest("a[href]") : null;
    if (!link) return;
    track("guide_link_clicked", { link_kind: guideLinkKind(link.getAttribute("href") ?? "", location.href) });
  });
};
