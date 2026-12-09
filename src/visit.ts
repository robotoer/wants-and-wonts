/**
 * How this visit began, for analytics (never stored, never sent anywhere else).
 *
 * - `via`: what brought the visit: a kind of link someone shared, a campaign tag,
 *   a search engine, an AI assistant, another site, or nothing. It's worked out
 *   once from the first page's address and referrer, kept in memory for this
 *   page load only, and added to a few key events (`VIA_EVENTS`) so it's possible
 *   to see whether people who arrive from a shared link go on to share or compare.
 * - `campaign`: the `utm_*` tags on the first page, kept only when each is a short
 *   plain value (`CAMPAIGN_VALUE`), so a tag can't carry menu text. Everything else
 *   in the address (menus are in it) is still never sent.
 */

import { isGuidePage } from "./guides";

export type Via =
  | "template_link"
  | "menu_link"
  | "compare_link"
  | "conversation_link"
  | "live_invite"
  | "gift"
  | "pairing"
  | "campaign"
  | "search"
  | "ai_assistant"
  | "referral"
  | "resource_page"
  | "direct";

/** Events that get `via` (the steps of the share loop and becoming a supporter). */
export const VIA_EVENTS: readonly string[] = [
  "menu_progress",
  "link_copied",
  "native_share_used",
  "comparison_shown",
  "discussion_started",
  "conversation_saved",
  "checkout_completed",
];

export const CAMPAIGN_KEYS = ["utm_source", "utm_medium", "utm_campaign", "utm_content"] as const;
/**
 * Lower-case letters, digits, ".", "_" and "-", at most 40: room for a name, not a
 * sentence. The "." is for site names: ChatGPT tags its links `utm_source=chatgpt.com`.
 */
export const CAMPAIGN_VALUE = /^[a-z0-9._-]{1,40}$/;

const AI_HOSTS = /(^|\.)(chatgpt\.com|chat\.openai\.com|perplexity\.ai|claude\.ai|gemini\.google\.com|copilot\.microsoft\.com|you\.com)$/;
const SEARCH_HOSTS =
  /(^|\.)(google\.[a-z.]+|bing\.com|duckduckgo\.com|search\.yahoo\.com|ecosia\.org|search\.brave\.com|startpage\.com|kagi\.com|yandex\.[a-z.]+|baidu\.com|qwant\.com)$/;

type Place = { pathname: string; search: string; hash: string; origin: string };

/** The `utm_*` tags worth keeping, as a query string ("" if none). */
export const campaignQuery = (search: string): string => {
  let params: URLSearchParams;
  try {
    params = new URLSearchParams(search);
  } catch {
    return "";
  }
  const kept = new URLSearchParams();
  for (const key of CAMPAIGN_KEYS) {
    const value = params.get(key);
    if (value !== null && CAMPAIGN_VALUE.test(value)) kept.set(key, value);
  }
  const query = kept.toString();
  return query ? `?${query}` : "";
};

const hostOf = (referrer: string): string | null => {
  try {
    return new URL(referrer).hostname.toLowerCase();
  } catch {
    return null;
  }
};

/** What brought this visit, from the first page's address and the referrer. */
export const viaOf = (place: Place, referrer: string): Via => {
  const query = new URLSearchParams(place.search);
  if (place.pathname === "/menu" && query.has("encoded")) return "menu_link";
  if (place.pathname === "/compare" && query.has("encoded")) return "compare_link";
  if (place.pathname === "/talk" && place.hash.startsWith("#live=")) return "live_invite";
  if ((place.pathname === "/talk" || place.pathname === "/discuss") && place.hash.startsWith("#c=")) return "conversation_link";
  if (place.pathname.startsWith("/gift")) return "gift";
  if (place.pathname === "/pair") return "pairing";
  // An assistant's own tag (ChatGPT adds utm_source=chatgpt.com), which often comes
  // without a referrer: an AI visit, not one of our campaigns.
  const source = query.get("utm_source");
  if (source && CAMPAIGN_VALUE.test(source) && AI_HOSTS.test(source)) return "ai_assistant";
  if (campaignQuery(place.search)) return "campaign";
  const host = hostOf(referrer);
  if (host && referrer.startsWith(place.origin)) {
    let path = "";
    try {
      path = new URL(referrer).pathname;
    } catch {
      // Unreadable: treated as direct below.
    }
    // A guide page (src/guides.ts) the visit began on, before it went into the app.
    return isGuidePage(path) ? "resource_page" : "direct";
  }
  if (!host) return "direct";
  if (AI_HOSTS.test(host)) return "ai_assistant";
  if (SEARCH_HOSTS.test(host)) return "search";
  return "referral";
};

let via: Via = "direct";
let campaign = "";

/** Called once, when the app starts, before anything rewrites the address. */
export const startVisit = (place: Place = window.location, referrer: string = document.referrer) => {
  via = viaOf(place, referrer);
  campaign = campaignQuery(place.search);
  linkChecked = false;
};

export const currentVia = (): Via => via;

/** The first page's kept campaign tags ("?utm_source=…", or ""). */
export const currentCampaign = (): string => campaign;

/**
 * The first menu link opened in this visit: if it holds no answers, it's a template
 * someone sent to be filled in, not a filled-in menu. Only changes a visit that
 * began on that link, and only the first time.
 */
let linkChecked = false;
export const noteOpenedLink = (hasAnswers: boolean) => {
  if (linkChecked) return;
  linkChecked = true;
  if (via === "menu_link" && !hasAnswers) via = "template_link";
};
