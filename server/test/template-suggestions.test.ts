import { beforeEach, describe, expect, it, vi } from "vitest";
import { runDailyPurge } from "../src/cron";
import { DAY_MS } from "../src/env";
import { call, env } from "./helpers";

const url = "https://sync.test/v1/template-suggestions";

const submit = (data: unknown, headers: Record<string, string> = {}) =>
  call(new Request(url, {
    method: "POST",
    body: JSON.stringify(data),
    headers: { "content-type": "application/json", ...headers },
  }));

const suggestions = async () =>
  (await env.DB.prepare("SELECT * FROM template_suggestions ORDER BY id").all()).results;

describe("template suggestions", () => {
  beforeEach(async () => {
    await env.DB.prepare("DELETE FROM template_suggestions").run();
  });

  it("stores just the deliberately entered prompt and keeps the queue private", async () => {
    const response = await submit({ prompt: "  How do we handle a change in plans?  " }, {
      "content-type": "application/json; charset=utf-8",
      "origin": "https://sync.test",
      "sec-fetch-site": "same-origin",
      "cf-connecting-ip": "198.51.100.50",
    });
    expect(response.status).toBe(204);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.text()).toBe("");
    expect(await suggestions()).toEqual([{
      id: expect.any(Number), prompt: "How do we handle a change in plans?", created_at: expect.any(Number),
    }]);

    const list = await call(new Request(url));
    expect(list.status).toBe(405);
    expect(list.headers.get("allow")).toBe("POST");
    expect(await list.json()).toEqual({ error: "method_not_allowed" });
  });

  it("refuses blank, oversized, and extra fields before saving anything", async () => {
    for (const data of [
      { prompt: "   " },
      { prompt: 3 },
      { prompt: "\0secret" },
      { prompt: "q".repeat(301) },
      { prompt: "Example prompt", menu: { answers: ["personal content"] } },
      { prompt: "Example prompt", accountId: "account" },
    ]) {
      expect((await submit(data)).status).toBe(400);
    }
    expect((await submit({ prompt: "q".repeat(2048) })).status).toBe(413);
    expect(await suggestions()).toEqual([]);
  });

  it("rejects form posts and cross-origin browser submissions", async () => {
    const data = { prompt: "How should we make plans?" };
    expect((await submit(data, { "content-type": "text/plain" })).status).toBe(415);
    expect((await submit(data, { origin: "https://elsewhere.example", "sec-fetch-site": "cross-site" })).status).toBe(403);
    expect((await submit(data, { origin: "https://sub.sync.test", "sec-fetch-site": "same-site" })).status).toBe(403);
    expect((await submit(data, { origin: "https://elsewhere.example" })).status).toBe(403);
    expect((await call(new Request(url, { method: "OPTIONS" }))).headers.has("access-control-allow-origin")).toBe(false);
    expect(await suggestions()).toEqual([]);
  });

  it("limits suggestions per IP and keeps prompts and addresses out of logs", async () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    try {
      const prompt = "How do we split time with other people?";
      const address = "198.51.100.51";
      const headers = { "cf-connecting-ip": address };
      for (let i = 0; i < 10; i++) expect((await submit({ prompt }, headers)).status).toBe(204);
      const refused = await submit({ prompt }, headers);
      expect(refused.status).toBe(429);
      expect(refused.headers.get("retry-after")).toBe("60");
      expect(await suggestions()).toHaveLength(10);
      const logText = log.mock.calls.flat().join(" ");
      expect(logText).toContain("rate_limited");
      expect(logText).not.toContain(prompt);
      expect(logText).not.toContain(address);
    } finally {
      log.mockRestore();
    }
  });

  it("purges suggestions once they are 30 days old", async () => {
    const now = Date.UTC(2026, 10, 28);
    const insert = env.DB.prepare("INSERT INTO template_suggestions (prompt, created_at) VALUES (?, ?)");
    await env.DB.batch([
      insert.bind("Old suggestion", now - 30 * DAY_MS),
      insert.bind("Recent suggestion", now - 29 * DAY_MS),
    ]);

    expect((await runDailyPurge(env, now)).templateSuggestions).toBe(1);
    expect(await suggestions()).toEqual([{
      id: expect.any(Number), prompt: "Recent suggestion", created_at: now - 29 * DAY_MS,
    }]);
  });
});
