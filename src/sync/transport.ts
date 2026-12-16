/**
 * Engine I/O, encrypted request transport, and catch-up loop for the sync runtime.
 */

import type { KeyValueStore } from "../storage/menu-store";
import { ApiError, ApiOptions, SyncApi, createApi } from "./api";
import { SyncError } from "./context";
import { Engine, Reply, Request, createEngine, syncStep } from "./engine";
import type { LocalSync } from "./hooks";
import type { SyncKeys } from "./keys";
import {
  PartialWriteError,
  SYNC_KEY,
  readCursor,
  readLocal,
  readSkipped,
  readState,
  writeLocal,
  writeSkipped,
} from "./local-store";
import { MergeContext, RemoteRecord, recordVersion } from "./merge";
import { SyncRecordError, decryptRecord, encryptRecord } from "./records";

export type Loop = Omit<Engine, "local" | "cursor">;
/** One loop's state. The main loop and replaceCode's catch-up each have their own. */
export type Holder = { loop: Loop };

export const createFreshLoop = (kv: KeyValueStore, local: LocalSync, now: () => number, ctx: MergeContext): Loop => {
  const { local: _local, cursor: _cursor, ...fresh } = createEngine(local.currentLocal(), readCursor(kv), now(), ctx);
  return fresh;
};

/** Marks a menu as too large to upload until it changes locally (SY-26). */
export const skipMenu = (kv: KeyValueStore, id: string) => {
  const skip = readSkipped(kv);
  skip.add(id);
  writeSkipped(kv, skip);
};

/**
 * The engine as `syncStep` sees it: the holder's loop state, with menus and
 * cursor read afresh. Once the code has changed (turned off, replaced, another
 * account), `isCurrentGen()` is false and replies are written nowhere.
 */
export const createEngineIO = (deps: {
  kv: KeyValueStore;
  local: LocalSync;
  now: () => number;
  holder: Holder;
  isCurrentGen: () => boolean;
}) => ({
  get: (): Engine => ({
    ...deps.holder.loop,
    held: [...readSkipped(deps.kv)],
    local: deps.local.currentLocal(),
    cursor: readCursor(deps.kv),
  }),
  set: (engine: Engine) => {
    const { local: next, cursor, ...rest } = engine;
    if (!deps.isCurrentGen()) {
      deps.holder.loop = rest;
      return;
    }
    // Menus, their states and the cursor: all or nothing (writeLocal). If it throws,
    // the round is tried again from where it was, and its changes are announced then;
    // menus it couldn't put back are announced now (the retry won't see them change).
    let changed: string[];
    try {
      changed = writeLocal(deps.kv, readLocal(deps.kv), next, deps.now(), [[SYNC_KEY.cursor, String(cursor)]]);
    } catch (error) {
      if (error instanceof PartialWriteError) deps.local.emitMenus(error.menuIds);
      throw error;
    }
    deps.holder.loop = rest;
    deps.local.emitMenus(changed);
  },
});

export type TransportDeps = {
  kv: KeyValueStore;
  apiOptions: ApiOptions;
  signal: AbortSignal;
  isCurrentGen: () => boolean;
  isOnline: () => boolean;
  isVisible: () => boolean;
  getDeviceId: () => string;
  setFailing: (failing: boolean) => void;
  onPullFinished: (finished: boolean) => void;
  onPaymentRequired: () => void;
};

/**
 * Builds a `send` function for one loop generation (SY-8, SY-9): encrypts pushes,
 * decrypts pulls/conflicts, maps API errors to engine replies, and respects `signal`.
 */
