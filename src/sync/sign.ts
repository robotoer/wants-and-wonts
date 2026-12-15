/**
 * Signed requests (SY-6), matching server/src/auth.ts and the wire protocol in
 * server/README.md:
 *
 *   Authorization: MenuSync v1 account=<id>, key=<pub>, ts=<seconds>, sig=<sig>
 *
 * `sig` is Ed25519 over five lines joined by "\n":
 *
 *   menu-sync/v1
 *   <METHOD>
 *   <path and query, exactly as sent>
 *   <ts>
 *   <base64url(SHA-256(body))>
 *
 * server/test/client-vectors.test.ts checks the vectors in test-vectors.ts with
 * the server's own authenticate(), so the two can't drift apart.
 */

import {
  MAX_SIGNED_TS,
  SYNC_PROTOCOL,
  canonicalSyncRequest,
  requestPath,
} from "../../shared/protocol";
import { type Bytes, sha256, toBase64Url, utf8 } from "./bytes";
import type { SyncKeys } from "./keys";

export const PROTOCOL = SYNC_PROTOCOL;
export const canonicalRequest = canonicalSyncRequest;
export { requestPath };

/**
 * The Authorization header for one request. `body` is the exact bytes sent (a
 * string is sent as UTF-8; use "" for none). `ts` is Unix time in seconds; the
 * server allows ±5 minutes.
 */
export const authorizationHeader = async (
  keys: Pick<SyncKeys, "accountId" | "publicKey" | "signingKey">,
  method: string,
  pathAndQuery: string,
  body: Uint8Array | string,
  ts: number
): Promise<string> => {
  if (!/^[A-Za-z]+$/.test(method)) throw new Error("Expected an HTTP method, such as GET.");
  if (!Number.isSafeInteger(ts) || ts < 0 || ts > MAX_SIGNED_TS) throw new Error("Expected a Unix time in seconds.");
  const bytes: Bytes = typeof body === "string" ? utf8(body) : new Uint8Array(body);
  const message = canonicalRequest(method, requestPath(pathAndQuery), ts, toBase64Url(await sha256(bytes)));
  const signature = new Uint8Array(await crypto.subtle.sign({ name: "Ed25519" }, keys.signingKey, utf8(message)));
  return `MenuSync v1 account=${keys.accountId}, key=${toBase64Url(keys.publicKey)}, ts=${ts}, sig=${toBase64Url(signature)}`;
};
