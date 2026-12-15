/**
 * Shared wire protocol constants and canonical signing helpers for both
 * supporter sync (`menu-sync/v1`) and live-sharing boxes (`menu-box/v1`).
 *
 * Single source of truth for the client app, in-memory test servers, and
 * Cloudflare Worker server so request signing and limits cannot drift apart.
 */

import { sha256, toBase64Url } from "./bytes";

export const SYNC_PROTOCOL = "menu-sync/v1";
export const BOX_PROTOCOL = "menu-box/v1";

/** Maximum clock skew accepted by the server on signed requests (SY-6). */
export const MAX_SKEW_SECONDS = 300;
/** Largest signed timestamp accepted (12 digits). */
export const MAX_SIGNED_TS = 999_999_999_999;

/** Quotas per supporter sync account (SY-23). */
export const SYNC_WIRE_LIMITS = {
  menus: 500,
  menuBytes: 64 * 1024,
  totalBytes: 4 * 1024 * 1024,
  tombstoneBytes: 4 * 1024,
  jsonBytes: 4 * 1024,
  pairingBlobBytes: 1024,
} as const;

/** Quotas for live-sharing boxes (NT-5). */
export const BOX_WIRE_LIMITS = {
  /** Member devices per box, the host's included. */
  members: 16,
  /** Boxes hosted per supporter account. */
  boxes: 50,
  /** Largest encrypted copy, in bytes. */
  copyBytes: 256 * 1024,
} as const;

export const ACCOUNT_STATUSES = ["active", "past_due", "lifetime", "lapsed"] as const;
export type AccountStatus = (typeof ACCOUNT_STATUSES)[number];

/** The five signed lines joined by "\n" for a protocol label. */
export const canonicalSignedLines = (
  protocol: string,
  method: string,
  pathAndQuery: string,
  ts: number,
  bodyHash: string
): string => [protocol, method.toUpperCase(), pathAndQuery, String(ts), bodyHash].join("\n");

/** The five signed lines for supporter sync (`menu-sync/v1`). */
export const canonicalSyncRequest = (method: string, pathAndQuery: string, ts: number, bodyHash: string): string =>
  canonicalSignedLines(SYNC_PROTOCOL, method, pathAndQuery, ts, bodyHash);

/** The five signed lines for live-sharing boxes (`menu-box/v1`). */
export const canonicalBoxRequest = (method: string, pathAndQuery: string, ts: number, bodyHash: string): string =>
  canonicalSignedLines(BOX_PROTOCOL, method, pathAndQuery, ts, bodyHash);

/** The message a new key signs to prove the rotating device holds it (SY-8). */
export const rotationMessage = (oldAccountId: string, newAccountId: string, ts: number): string =>
  [SYNC_PROTOCOL, "rotate", oldAccountId, newAccountId, String(ts)].join("\n");

/**
 * Normalizes a path and query string through WHATWG URL parsing so the client
 * and Worker always sign and verify the exact same string. Rejects anything
 * other than a same-origin path without a fragment.
 */
export const requestPath = (pathAndQuery: string): string => {
  const base = "https://sync.invalid";
  if (!pathAndQuery.startsWith("/") || pathAndQuery.includes("#")) {
    throw new Error("Expected a path and query, such as /v1/menus?since=0.");
  }
  const url = new URL(pathAndQuery, base);
  if (url.origin !== base) throw new Error("Expected a path and query, such as /v1/menus?since=0.");
  return url.pathname + url.search;
};

/** Derives a 22-character account or member id: base64url(first 16 bytes of SHA-256(publicKey)). */
export const idFromPublicKey = async (publicKey: Uint8Array): Promise<string> =>
  toBase64Url((await sha256(publicKey)).slice(0, 16));

/** Parses `Authorization: <scheme> v1 k=v, k2=v2`. Returns null if malformed. */
export const parseAuthHeader = (
  header: string | null,
  scheme: "MenuSync" | "MenuBox"
): Record<string, string> | null => {
  const prefix = `${scheme} v1 `;
  if (!header || !header.startsWith(prefix)) return null;
  const rest = header.slice(prefix.length);
  if (!rest) return null;
  const fields: Record<string, string> = Object.create(null);
  for (const part of rest.split(",")) {
    const eq = part.indexOf("=");
    if (eq < 0) return null;
    fields[part.slice(0, eq).trim()] = part.slice(eq + 1).trim();
  }
  return fields;
};
