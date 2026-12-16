/**
 * Supporter sync, running in the app (spec §2, §3, §6 and §8): the sync code and
 * keys, the account status, and the loop that drives the engine (engine.ts)
 * over the API (api.ts), with every record encrypted on this device (records.ts).
 *
 * Every tab records its own saves and deletions in browser storage
 * (local-store.ts) the moment they happen. One tab at a time, chosen with the Web
 * Locks API, does the network part; each round reads the menus and their sync
 * states afresh, so a save made in any tab meanwhile is never lost or
 * overwritten. Screens use this through `useSync()` (context.ts).
 */

import { track as trackEvent } from "../analytics";
import type { KeyValueStore } from "../storage/menu-store";
import { newMenuId } from "../menu/menu-id";
import { ApiError, ApiOptions, SyncApi, createApi, parseAccount, readPairing } from "./api";
import { sameBytes } from "./bytes";
import {
  CheckoutPlan,
  PairingOffer,
  SyncAccount,
  SyncActions,
  SyncError,
  SyncState,
} from "./context";
import { pendingPushes, retryDelayMs, syncStep, PUSH_DELAY_MS, PULL_EVERY_MS } from "./engine";
import { ACCOUNT_CHECK_MS, MAX_SLEEP_MS, POKE_KEY, SYNC_LOCK, defaultLead, toSyncError, withSetupLock } from "./errors";
import { LocalSync, SyncHooks, createLocalSync, readSyncState } from "./hooks";
import { SyncKeys, deriveKeys } from "./keys";
import {
  clearNextSecret,
  clearSyncState,
  readAccount,
  readDeviceId,
  readNextSecret,
  readSecret,
  syncIsOn,
  writeAccount,
  writeNextSecret,
  writeSecret,
  SYNC_KEY,
  SYNC_MENU_PREFIX,
} from "./local-store";
import { MergeContext } from "./merge";
import { ReportChange, createNoticeReporter } from "./notices";
import { createPairing, openPairing, pairingIdForKey, pairingLink } from "./pairing";
import {
  ROTATION_GRACE_MS,
  ROTATION_RETRY_MS,
  RotationOutcome,
  adoptRotatedSecret,
  checkRotationOutcome,
} from "./rotation";
import { newSyncSecret, parseSyncCode, secretToWords } from "./sync-code";
import { syncSupported } from "./supported";
import { Holder, catchUpLoop, createEngineIO, createFreshLoop, createSyncTransport } from "./transport";

export { SYNC_LOCK, toSyncError } from "./errors";
export type { SyncHooks } from "./hooks";

export type RuntimeOptions = {
  /** Browser storage (localStorage). */
  kv?: KeyValueStore;
  /** Where the API is and how to reach it ("" and `fetch` in the app). */
  api?: ApiOptions;
  /** This app's address, for pairing links. */
  origin?: string;
  now?: () => number;
  newId?: () => string;
  supported?: () => Promise<boolean>;
  /** Runs `task` while this tab is the one syncing. Default: the Web Locks API, else at once. */
  lead?: (task: () => Promise<void>) => void;
  isVisible?: () => boolean;
  /** Whether the browser thinks it's online. Offline, nothing is sent (so nothing can have landed). */
  isOnline?: () => boolean;
  /** Page events. Defaults: `visibilitychange`, and `storage` (changes made by other tabs). */
  onVisibilityChange?: (listener: () => void) => () => void;
  onStorage?: (listener: (key: string | null) => void) => () => void;
  track?: typeof trackEvent;
  /** The save hooks this runtime works with (lazy.ts makes them before the runtime loads). */
  local?: LocalSync;
};

export type SyncRuntime = SyncActions &
  SyncHooks & {
    /** Reads the code and starts syncing if it's on. */
    start(): Promise<void>;
    stop(): void;
    getState(): SyncState;
    subscribe(listener: () => void): () => void;
    /** Signs a request for another API call (the AI coach). Null with sync off. */
    authorizer(): ((method: string, pathAndQuery: string, body: Uint8Array) => Promise<string>) | null;
  };

