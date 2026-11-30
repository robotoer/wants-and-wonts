#!/usr/bin/env node
/**
 * Checks production from outside (.github/workflows/prod-checks.yml): the site
 * loads, the API answers, a shared menu link opens in a real browser without an
 * error, and /v1/status matches .github/prod-expectations.json.
 *
 * Prints a JSON report ({down: [...], config: [...]}) and exits 0; the workflow
 * turns it into issues. Each failed check is retried once, 20 s later, so a
 * blip doesn't open an issue. The test menu holds only made-up text.
 *
 *   node scripts/prod-check.mjs [origin]          (default https://wantsandwonts.com)
 *   SKIP_BROWSER=1 node scripts/prod-check.mjs    (no Playwright)
 */

import { readFileSync } from "node:fs";
import { deflateSync } from "node:zlib";

const ORIGIN = (process.argv[2] ?? "https://wantsandwonts.com").replace(/\/$/, "");
const expected = JSON.parse(readFileSync(new URL("../.github/prod-expectations.json", import.meta.url), "utf8"));
delete expected["//"];

const TIMEOUT_MS = 20_000;
const get = async (path) => {
  const response = await fetch(ORIGIN + path, { signal: AbortSignal.timeout(TIMEOUT_MS), headers: { "user-agent": "wantsandwonts-prod-check" } });
  return { status: response.status, text: await response.text() };
};

// A link the way the app builds it: base64(deflate(JSON)) for the title and the menu.
const encode = (data) => deflateSync(Buffer.from(JSON.stringify(data))).toString("base64");
const TEST_MENU = { "Check group": [{ item: "Check item one", value: "must-have" }, { item: "Check item two" }] };
export const testMenuPath = () => `/menu?encoded=${encodeURIComponent(`${encode("Production check")}:${encode(TEST_MENU)}`)}`;

/** Where two settings objects differ, as "coach.keySet: expected true, got false". */
export const differences = (want, got, prefix = "") =>
  Object.entries(want).flatMap(([key, value]) => {
    const name = prefix + key;
    const actual = got?.[key];
    if (value !== null && typeof value === "object") return differences(value, actual, `${name}.`);
    return actual === value ? [] : [`${name}: expected ${JSON.stringify(value)}, got ${JSON.stringify(actual)}`];
  });

const checks = {
  down: {
    "The site loads": async () => {
      const { status, text } = await get("/");
      if (status !== 200) return `GET / answered ${status}`;
      if (!/<div id="root">/.test(text) || !/<script[^>]+type="module"/.test(text)) return "GET / is missing the app's root or script";
      return null;
    },
    "The API answers": async () => {
      const { status, text } = await get("/v1/health");
      return status === 200 && text.trim() === "ok" ? null : `GET /v1/health answered ${status}`;
    },
    "A shared menu link opens": async () => {
      if (process.env.SKIP_BROWSER) return null;
      const { chromium } = await import("@playwright/test");
      const browser = await chromium.launch();
      try {
        const page = await browser.newPage();
        const pageErrors = [];
        page.on("pageerror", (error) => pageErrors.push(error.name));
        await page.goto(ORIGIN + testMenuPath(), { timeout: TIMEOUT_MS });
        await page.getByText("Check item one").first().waitFor({ timeout: TIMEOUT_MS });
        // Errors the app itself caught and counted (analytics queues them even when GA isn't loaded).
        const appErrors = await page.evaluate(() =>
          (window.dataLayer ?? []).map((a) => Array.from(a)).filter((a) => a[0] === "event" && a[1] === "app_error").map((a) => a[2]?.error_type)
        );
        const all = [...pageErrors, ...appErrors];
        return all.length ? `the menu opened, with errors: ${[...new Set(all)].join(", ")}` : null;
      } finally {
        await browser.close();
      }
    },
  },
  config: {
    "Features are switched on as expected": async () => {
      const { status, text } = await get("/v1/status");
      if (status !== 200) return `GET /v1/status answered ${status}`;
      const diff = differences(expected, JSON.parse(text));
      return diff.length ? diff.join("; ") : null;
    },
    "Web push has its key": async () => {
      if (expected.webPush !== true) return null;
      const { status } = await get("/v1/push/key");
      return status === 200 ? null : `GET /v1/push/key answered ${status}`;
    },
  },
};

const run = async (check) => {
  try {
    return await check();
  } catch (error) {
    return `${error?.name ?? "Error"}: ${String(error?.message ?? error).slice(0, 200)}`;
  }
};

const main = async () => {
  const report = { origin: ORIGIN, at: new Date().toISOString(), down: [], config: [] };
  for (const [group, list] of Object.entries(checks)) {
    for (const [name, check] of Object.entries(list)) {
      let problem = await run(check);
      if (problem) {
        await new Promise((r) => setTimeout(r, 20_000));
        problem = await run(check);
      }
      if (problem) report[group].push(`${name}: ${problem}`);
    }
  }
  console.log(JSON.stringify(report, null, 2));
};

if (import.meta.url === `file://${process.argv[1]}`) await main();
