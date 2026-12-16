import { describe, expect, it } from "vitest";
import { createAsyncQueue } from "./async-queue";

describe("createAsyncQueue", () => {
  it("runs tasks sequentially in FIFO order", async () => {
    const enqueue = createAsyncQueue();
    const events: string[] = [];
    let releaseFirst!: () => void;

    const first = enqueue(
      () =>
        new Promise<string>((resolve) => {
          events.push("start-1");
          releaseFirst = () => {
            events.push("end-1");
            resolve("one");
          };
        })
    );
    const second = enqueue(async () => {
      events.push("start-2");
      return "two";
    });

    await Promise.resolve();
    expect(events).toEqual(["start-1"]);

    releaseFirst();
    await expect(first).resolves.toBe("one");
    await expect(second).resolves.toBe("two");
    expect(events).toEqual(["start-1", "end-1", "start-2"]);
  });

  it("keeps running later tasks after an earlier rejection", async () => {
    const enqueue = createAsyncQueue();
    const failed = enqueue(async () => {
      throw new Error("boom");
    });
    const next = enqueue(async () => "ok");

    await expect(failed).rejects.toThrow("boom");
    await expect(next).resolves.toBe("ok");
  });
});
