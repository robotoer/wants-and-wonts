import { test, expect, Page } from "@playwright/test";
import { deflate } from "pako";
import { useFullList } from "./helpers";

const encode = (data: unknown) => Buffer.from(deflate(JSON.stringify(data))).toString("base64");
const slug = (title: string, menu: object, person?: object) =>
  [encode(title), encode(menu), ...(person ? [encode(person)] : [])].join(":");

const ANA_MENU = {
  Communication: [
    { item: "Daily check-in messages", value: "must-have", note: "Texting is great" },
    { item: "Weekly relationship check-in", value: "like-to-have" },
    { item: "Sharing feelings openly", value: "soft-no" },
    { item: "Calling each other pet names", value: "off-limits" },
    { item: "Talking through conflict same day", value: "maybe" },
  ],
};

const BEN_MENU = {
  Communication: [
    { item: "Daily check-in messages", value: "must-have" },
    { item: "Weekly relationship check-in", value: "off-limits" },
    { item: "Sharing feelings openly", value: "must-have" },
    { item: "Calling each other pet names", value: "like-to-have" },
    { item: "Talking through conflict same day", value: "soft-no" },
  ],
};

const ANA = slug("Ana's menu", ANA_MENU, { name: "Ana" });
const BEN = slug("Ben's menu", BEN_MENU, { name: "Ben" });

/**
 * Evaluates WCAG AA contrast (AX-3) and WCAG 2.2 minimum target size (>= 24x24px)
 * on every visible, non-disabled element of the current page.
 */
async function auditContrastAndTargets(page: Page) {
  return page.evaluate(() => {
    const parseRgba = (str: string) => {
      const m = str && str.match(/rgba?\(([\d.]+),\s*([\d.]+),\s*([\d.]+)(?:,\s*([\d.]+))?\)/);
      if (!m) return null;
      return [Number(m[1]), Number(m[2]), Number(m[3]), m[4] === undefined ? 1 : Number(m[4])];
    };
    const blend = (fg: number[], bg: number[]) => {
      const a = fg[3] + bg[3] * (1 - fg[3]);
      if (a === 0) return [0, 0, 0, 0];
      return [
        (fg[0] * fg[3] + bg[0] * bg[3] * (1 - fg[3])) / a,
        (fg[1] * fg[3] + bg[1] * bg[3] * (1 - fg[3])) / a,
        (fg[2] * fg[3] + bg[2] * bg[3] * (1 - fg[3])) / a,
        a,
      ];
    };
    const lum = ([r, g, b]: number[]) => {
      const chan = (c: number) => {
        const s = c / 255;
        return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
      };
      return 0.2126 * chan(r) + 0.7152 * chan(g) + 0.0722 * chan(b);
    };
    const ratio = (c1: number[], c2: number[]) => {
      const l1 = lum(c1);
      const l2 = lum(c2);
      return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
    };
    const isVisible = (el: Element) => {
      const cs = getComputedStyle(el);
      if (cs.display === "none" || cs.visibility === "hidden" || Number(cs.opacity) === 0) return false;
      if (el.classList.contains("sr-only")) return false;
      const r = el.getBoundingClientRect();
      return r.width > 1 && r.height > 1;
    };
    const effectiveBg = (el: Element) => {
      const layers: number[][] = [];
      let cur: Element | null = el;
      while (cur && cur.nodeType === 1) {
        const bg = parseRgba(getComputedStyle(cur).backgroundColor);
        if (bg && bg[3] > 0) layers.push(bg);
        if (bg && bg[3] === 1) break;
        cur = cur.parentElement;
      }
      let out = [26, 28, 44, 1];
      for (let i = layers.length - 1; i >= 0; i--) {
        out = blend(layers[i], out);
      }
      return out;
    };
    const effectiveOpacity = (el: Element) => {
      let op = 1;
      let cur: Element | null = el;
      while (cur && cur.nodeType === 1) {
        op *= Number(getComputedStyle(cur).opacity || 1);
        cur = cur.parentElement;
      }
      return op;
    };

    const contrastFailures: string[] = [];
    for (const el of Array.from(document.querySelectorAll("*"))) {
      if (!isVisible(el)) continue;
      if (el.closest(":disabled")) continue;
      const directText = Array.from(el.childNodes)
        .filter((n) => n.nodeType === 3)
        .map((n) => n.textContent?.trim() ?? "")
        .join(" ")
        .trim();
      const inputEl = el as HTMLInputElement;
      const isControl =
        (el.tagName === "INPUT" || el.tagName === "SELECT" || el.tagName === "TEXTAREA") &&
        (inputEl.value || el.getAttribute("placeholder"));
      if (!directText && !isControl) continue;

      const cs = getComputedStyle(el);
      const fontSize = parseFloat(cs.fontSize);
      const bg = effectiveBg(el);
      let fg = parseRgba(cs.color);
      if (!directText && el.getAttribute("placeholder") && !inputEl.value) {
        fg = parseRgba(getComputedStyle(el, "::placeholder").color) || fg;
      }
      if (!fg) continue;
      const compositedFg = blend([fg[0], fg[1], fg[2], fg[3] * effectiveOpacity(el)], bg);
      const cr = ratio(compositedFg, bg);
      const bold = Number(cs.fontWeight) >= 700;
      const threshold = fontSize >= 24 || (fontSize >= 18.66 && bold) ? 3.0 : 4.5;
      if (cr < threshold) {
        contrastFailures.push(
          `<${el.tagName.toLowerCase()} class="${el.className}"> ${cr.toFixed(2)}:1 < ${threshold}:1 (${(directText || inputEl.placeholder || "").slice(0, 30)})`
        );
      }
    }

    const tinyTargets: string[] = [];
    const controls = Array.from(document.querySelectorAll("button, a[href], input, select, textarea, summary"));
    for (const el of controls) {
      if (!isVisible(el)) continue;
      if (el.closest(":disabled")) continue;
      const cs = getComputedStyle(el);
      if (el.tagName === "A" && cs.display === "inline") continue;
      const r = el.getBoundingClientRect();
      if (r.width < 24 || r.height < 24) {
        const label = el.closest("label");
        if (label) {
          const lr = label.getBoundingClientRect();
          if (lr.width >= 24 && lr.height >= 24) continue;
        }
        tinyTargets.push(`<${el.tagName.toLowerCase()} class="${el.className}"> ${Math.round(r.width)}x${Math.round(r.height)}px`);
      }
    }

    return { contrastFailures, tinyTargets };
  });
}

