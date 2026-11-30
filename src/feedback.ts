/**
 * "Report a problem / suggest something": sends what the person typed to the
 * Worker (server/src/feedback.ts), with a few fixed facts that help fix a
 * problem. Never a menu, a link, a name or an account: the page is sent as its
 * path only (menus live in the query and fragment), and only if it's plain.
 */

import { lastErrorType } from "./analytics";

export type FeedbackKind = "problem" | "idea" | "other";
export const FEEDBACK_MAX_CHARS = 2000;

export type Browser = "chrome" | "safari" | "firefox" | "edge" | "samsung" | "other";

/** The browser's family from its user agent (only the family is sent). */
export const browserFamily = (userAgent: string): Browser => {
  if (/SamsungBrowser\//.test(userAgent)) return "samsung";
  if (/Edg(A|iOS)?\//.test(userAgent)) return "edge";
  if (/(Firefox|FxiOS)\//.test(userAgent)) return "firefox";
  if (/(Chrome|CriOS|Chromium)\//.test(userAgent)) return "chrome";
  if (/Safari\//.test(userAgent)) return "safari";
  return "other";
};

const PLAIN_PAGE = /^\/[a-z0-9/_-]{0,80}$/;

/** A page path as sent: plain paths only ("/compare"), else nothing. */
export const pageForFeedback = (path: string | null | undefined): string | null =>
  path && PLAIN_PAGE.test(path) ? path : null;

export type FeedbackPayload = {
  kind: FeedbackKind;
  message: string;
  page: string | null;
  version: string;
  browser: Browser;
  errorType: string | null;
};

/** Exactly what's sent, so the page can show it before sending. */
export const feedbackPayload = (kind: FeedbackKind, message: string, fromPage: string | null): FeedbackPayload => ({
  kind,
  message: message.trim(),
  page: pageForFeedback(fromPage),
  version: __APP_VERSION__,
  browser: browserFamily(typeof navigator === "undefined" ? "" : navigator.userAgent),
  errorType: lastErrorType(),
});

/** Sends it. Rejects if it wasn't stored (offline, refused, or too many reports). */
export const sendFeedback = async (payload: FeedbackPayload, fetchImpl: typeof fetch = fetch): Promise<void> => {
  const response = await fetchImpl("/v1/feedback", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!response.ok) throw new Error(`feedback ${response.status}`);
};
