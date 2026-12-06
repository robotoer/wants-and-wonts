import { beforeEach, describe, expect, it, vi } from "vitest";
import { runDailyPurge } from "../src/cron";
import { DAY_MS, type Env } from "../src/env";
import { handleRequest } from "../src/index";
import { call, env, unsigned } from "./helpers";

const SECRET = "Zqx private words";

describe("GET /v1/status", () => {
  it("says which features are switched on, as true/false only, cached for a minute", async () => {
    const response = await unsigned("GET", "/v1/status");
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("public, max-age=60");
    // The test Worker has fake Stripe secrets and nothing else.
    expect(await response.json()).toEqual({
      coach: { enabled: false, keySet: false },
      webPush: false,
      fcm: false,
      billing: { keySet: true, webhookSet: true, mode: "test" },
      metrics: false,
    });
  });

  it("never includes a secret's value", async () => {
    const withAll = {
      ...env,
      COACH_ENABLED: "true",
      OPENROUTER_API_KEY: "sk-or-v1-zqxsecret",
      STRIPE_SECRET_KEY: "rk_live_zqxsecret",
      METRICS: { writeDataPoint: () => {} },
    } as unknown as Env;
    const response = await handleRequest(new Request("https://sync.test/v1/status"), withAll);
    const body = await response.text();
    expect(JSON.parse(body)).toMatchObject({ coach: { enabled: true, keySet: true }, billing: { mode: "live" }, metrics: true });
    expect(body).not.toContain("zqxsecret");
  });
});

describe("request counters (Analytics Engine)", () => {
  it("writes one point per request: route pattern, status, code, colo, never the path's ids or a body", async () => {
    const points: AnalyticsEngineDataPoint[] = [];
    const counted = { ...env, METRICS: { writeDataPoint: (p: AnalyticsEngineDataPoint) => points.push(p) } } as unknown as Env;
    await handleRequest(new Request("https://sync.test/v1/health"), counted);
    await handleRequest(new Request("https://sync.test/v1/pair/Zqxsecretpairingid00"), counted);
    await handleRequest(
      new Request("https://sync.test/v1/feedback", { method: "POST", body: JSON.stringify({ kind: "idea", message: SECRET }), headers: { "content-type": "text/plain" } }),
      counted
    );
    expect(points).toHaveLength(3);
    expect(points[0]).toMatchObject({ indexes: ["GET /v1/health"], blobs: ["GET /v1/health", "", expect.any(String), ""] });
    expect(points[0]?.doubles?.[0]).toBe(200);
    expect(points[1]?.blobs?.[0]).toBe("GET /v1/pair/:id");
    expect(points[2]).toMatchObject({ blobs: ["POST /v1/feedback", "unsupported_media_type", expect.any(String), ""] });
    expect(points[2]?.doubles?.[0]).toBe(415);
    const all = JSON.stringify(points);
    expect(all).not.toContain("Zqx");
  });

  it("a broken counter never breaks the request", async () => {
    const broken = { ...env, METRICS: { writeDataPoint: () => { throw new Error("down"); } } } as unknown as Env;
    expect((await handleRequest(new Request("https://sync.test/v1/health"), broken)).status).toBe(200);
  });
});

describe("PR-5: GET /v1/visitor", () => {
  const visit = (asn?: number, counted: Env = env) =>
    handleRequest(new Request("https://sync.test/v1/visitor", asn === undefined ? {} : { cf: { asn, colo: "SJC" } }), counted);

  it("says datacenter for cloud and hosting networks, consumer otherwise, never cached", async () => {
    for (const asn of [16509, 8075, 396982, 14061]) {
      const response = await visit(asn);
      expect(response.status).toBe(200);
      expect(response.headers.get("cache-control")).toBe("no-store");
      expect(await response.json()).toEqual({ network: "datacenter" });
    }
    // A home ISP, Apple's Private Relay (Akamai), Cloudflare WARP, Fastly, and no ASN at all.
    for (const asn of [7922, 36183, 13335, 54113, undefined]) {
      expect(await (await visit(asn)).json()).toEqual({ network: "consumer" });
    }
  });

  it("returns only the class: no address, ASN or network name", async () => {
    const response = await handleRequest(
      new Request("https://sync.test/v1/visitor", {
        headers: { "cf-connecting-ip": "203.0.113.9" },
        cf: { asn: 16509, asOrganization: "Zqx Hosting", colo: "SJC" },
      }),
      env
    );
    const body = await response.text();
    expect(JSON.parse(body)).toEqual({ network: "datacenter" });
    for (const value of ["203.0.113.9", "16509", "Zqx"]) expect(body).not.toContain(value);
  });

  it("counts visitor checks by network class, and nothing about the visitor", async () => {
    const points: AnalyticsEngineDataPoint[] = [];
    const counted = { ...env, METRICS: { writeDataPoint: (p: AnalyticsEngineDataPoint) => points.push(p) } } as unknown as Env;
    await visit(16509, counted);
    await visit(7922, counted);
    expect(points.map((p) => p.blobs)).toEqual([
      ["GET /v1/visitor", "", "SJC", "datacenter"],
      ["GET /v1/visitor", "", "SJC", "consumer"],
    ]);
    expect(JSON.stringify(points)).not.toContain("16509");
  });

  it("only answers GET", async () => {
    const response = await handleRequest(new Request("https://sync.test/v1/visitor", { method: "POST" }), env);
    expect(response.status).toBe(405);
  });
});

