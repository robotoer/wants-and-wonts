import { describe, expect, it } from "vitest";
import type { KeyValueStore } from "../storage/menu-store";
import { readReport, SYNC_KEY, writeSecret } from "./local-store";
import { compactReportChanges, createNoticeReporter } from "./notices";

const memoryStore = (throwOnWrite = { value: false }): KeyValueStore => {
  const data = new Map<string, string>();
  return {
    get length() {
      return data.size;
    },
    key: (i) => [...data.keys()][i] ?? null,
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => {
      if (throwOnWrite.value && k === SYNC_KEY.runtime) throw new Error("QuotaExceededError");
      data.set(k, v);
    },
    removeItem: (k) => {
      data.delete(k);
    },
  };
};

describe("compactReportChanges", () => {
  it("lets the last add/remove win per notice and sums unreadable counts after resets", () => {
    expect(
      compactReportChanges([
        { add: ["code_replaced", "unreadable"], unreadableAdded: 2, lastSyncedAt: 100 },
        { remove: ["code_replaced"], unreadableReset: true, unreadableAdded: 1, lastSyncedAt: 200 },
        { unreadableAdded: 3 },
      ])
    ).toEqual({
      add: ["unreadable"],
      remove: ["code_replaced"],
      unreadableAdded: 4,
      unreadableReset: true,
      lastSyncedAt: 200,
    });
  });
});

describe("createNoticeReporter", () => {
  it("retains owed changes when storage is full and flushes them on the next report", () => {
    const full = { value: true };
    const kv = memoryStore(full);
    writeSecret(kv, new Uint8Array(32));
    let publishes = 0;
    const reporter = createNoticeReporter({
      kv,
      isOffline: () => false,
      isStorageFull: () => false,
      publish: () => {
        publishes += 1;
      },
    });

    reporter.report({ add: ["unreadable"], unreadableAdded: 2, lastSyncedAt: 1000 });
    expect(publishes).toBe(1);
    expect(readReport(kv).unreadable).toBe(0);

    full.value = false;
    reporter.report({ unreadableAdded: 1, lastSyncedAt: 2000 });
    expect(publishes).toBe(2);
    expect(readReport(kv)).toEqual({
      lastSyncedAt: 2000,
      unreadable: 3,
      notices: ["unreadable"],
    });
  });
});
