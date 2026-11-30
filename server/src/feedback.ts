/**
 * POST /v1/feedback: "Report a problem / suggest something" from the app.
 *
 * Stores only what the person typed and chose to send, plus fixed facts that
 * help reproduce a problem: the page path (no query or fragment, so never a
 * menu), the app's build, the browser family and the last fixed error name the
 * app reported. Nothing identifies the person: no account, no IP address (only
 * used as a rate-limit key), no user agent string. Deleted after 90 days.
 *
 * Read the newest reports with:
 *   npx wrangler d1 execute menu-sync-prod --env production --remote --command \
 *     "SELECT id, kind, page, version, browser, error_type, datetime(created_at / 1000, 'unixepoch') AS at, message FROM feedback ORDER BY id DESC LIMIT 50"
 */

import { DAY_MS, type Env } from "./env";
import { HttpError, noContent, parseJson } from "./http";
import { enforce } from "./limits";

export const FEEDBACK_BODY_BYTES = 8 * 1024;
export const FEEDBACK_MAX_CHARS = 2000;
export const FEEDBACK_RETENTION_MS = 90 * DAY_MS;

export const FEEDBACK_KINDS = ["problem", "idea", "other"] as const;
export const BROWSERS = ["chrome", "safari", "firefox", "edge", "samsung", "other"] as const;

const PAGE = /^\/[a-z0-9/_-]{0,80}$/;
const VERSION = /^[a-z0-9.-]{1,40}$/;
const ERROR_TYPE = /^[A-Za-z_]{1,40}$/;

/** An optional field: absent or null is fine; anything else must match exactly. */
const optional = (value: unknown, valid: (v: string) => boolean): string | null => {
  if (value === undefined || value === null) return null;
  if (typeof value !== "string" || !valid(value)) throw new HttpError(400, "bad_request");
  return value;
};

export const submitFeedback = async (env: Env, request: Request, requestOrigin: string, body: Uint8Array) => {
  // Only the app itself may send (as for template suggestions): Fetch Metadata,
  // with the Origin header as a fallback.
  const site = request.headers.get("sec-fetch-site");
  const origin = request.headers.get("origin");
  if (site === "cross-site" || site === "same-site" || (site !== "same-origin" && origin !== null && origin !== requestOrigin)) {
    throw new HttpError(403, "origin_not_allowed");
  }
  const contentType = request.headers.get("content-type")?.split(";", 1)[0]?.trim().toLowerCase();
  if (contentType !== "application/json") throw new HttpError(415, "unsupported_media_type");

  // The address is only a rate-limit key. It is never written to the database or logs.
  await enforce(env.RL_IP, `feedback:${request.headers.get("cf-connecting-ip") ?? "unknown"}`);

  const input = parseJson(body);
  const allowed = new Set(["kind", "message", "page", "version", "browser", "errorType"]);
  if (Object.keys(input).some((key) => !allowed.has(key))) throw new HttpError(400, "bad_request");
  const kind = input.kind;
  if (typeof kind !== "string" || !(FEEDBACK_KINDS as readonly string[]).includes(kind)) {
    throw new HttpError(400, "bad_request");
  }
  if (typeof input.message !== "string") throw new HttpError(400, "bad_request");
  const message = input.message.trim();
  if (!message || message.length > FEEDBACK_MAX_CHARS || message.includes("\0")) throw new HttpError(400, "bad_request");

  const page = optional(input.page, (v) => PAGE.test(v));
  const version = optional(input.version, (v) => VERSION.test(v));
  const browser = optional(input.browser, (v) => (BROWSERS as readonly string[]).includes(v));
  const errorType = optional(input.errorType, (v) => ERROR_TYPE.test(v));

  await env.DB.prepare(
    "INSERT INTO feedback (kind, message, page, version, browser, error_type, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)"
  )
    .bind(kind, message, page, version, browser, errorType, Date.now())
    .run();
  return noContent();
};