describe("POST /v1/feedback", () => {
  const url = "https://sync.test/v1/feedback";
  const submit = (data: unknown, headers: Record<string, string> = {}) =>
    call(new Request(url, { method: "POST", body: JSON.stringify(data), headers: { "content-type": "application/json", ...headers } }));
  const rows = async () => (await env.DB.prepare("SELECT * FROM feedback ORDER BY id").all()).results;

  beforeEach(async () => {
    await env.DB.prepare("DELETE FROM feedback").run();
  });

  it("stores what the person typed and the fixed facts, nothing else", async () => {
    const response = await submit(
      { kind: "problem", message: "  The compare page froze  ", page: "/compare", version: "a1b2c3d", browser: "safari", errorType: "TypeError" },
      { origin: "https://sync.test", "sec-fetch-site": "same-origin", "cf-connecting-ip": "198.51.100.60" }
    );
    expect(response.status).toBe(204);
    expect(await rows()).toEqual([
      {
        id: expect.any(Number),
        kind: "problem",
        message: "The compare page froze",
        page: "/compare",
        version: "a1b2c3d",
        browser: "safari",
        error_type: "TypeError",
        created_at: expect.any(Number),
      },
    ]);
    // Only the message is required.
    expect((await submit({ kind: "idea", message: "More templates" })).status).toBe(204);
    // There's no way to read reports over HTTP.
    expect((await call(new Request(url))).status).toBe(405);
  });

  it("refuses anything that could carry a menu or identify someone, before saving", async () => {
    for (const [i, data] of [
      { kind: "problem", message: "   " },
      { kind: "bug", message: "x" },
      { kind: "problem", message: "x".repeat(2001) },
      { kind: "problem", message: "\0" },
      { kind: "problem", message: "x", page: "/menu?encoded=abc" },
      { kind: "problem", message: "x", page: "/talk#c=abc" },
      { kind: "problem", message: "x", browser: "Mozilla/5.0 (iPhone)" },
      { kind: "problem", message: "x", errorType: "Cannot read 'Kissing'" },
      { kind: "problem", message: "x", version: "x".repeat(41) },
      { kind: "problem", message: "x", menu: { Romance: [] } },
      { kind: "problem", message: "x", accountId: "abc" },
    ].entries()) {
      const headers = { "cf-connecting-ip": `198.51.100.${100 + i}` };
      expect((await submit(data, headers)).status, JSON.stringify(data)).toBe(400);
    }
    expect(await rows()).toEqual([]);
  });

  it("only takes reports from the app itself, as JSON", async () => {
    const data = { kind: "idea", message: "x" };
    expect((await submit(data, { "content-type": "text/plain", "cf-connecting-ip": "198.51.100.90" })).status).toBe(415);
    expect((await submit(data, { origin: "https://elsewhere.example", "sec-fetch-site": "cross-site" })).status).toBe(403);
    expect((await submit(data, { origin: "https://elsewhere.example" })).status).toBe(403);
    expect(await rows()).toEqual([]);
  });

  it("is limited per IP, and keeps messages and addresses out of logs", async () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    try {
      const headers = { "cf-connecting-ip": "198.51.100.61" };
      for (let i = 0; i < 10; i++) expect((await submit({ kind: "idea", message: SECRET }, headers)).status).toBe(204);
      expect((await submit({ kind: "idea", message: SECRET }, headers)).status).toBe(429);
      const logText = log.mock.calls.flat().join(" ");
      expect(logText).not.toContain(SECRET);
      expect(logText).not.toContain("198.51.100.61");
    } finally {
      log.mockRestore();
    }
  });

  it("is deleted after 90 days", async () => {
    const now = Date.UTC(2026, 11, 1);
    const insert = env.DB.prepare("INSERT INTO feedback (kind, message, created_at) VALUES ('idea', ?, ?)");
    await env.DB.batch([insert.bind("old", now - 90 * DAY_MS), insert.bind("recent", now - 89 * DAY_MS)]);
    expect((await runDailyPurge(env, now)).feedback).toBe(1);
    expect((await rows()).map((r) => r.message)).toEqual(["recent"]);
  });
});