test.describe("Accessibility and visual presentation (AX-3, AX-6, SV-18)", () => {
  test("mobile hamburger lines are visible with full height (AX-6)", async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 667 });
    await page.goto("/");
    const lines = page.locator("button.hamburger .hamburger-line");
    await expect(lines).toHaveCount(3);
    for (const line of await lines.all()) {
      const box = await line.boundingBox();
      expect(box).not.toBeNull();
      expect(box!.height).toBeGreaterThanOrEqual(3);
      expect(box!.width).toBeGreaterThanOrEqual(16);
    }
  });

  test("Soft No renders with its orange swatch and aligned comparison cell everywhere (SV-18, AX-3)", async ({ page }) => {
    const softNoColor = "rgb(239, 125, 87)";

    await page.goto("/");
    const landingSwatch = page.locator(".landing-swatch.soft-no");
    await expect(landingSwatch).toHaveCSS("background-color", softNoColor);

    await useFullList(page.context());
    await page.goto(`/menu?encoded=${encodeURIComponent(ANA)}`);
    const editorSelect = page.locator(".menu-item select.soft-no").first();
    await expect(editorSelect).toHaveCSS("background-color", softNoColor);

    await page.goto(`/compare?encoded=${encodeURIComponent(ANA)}&encoded=${encodeURIComponent(BEN)}`);
    const keySwatch = page.locator(".compare-key-swatch.soft-no");
    await expect(keySwatch).toHaveCSS("background-color", softNoColor);

    const gridSoftNo = page.locator(".menu-item-compare .soft-no").first();
    const gridMustHave = page.locator(".menu-item-compare .must-have").first();
    await expect(gridSoftNo).toHaveCSS("background-color", softNoColor);
    const softBox = await gridSoftNo.boundingBox();
    const mustBox = await gridMustHave.boundingBox();
    expect(Math.round(softBox!.width)).toBe(Math.round(mustBox!.width));
    expect(Math.round(softBox!.height)).toBe(Math.round(mustBox!.height));
  });

  for (const viewport of [
    { name: "desktop", width: 1280, height: 800 },
    { name: "mobile", width: 375, height: 812 },
  ]) {
    test(`meets WCAG AA contrast and >= 24px target size across primary views on ${viewport.name} (AX-3)`, async ({ page }) => {
      await page.setViewportSize({ width: viewport.width, height: viewport.height });
      await useFullList(page.context());
      const routes = [
        "/",
        "/menu",
        `/menu?encoded=${encodeURIComponent(ANA)}`,
        "/compare",
        `/compare?encoded=${encodeURIComponent(ANA)}&encoded=${encodeURIComponent(BEN)}`,
        `/discuss?encoded=${encodeURIComponent(ANA)}&encoded=${encodeURIComponent(BEN)}`,
        "/library",
        "/support",
        "/beyond-the-relationship-escalator/",
      ];

      for (const route of routes) {
        await page.goto(route);
        await page.waitForLoadState("networkidle");
        await page.evaluate(() => document.fonts.ready);
        const { contrastFailures, tinyTargets } = await auditContrastAndTargets(page);
        expect(contrastFailures, `Contrast failures on ${route} (${viewport.name})`).toEqual([]);
        expect(tinyTargets, `Tiny targets (<24px) on ${route} (${viewport.name})`).toEqual([]);
      }

      // Also check the active single-topic view in Discuss (including progress dots).
      await page.goto(`/discuss?encoded=${encodeURIComponent(ANA)}&encoded=${encodeURIComponent(BEN)}`);
      await page.getByRole("button", { name: "▶ Start" }).click();
      await expect(page.locator(".discuss-card")).toBeVisible();
      const topicAudit = await auditContrastAndTargets(page);
      expect(topicAudit.contrastFailures, `Contrast failures on discuss topic (${viewport.name})`).toEqual([]);
      expect(topicAudit.tinyTargets, `Tiny targets (<24px) on discuss topic (${viewport.name})`).toEqual([]);
    });
  }
});
