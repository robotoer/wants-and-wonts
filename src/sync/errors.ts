/**
 * Shared constants, Web Lock helpers, and API-to-UI error mapping for the sync runtime.
 */

import { ApiError } from "./api";
import { SyncError } from "./context";
import { PairingError } from "./pairing";

/** The Web Lock held by the tab that does the network part. */
export const SYNC_LOCK = "wantsandwonts-sync";
export const SYNC_SETUP_LOCK = "wantsandwonts-sync-setup";
/** At most one account check a minute from tab switches. */
export const ACCOUNT_CHECK_MS = 60_000;
/** The longest single timer (browsers overflow past 2^31 ms). */
export const MAX_SLEEP_MS = 60 * 60_000;
export const POKE_KEY = "sync:poke";

/** Runs `task` while this tab holds the sync Web Lock, or immediately if locks aren't available. */
export const defaultLead = (task: () => Promise<void>) => {
  const locks = (globalThis.navigator as Navigator | undefined)?.locks;
  if (locks?.request) {
    locks.request(SYNC_LOCK, task).catch(() => undefined);
  } else {
    void task();
  }
};

/**
 * Serializes initial sync setup across tabs so two tabs starting at once agree on
 * one new code before either can claim a gift or start Checkout with it.
 */
export const withSetupLock = async (setup: () => Promise<void>): Promise<void> => {
  const locks = globalThis.navigator?.locks;
  if (locks?.request) await locks.request(SYNC_SETUP_LOCK, setup);
  else await setup();
};

/** An API failure as the screens see it. */
export const toSyncError = (error: unknown): SyncError => {
  if (error instanceof SyncError) return error;
  if (error instanceof PairingError) return new SyncError("pairing_unreadable");
  if (!(error instanceof ApiError)) return new SyncError("failed");
  if (error.status === 0 || error.status >= 500) return new SyncError("offline");
  if (error.status === 429) return new SyncError("rate_limited");
  if (error.status === 402) return new SyncError("not_supporter");
  if (error.code === "already_supporter") return new SyncError("already_supporter");
  if (error.code === "gift_unavailable") return new SyncError("gift_unavailable");
  if (error.code === "gift_account_ineligible") return new SyncError("gift_account_ineligible");
  return new SyncError("failed");
};