export const createSyncRuntime = (options: RuntimeOptions = {}): SyncRuntime => {
  const kv = options.kv ?? globalThis.localStorage;
  const now = options.now ?? Date.now;
  const newId = options.newId ?? newMenuId;
  const ctx: MergeContext = { newMenuId: newId, newEditId: newId };
  const apiOptions: ApiOptions = { now, ...options.api };
  const origin = options.origin ?? globalThis.location?.origin ?? "";
  const supported = options.supported ?? syncSupported;
  const lead = options.lead ?? defaultLead;
  const isVisible = options.isVisible ?? (() => globalThis.document?.visibilityState !== "hidden");
  const isOnline = options.isOnline ?? (() => globalThis.navigator?.onLine !== false);
  const track = options.track ?? trackEvent;
  const local = options.local ?? createLocalSync({ kv, now, ctx });
  const onVisibilityChange =
    options.onVisibilityChange ??
    ((listener) => {
      globalThis.document?.addEventListener("visibilitychange", listener);
      return () => globalThis.document?.removeEventListener("visibilitychange", listener);
    });
  const onStorage =
    options.onStorage ??
    ((listener) => {
      const handler = (event: StorageEvent) => listener(event.key);
      globalThis.window?.addEventListener("storage", handler);
      return () => globalThis.window?.removeEventListener("storage", handler);
    });

  let state: SyncState = { kind: "loading" };
  const listeners = new Set<() => void>();

  /** Bumps whenever the code changes (on, off, replaced): an older loop stops. */
  let generation = 0;
  /** Aborted at each bump, so an older loop sends nothing more (not even a request it was signing). */
  let stopSending = new AbortController();
  const bump = () => {
    generation += 1;
    stopSending.abort();
    stopSending = new AbortController();
    return generation;
  };
  let keys: SyncKeys | null = null;
  let api: SyncApi | null = null;
  let deviceId = "";
  /** The main loop, while this tab is the one syncing. */
  let main: Holder | null = null;
  let wake: (() => void) | null = null;
  let failing = false;
  let pullFinished = false;
  let accountCheckedAt = 0;
  let accountRequestSequence = 0;
  let accountAppliedSequence = 0;
  let unsubscribe: (() => void)[] = [];
  let started = false;
  /** Bumps on every start and stop: a start still waiting on the support check after a stop gives up. */
  let startToken = 0;
  /** A request for the sync lock is queued (Web Locks would otherwise queue two). */
  let leadPending = false;
  /** Sync is paused for a code replacement (SY-8): under way in another tab, or its answer lost. */
  let rotationPending = false;
  /** This tab is replacing the code: it alone decides the outcome. */
  let rotation: Promise<void> | null = null;
  /** Set once start has checked support and read the code: until then the state stays "loading". */
  let ready = false;

  // ---- state for the screens --------------------------------------------------

  const computeState = (): SyncState => (!ready || state.kind === "unsupported" ? state : readSyncState(kv));

  const publish = (next: SyncState = computeState()) => {
    if (JSON.stringify(next) === JSON.stringify(state)) return;
    state = next;
    for (const listener of listeners) listener();
  };

  const notices = createNoticeReporter({
    kv,
    isOffline: () => failing || rotationPending,
    isStorageFull: () => main?.loop.paused === "storage_full",
    publish: () => publish(),
  });

  // ---- the loop ---------------------------------------------------------------

  const sleep = (ms: number | null) =>
    new Promise<void>((resolve) => {
      let timer: ReturnType<typeof setTimeout> | null = null;
      const done = () => {
        if (timer !== null) clearTimeout(timer);
        if (wake === done) wake = null;
        resolve();
      };
      if (ms !== null) timer = setTimeout(done, Math.max(0, Math.min(ms, MAX_SLEEP_MS)));
      wake = done;
    });

  const poke = () => wake?.();

  const makeEngineIO = (holder: Holder, gen: number) =>
    createEngineIO({ kv, local, now, holder, isCurrentGen: () => gen === generation });

  const makeTransport = (currentKeys: SyncKeys, gen: number) =>
    createSyncTransport(currentKeys, {
      kv,
      apiOptions,
      signal: stopSending.signal,
      isCurrentGen: () => gen === generation,
      isOnline,
      isVisible,
      getDeviceId: () => deviceId,
      setFailing: (next) => {
        failing = next;
      },
      onPullFinished: (finished) => {
        pullFinished = finished;
      },
      onPaymentRequired: () => {
        void refreshAccount();
      },
    });

  const mayPull = (account: SyncAccount | null) => account === null || account.status !== "none";

  /** Asks for the sync lock (SY-25), unless this tab already has it or is waiting for it. */
  const requestLead = () => {
    if (main || leadPending || !api || rotationPending || rotation) return;
    const token = startToken;
    leadPending = true;
    lead(async () => {
      // Stopped since it was asked for: give the lock back (a later start asks again).
      if (token !== startToken || !started) return;
      leadPending = false;
      // Whatever code is current once the lock is ours (it may have changed while queued).
      await runLoop(generation);
    });
  };

  const runLoop = async (gen: number) => {
    if (gen !== generation || !api || !keys || main) return;
    const send = makeTransport(keys, gen);
    const holder: Holder = { loop: createFreshLoop(kv, local, now, ctx) };
    const io = makeEngineIO(holder, gen);
    main = holder;
    let crashes = 0;
    try {
      while (gen === generation) {
        const account = readAccount(kv);
        if (!isVisible() && (!mayPull(account) || pendingPushes(io.get()).length === 0)) {
          // Hidden, and nothing that can be sent now: pulls wait while the page is hidden
          // (SY-32), so let a tab that's in view sync instead (SY-25). Showing this one
          // again, or a save here, asks for the lock again.
          break;
        }
        if (!mayPull(account)) {
          // Nothing to sync with until there's supporter status; refreshAccount wakes us.
          await sleep(PULL_EVERY_MS);
          continue;
        }
        let step: Awaited<ReturnType<typeof syncStep>>;
        try {
          step = await syncStep(io.get, io.set, send, now, ctx);
          crashes = 0;
        } catch {
          // Browser storage refused a write, say. Try again later; menus are untouched.
          holder.loop = { ...holder.loop, inFlight: null };
          await sleep(retryDelayMs(++crashes));
          continue;
        }
        if (gen !== generation) break;
        try {
          if (step.events.moved.length > 0) local.emitMenus([], step.events.moved);
        } catch {
          // A listener failed; the menus are stored either way.
        }
        const changes: ReportChange = {};
        if (step.events.unreadable > 0) {
          changes.unreadableAdded = step.events.unreadable;
          changes.add = ["unreadable"];
        }
        if (pullFinished && !holder.loop.pulling) {
          changes.lastSyncedAt = now();
          pullFinished = false;
        }
        notices.report(changes);
        if (step.wait !== 0) await sleep(step.wait);
      }
    } finally {
      if (main === holder) main = null;
    }
  };

  /** After a save or deletion here: push about 2 s later (SY-31). */
  const pushSoon = () => {
    if (!main) return;
    const paused = main.loop.paused === "storage_full" ? null : main.loop.paused;
    main.loop = { ...main.loop, pushAt: now() + PUSH_DELAY_MS, paused };
    poke();
  };

  /** Pull now, and send what's waiting without the usual delay ("sync now", the page shown again). */
  const pullNow = (pushToo = false) => {
    if (!main) return;
    main.loop = { ...main.loop, pullWanted: true, ...(pushToo ? { pushAt: now() } : {}) };
    poke();
  };

  // ---- the code and the account -----------------------------------------------

  const refreshAccount = async (): Promise<SyncAccount | null> => {
    const current = api;
    if (!current) return null;
    const sequence = ++accountRequestSequence;
    accountCheckedAt = now();
    let account: SyncAccount;
    try {
      account = await current.account();
    } catch (error) {
      if (current !== api || sequence < accountAppliedSequence) return readAccount(kv);
      if (error instanceof ApiError && (error.status === 0 || error.status >= 500)) failing = true;
      notices.report();
      return readAccount(kv);
    }
    // A response for an old code or a status lookup overtaken by a newer answer
    // (for example, the initial lookup while claiming a gift) is stale.
    if (current !== api || sequence < accountAppliedSequence) return readAccount(kv);
    accountAppliedSequence = sequence;
    failing = false;
    const before = readAccount(kv);
    writeAccount(kv, account);
    const wasKnown = before !== null && before.status !== "none";
    if (wasKnown && account.status === "none") notices.report({ add: ["code_replaced"] });
    else if (account.status !== "none") notices.report({ remove: ["code_replaced"] });
    else notices.report();
    if (main && !account.readOnly && (main.loop.paused === "read_only" || main.loop.paused === "not_supporter")) {
      main.loop = { ...main.loop, paused: null };
    }
    poke();
    return account;
  };

  const adoptNewCode = (secret: Uint8Array) => {
    adoptRotatedSecret(kv, secret, () => {
      notices.resetOwed();
      notices.report({ remove: ["code_replaced", "unreadable"], unreadableReset: true });
    });
  };

  const activate = async () => {
    // This tab is replacing the code: it restarts sync itself when that's settled.
    if (rotation) return;
    const gen = bump();
    keys = null;
    api = null;
    main = null;
    poke();
    // A code replacement under way, or whose answer was lost: nothing syncs until it's
    // settled (SY-8). Another tab may be doing it: leave it to that tab for a while.
    const next = readNextSecret(kv);
    if (next && readSecret(kv)) {
      let outcome: RotationOutcome = "unknown";
      if (now() - next.at >= ROTATION_GRACE_MS) {
        outcome = await checkRotationOutcome(await deriveKeys(next.secret), next.sent, apiOptions, now);
        if (gen !== generation) return;
        if (outcome === "moved") adoptNewCode(next.secret);
        else if (outcome === "not_moved") clearNextSecret(kv);
      }
      next.secret.fill(0);
      rotationPending = outcome === "unknown";
    } else {
      rotationPending = false;
    }
    const secret = readSecret(kv);
    if (!secret) {
      ready = true;
      publish({ kind: "off" });
      return;
    }
    const derived = await deriveKeys(secret);
    secret.fill(0);
    if (gen !== generation) return;
    keys = derived;
    api = createApi(derived, apiOptions);
    deviceId = readDeviceId(kv, newId);
    ctx.deviceId = deviceId; // SY-35's tie-break
    ready = true;
    if (rotationPending) {
      // Still unknown (offline): sync nothing under either code until it's known. Try again soon.
      notices.report();
      setTimeout(() => {
        if (gen === generation && rotationPending) void activate();
      }, ROTATION_RETRY_MS);
      return;
    }
    publish();
    requestLead();
    void refreshAccount();
  };

  const requireOn = (): { api: SyncApi; keys: SyncKeys } => {
    if (state.kind === "unsupported" || !ready) throw new SyncError("unavailable");
    if (!api || !keys) throw new SyncError("unavailable", "Sync is off.");
    return { api, keys };
  };

  /** Turns sync on with `secret`, keeping this device's menus (SY-13). */
  const enable = async (secret: Uint8Array, how: "new" | "restored", method?: "qr" | "words") => {
    if (state.kind === "unsupported") throw new SyncError("unavailable");
    await rotation?.catch(() => undefined);
    if (readNextSecret(kv)) throw new SyncError("code_unconfirmed", "The new sync code isn't confirmed yet.");
    const existing = readSecret(kv);
    // A second local setup can arrive while the first is still deriving its keys.
    // Creating a code never replaces one this browser has already stored.
    if (existing && (how === "new" || sameBytes(existing, secret))) {
      if (!api) await activate();
      return;
    }
    // A different code: this device's old sync state means nothing to the new account.
    if (existing) {
      clearSyncState(kv);
      notices.resetOwed();
    }
    writeSecret(kv, secret);
    readDeviceId(kv, newId);
    // A brand-new code has no supporter status yet: don't ask the server for menus it can't have.
    if (how === "new") writeAccount(kv, parseAccount({ status: "none" }));
    track("sync_enabled", { how });
    if (method) track("device_paired", { method });
    await activate();
  };

  const catchUp = async (currentKeys: SyncKeys) => {
    const gen = generation;
    const send = makeTransport(currentKeys, gen);
    const holder: Holder = { loop: { ...createFreshLoop(kv, local, now, ctx), pullWanted: true } };
    const io = makeEngineIO(holder, gen);
    await catchUpLoop({ holder, io, send, now, ctx, isFailing: () => failing });
  };

  // ---- actions ----------------------------------------------------------------

  const actions: SyncActions = {
    turnOn: async () => {
      if (state.kind === "unsupported") throw new SyncError("unavailable");
      if (syncIsOn(kv) && api) return;
      await withSetupLock(async () => {
        if (syncIsOn(kv)) {
          if (!api) await activate();
          return;
        }
        const secret = newSyncSecret();
        try {
          await enable(secret, "new");
        } finally {
          secret.fill(0);
        }
      });
    },

    restore: async (words: string) => {
      const secret = await parseSyncCode(words);
      await enable(secret, "restored", "words");
    },

    joinPairing: async (key: Uint8Array) => {
      if (state.kind === "unsupported") throw new SyncError("unavailable");
      let blob: string;
      try {
        blob = await readPairing(await pairingIdForKey(key), apiOptions);
      } catch (error) {
        if (error instanceof ApiError && error.status === 404) throw new SyncError("pairing_not_found");
        if (error instanceof ApiError && error.status === 410) {
          throw new SyncError(error.code === "used" ? "pairing_used" : "pairing_expired");
        }
        throw toSyncError(error);
      }
      let secret: Uint8Array;
      try {
        secret = await openPairing(key, blob);
      } catch {
        throw new SyncError("pairing_unreadable");
      }
      await enable(secret, "restored", "qr");
    },

    syncCode: async () => {
      const secret = readSecret(kv);
      if (!secret) throw new SyncError("unavailable", "Sync is off.");
      try {
        return await secretToWords(secret);
      } finally {
        secret.fill(0);
      }
    },

    offerPairing: async (): Promise<PairingOffer> => {
      const on = requireOn();
      const secret = readSecret(kv);
      if (!secret) throw new SyncError("unavailable");
      const pairing = await createPairing(secret);
      secret.fill(0);
      try {
        const expiresAt = await on.api.pair(pairing.id, pairing.blob);
        return { link: pairingLink(origin, pairing.key), expiresAt };
      } catch (error) {
        throw toSyncError(error);
      }
    },

    turnOff: async () => {
      // Never in the middle of a code replacement: its outcome decides which code is live.
      await rotation?.catch(() => undefined);
      if (readNextSecret(kv)) {
        throw new SyncError("code_unconfirmed", "The new sync code isn't confirmed yet. Try again when you're online.");
      }
      bump();
      keys = null;
      api = null;
      main = null;
      notices.resetOwed();
      poke();
      clearSyncState(kv);
      publish({ kind: "off" });
    },

    replaceCode: async () => {
      const on = requireOn();
      if (rotation || readNextSecret(kv)) throw new SyncError("code_unconfirmed", "A new sync code is already being made.");
      const run = (async () => {
        // Stop the loop: nothing is pushed under the old code from here.
        bump();
        poke();
        let secret: Uint8Array | null = null;
        try {
          await catchUp(on.keys);
          secret = newSyncSecret();
          const next = await deriveKeys(secret);
          // Kept until the server's answer is known: if the answer is lost, the account
          // may already be under the new code, and forgetting it would lose the account.
          // Other tabs see it and pause their syncing.
          const sent = now();
          writeNextSecret(kv, secret, sent, sent);
          try {
            await on.api.rotate(next);
          } catch (error) {
            // Only a plain refusal (4xx) means nothing moved. No answer, a 5xx, or an
            // answer that can't be read: check the new account.
            const refused = error instanceof ApiError && error.status >= 400 && error.status < 500;
            if (refused) {
              clearNextSecret(kv);
              throw toSyncError(error);
            }
            const outcome = await checkRotationOutcome(next, sent, apiOptions, now);
            if (outcome !== "moved") {
              if (outcome === "not_moved") clearNextSecret(kv);
              // Unknown: the new code stays kept, and checking again settles it. This tab
              // is done with it, so any tab may check from now on (at 0).
              else writeNextSecret(kv, secret, 0, sent);
              throw new SyncError(
                outcome === "not_moved" ? "offline" : "code_unconfirmed",
                outcome === "not_moved" ? "offline" : "The new sync code isn't confirmed yet. Try again when you're online."
              );
            }
          }
          adoptNewCode(secret);
        } finally {
          secret?.fill(0);
        }
      })();
      rotation = run;
      try {
        await run;
      } finally {
        rotation = null;
        // The new code if it was kept; otherwise the old one, as before.
        await activate();
      }
    },

    deleteSyncedMenus: async () => {
      await rotation?.catch(() => undefined);
      if (readNextSecret(kv)) throw new SyncError("code_unconfirmed", "The new sync code isn't confirmed yet.");
      const on = requireOn();
      try {
        await on.api.deleteMenus();
      } catch (error) {
        throw toSyncError(error);
      }
      await actions.turnOff();
    },

    deleteSyncedData: async () => {
      await rotation?.catch(() => undefined);
      if (readNextSecret(kv)) throw new SyncError("code_unconfirmed", "The new sync code isn't confirmed yet.");
      const on = requireOn();
      try {
        await on.api.deleteAccount();
      } catch (error) {
        throw toSyncError(error);
      }
      await actions.turnOff();
    },

    checkout: async (plan: CheckoutPlan) => {
      if (!syncIsOn(kv) || !api) await actions.turnOn();
      const on = requireOn();
      try {
        return await on.api.checkout(plan);
      } catch (error) {
        throw toSyncError(error);
      }
    },

    redeemGift: async (token: string) => {
      try {
        await rotation?.catch(() => undefined);
        if (readNextSecret(kv)) throw new SyncError("code_unconfirmed");
        // Keep the code after a network failure so reopening the gift or retrying
        // can confirm a server-side claim made by this account.
        await actions.turnOn();
        if (readNextSecret(kv)) throw new SyncError("code_unconfirmed");
        const on = requireOn();
        await on.api.redeemGift(token);
        if (api !== on.api) throw new SyncError("code_unconfirmed");
        const account = await refreshAccount();
        if (api !== on.api) throw new SyncError("code_unconfirmed");
        if (account?.status !== "lifetime" || account.readOnly) throw new SyncError("offline");
      } catch (error) {
        throw toSyncError(error);
      }
    },

    manageSubscription: async () => {
      const on = requireOn();
      try {
        return await on.api.portal();
      } catch (error) {
        throw toSyncError(error);
      }
    },

    refreshAccount,

    syncNow: () => {
      if (!syncIsOn(kv)) return;
      if (main) return pullNow(true);
      requestLead();
      try {
        kv.setItem(POKE_KEY, String(now())); // the syncing tab hears it as a storage event
      } catch {
        // Storage is full; the syncing tab pulls on its own schedule.
      }
    },
  };

  // ---- page events ------------------------------------------------------------

  const visibilityChanged = () => {
    if (rotationPending && isVisible()) return void activate();
    if (!api) return;
    if (isVisible()) {
      if (main) pullNow(true);
      else requestLead();
      if (now() - accountCheckedAt > ACCOUNT_CHECK_MS) void refreshAccount();
    } else if (main) {
      // Leaving: send what's waiting now, with keepalive (SY-31).
      main.loop = { ...main.loop, pushAt: now() };
      poke();
    }
  };

  const storageChanged = (key: string | null) => {
    if (key === null || key === SYNC_KEY.code) {
      // Turned on, off or replaced in another tab.
      const secret = readSecret(kv);
      if (!secret) {
        // Even while keys are still being made: that activation must not finish.
        bump();
        keys = null;
        api = null;
        main = null;
        poke();
        ready = true;
        publish({ kind: "off" });
      } else {
        void activate();
      }
      return;
    }
    if (key === POKE_KEY) return pullNow(true);
    // Another tab started or finished replacing the code: pause, or carry on (SY-8).
    if (key === SYNC_KEY.nextCode) return void activate();
    // Another tab heard about the account (say, supporter status arrived): look again now.
    if (key === SYNC_KEY.status) poke();
    if (key.startsWith(SYNC_MENU_PREFIX)) pushSoon();
    if (key.startsWith("sync:")) publish();
  };

  return {
    ...actions,
    ...local.hooks,

    start: async () => {
      if (started) return;
      started = true;
      const token = ++startToken;
      const ok = await supported();
      // Stopped (and maybe started again) meanwhile: that start carries on, not this one.
      if (token !== startToken) return;
      if (!ok) {
        publish({ kind: "unsupported" });
        return;
      }
      unsubscribe = [
        onVisibilityChange(visibilityChanged),
        onStorage(storageChanged),
        // A save or deletion in this tab: push it soon (SY-31), and update the screens.
        local.onLocalChange(() => {
          if (main) pushSoon();
          else requestLead();
          publish();
        }),
      ];
      await activate();
    },

    stop: () => {
      startToken++;
      leadPending = false;
      bump();
      poke();
      for (const off of unsubscribe) off();
      unsubscribe = [];
      started = false;
    },

    getState: () => state,

    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },

    authorizer: () => (api ? api.authorize : null),
  };
};
