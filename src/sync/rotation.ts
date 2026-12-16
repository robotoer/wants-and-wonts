/**
 * Sync code rotation settlement (SY-8): timing windows, server outcome checks,
 * and adopting a confirmed new sync secret.
 */

import type { KeyValueStore } from "../storage/menu-store";
import { ApiOptions, createApi } from "./api";
import type { SyncKeys } from "./keys";
import { clearNextSecret, resetMenuStates, writeSecret } from "./local-store";

/** How often to check again whether a code replacement whose answer was lost happened. */
export const ROTATION_RETRY_MS = 30_000;

/**
 * How long another tab leaves a code replacement to the tab doing it before
 * checking the outcome itself (that tab may have been closed part-way).
 */
export const ROTATION_GRACE_MS = 2 * 60_000;

/**
 * How long after the request to move the account a "not moved" can be believed.
 * The server accepts its signature within 5 minutes of its time (SY-6), which with
 * this device's clock up to 5 minutes off means it can arrive up to 10 minutes
 * after it was sent; and the server commits a move within 60 s of its arrival or
 * not at all (server/src/accounts.ts ROTATION_COMMIT_MS). After 12 minutes it can
 * no longer happen.
 */
export const ROTATION_SETTLE_MS = 12 * 60_000;

export type RotationOutcome = "moved" | "not_moved" | "unknown";

/**
 * Whether the server moved the account to `next` (SY-8). Its rotation is one
 * transaction that copies the supporter status, so the new account has a status
 * exactly when it happened.
 */
export const checkRotationOutcome = async (
  next: SyncKeys,
  sentAt: number,
  apiOptions: ApiOptions,
  now: () => number
): Promise<RotationOutcome> => {
  try {
    const status = await createApi(next, apiOptions).accountStatus();
    // Only a plain answer decides; anything else is asked again later.
    if (status === null) return "unknown";
    if (status !== "none") return "moved";
    // Not moved yet. That's final only once the request can no longer be applied late.
    return now() - sentAt >= ROTATION_SETTLE_MS ? "not_moved" : "unknown";
  } catch {
    return "unknown";
  }
};

/** The account is under the new code now: keep it, and push every menu to it again. */
export const adoptRotatedSecret = (kv: KeyValueStore, secret: Uint8Array, onResetNotices: () => void) => {
  writeSecret(kv, secret);
  clearNextSecret(kv);
  resetMenuStates(kv);
  onResetNotices();
};
