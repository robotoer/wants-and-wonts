/**
 * Sync runtime notice compaction and resilient persistence (`sync:runtime`, SY-17 / SY-31).
 *
 * When browser storage is full, updates are compacted into a single pending change
 * and retried on the next report so sync itself never crashes.
 */

import type { KeyValueStore } from "../storage/menu-store";
import type { SyncNotice } from "./context";
import { readReport, readSkipped, syncIsOn, writeReport } from "./local-store";

/** One update to the loop's notices (`sync:runtime`). */
export type ReportChange = {
  add?: SyncNotice[];
  remove?: SyncNotice[];
  lastSyncedAt?: number;
  /** Records found unreadable since the last update (SY-17). */
  unreadableAdded?: number;
  unreadableReset?: true;
};

/** Several updates as one, as if applied in order: the last word on each notice wins. */
export const compactReportChanges = (changes: ReportChange[]): ReportChange => {
  const last = new Map<SyncNotice, "add" | "remove">();
  let unreadableAdded = 0;
  let unreadableReset = false;
  let lastSyncedAt: number | undefined;
  for (const change of changes) {
    for (const n of change.add ?? []) last.set(n, "add");
    for (const n of change.remove ?? []) last.set(n, "remove");
    if (change.unreadableReset) {
      unreadableReset = true;
      unreadableAdded = 0;
    }
    unreadableAdded += change.unreadableAdded ?? 0;
    if (change.lastSyncedAt !== undefined) lastSyncedAt = change.lastSyncedAt;
  }
  const of = (op: "add" | "remove") => [...last].filter(([, o]) => o === op).map(([n]) => n);
  return {
    add: of("add"),
    remove: of("remove"),
    unreadableAdded,
    ...(unreadableReset ? { unreadableReset: true as const } : {}),
    ...(lastSyncedAt !== undefined ? { lastSyncedAt } : {}),
  };
};

export type NoticeReporter = {
  /** Persists the loop's notices for every tab (`sync:runtime`), then publishes. Never throws. */
  report(change?: ReportChange): void;
  /** Drops any queued notice updates (e.g. when switching or turning off sync). */
  resetOwed(): void;
};

export const createNoticeReporter = (deps: {
  kv: KeyValueStore;
  isOffline: () => boolean;
  isStorageFull: () => boolean;
  publish: () => void;
}): NoticeReporter => {
  /** Updates that couldn't be stored yet (storage full), as one: written with the next. */
  let owed: ReportChange[] = [];

  const writeNotices = (changes: ReportChange[]) => {
    if (!syncIsOn(deps.kv)) return;
    const current = readReport(deps.kv);
    const notices = new Set<SyncNotice>(
      current.notices.filter((n) => n !== "offline" && n !== "storage_full" && n !== "menu_too_large")
    );
    let { unreadable, lastSyncedAt } = current;
    for (const change of changes) {
      for (const n of change.add ?? []) notices.add(n);
      for (const n of change.remove ?? []) notices.delete(n);
      if (change.unreadableReset) unreadable = 0;
      unreadable += change.unreadableAdded ?? 0;
      if (change.lastSyncedAt !== undefined) lastSyncedAt = change.lastSyncedAt;
    }
    if (deps.isOffline()) notices.add("offline");
    if (deps.isStorageFull()) notices.add("storage_full");
    if (readSkipped(deps.kv).size > 0) notices.add("menu_too_large");
    writeReport(deps.kv, { lastSyncedAt, unreadable, notices: [...notices].sort() });
  };

  return {
    report: (change: ReportChange = {}) => {
      const all = compactReportChanges([...owed, change]);
      try {
        writeNotices([all]);
        owed = [];
      } catch {
        // Browser storage is full: keep it (as one update, however many pile up) for the
        // next try. Sync carries on.
        owed = [all];
      }
      deps.publish();
    },
    resetOwed: () => {
      owed = [];
    },
  };
};