export const createSyncTransport = (currentKeys: SyncKeys, deps: TransportDeps) => {
  const current: SyncApi = createApi(currentKeys, { ...deps.apiOptions, signal: deps.signal });

  const decrypt = async (row: { id: string; version: number; deleted: boolean; ciphertext: string }): Promise<RemoteRecord> => {
    try {
      const record = await decryptRecord(currentKeys, row);
      return { id: row.id, version: row.version, readable: true, record };
    } catch {
      return { id: row.id, version: row.version, readable: false, claimsDeleted: row.deleted };
    }
  };

  const replyFor = async (error: unknown, request: Request, skip: (id: string, revision: number) => void): Promise<Reply> => {
    if (!(error instanceof ApiError)) return { kind: "failed" };
    if (error.status === 0 || error.status >= 500) {
      deps.setFailing(true);
      return { kind: "failed" };
    }
    deps.setFailing(false);
    if (error.status === 429) return { kind: "failed", retryAfterMs: error.retryAfterMs ?? 60_000, notApplied: true };
    if (request.kind !== "pull" && error.status === 412) {
      const currentRow = error.details?.current;
      if (currentRow && typeof currentRow === "object") {
        const row = currentRow as { id?: unknown; version?: unknown; deleted?: unknown; ciphertext?: unknown };
        if (typeof row.id === "string" && typeof row.version === "number" && typeof row.ciphertext === "string") {
          return {
            kind: "rejected",
            current: await decrypt({ id: row.id, version: row.version, deleted: row.deleted === true, ciphertext: row.ciphertext }),
          };
        }
      }
      return { kind: "rejected", current: null };
    }
    if (error.status === 402) {
      deps.onPaymentRequired();
      if (request.kind === "pull") return { kind: "failed", notApplied: true };
      return { kind: "refused", reason: error.code === "read_only" ? "read_only" : "not_supporter" };
    }
    if (error.status === 507 && request.kind !== "pull") return { kind: "refused", reason: "storage_full" };
    if (error.status === 413 && request.kind !== "pull") {
      skip(request.id, request.revision);
      return { kind: "failed", notApplied: true };
    }
    return { kind: "failed", notApplied: true };
  };

  return async (request: Request): Promise<Reply> => {
    // Only for the code this was sent under (another account's menus aren't set aside),
    // and only if the version that was too large is still the latest one here.
    const skip = (id: string, revision: number) => {
      if (!deps.isCurrentGen()) return;
      if ((readState(deps.kv, id)?.revision ?? -1) !== revision) return;
      skipMenu(deps.kv, id);
    };
    if (!deps.isOnline()) {
      deps.setFailing(true);
      return { kind: "failed", notApplied: true };
    }
    if (request.kind === "pull") {
      try {
        const page = await current.pull(request.since, request.full === true);
        deps.setFailing(false);
        const records = await Promise.all(page.menus.map(decrypt));
        deps.onPullFinished(!page.more && !page.resync);
        return { kind: "pulled", records, next: page.next, more: page.more, resync: page.resync, purged: page.purged };
      } catch (error) {
        return replyFor(error, request, skip);
      }
    }
    let record: Uint8Array;
    try {
      record = await encryptRecord(currentKeys, recordVersion(request), { ...request.record, deviceId: deps.getDeviceId() });
    } catch (error) {
      if (error instanceof SyncRecordError && error.problem === "too_large") {
        // Set aside until it changes (SY-26): the rest keep syncing.
        skip(request.id, request.revision);
        return { kind: "failed", notApplied: true, retryAfterMs: 0 };
      }
      return { kind: "failed", notApplied: true };
    }
    // When the page is being hidden, the request must outlive it (SY-31).
    const keepalive = !deps.isVisible();
    try {
      const done =
        request.kind === "put"
          ? await current.put(request.id, record, request.ifMatch, keepalive)
          : await current.remove(request.id, record, request.ifMatch, keepalive);
      deps.setFailing(false);
      return { kind: "accepted", version: done.version, seq: done.seq };
    } catch (error) {
      return replyFor(error, request, skip);
    }
  };
};

/** Pulls until caught up, with a loop of its own (SY-8 needs every synced menu here first). */
export const catchUpLoop = async (params: {
  holder: Holder;
  io: ReturnType<typeof createEngineIO>;
  send: (request: Request) => Promise<Reply>;
  now: () => number;
  ctx: MergeContext;
  isFailing: () => boolean;
}): Promise<void> => {
  for (let rounds = 0; rounds < 10_000; rounds++) {
    const failures = params.holder.loop.failures;
    const { wait } = await syncStep(params.io.get, params.io.set, params.send, params.now, params.ctx);
    if (params.holder.loop.failures > failures) throw new SyncError(params.isFailing() ? "offline" : "failed");
    if (!params.holder.loop.pulling && !params.holder.loop.pullWanted && wait !== 0) return;
  }
  throw new SyncError("failed");
};
