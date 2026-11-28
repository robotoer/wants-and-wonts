import { expect, test } from "@playwright/test";

const gift = Buffer.alloc(32, 119).toString("base64url");

test("SY-94: a gift starts Sync without checkout and retries with the same account", async ({ page }) => {
  const claims: { account: string | undefined; token: unknown }[] = [];
  const checkoutRequests: string[] = [];
  let granted = false;

  await page.route(/\/v1\//, async (route) => {
    const request = route.request();
    const { pathname } = new URL(request.url());
    if (pathname === "/v1/gift/redeem") {
      const account = request.headers().authorization?.match(/\baccount=([A-Za-z0-9_-]+)/)?.[1];
      claims.push({ account, token: request.postDataJSON().token });
      if (claims.length === 1) return route.abort("failed");
      granted = true;
      return route.fulfill({ status: 204 });
    }
    if (pathname === "/v1/account") {
      return route.fulfill({
        json: {
          status: granted ? "lifetime" : "none",
          plan: null,
          readOnly: !granted,
          limits: { menus: 500, menuBytes: 65536, totalBytes: 4194304 },
          usage: { menus: 0, bytes: 0 },
        },
      });
    }
    if (pathname === "/v1/menus") return route.fulfill({ json: { menus: [], next: 0, more: false } });
    if (pathname === "/v1/checkout") checkoutRequests.push(request.url());
    return route.fulfill({ status: 404, json: { error: "not_found" } });
  });

  await page.goto(`/gift#${gift}`);
  const claim = page.getByRole("button", { name: "Claim lifetime access" });
  await expect(page.getByRole("heading", { name: "Claim your supporter gift" })).toBeVisible();
  await expect(page).toHaveURL(/\/gift$/);
  expect(claims).toHaveLength(0);

  await claim.click();
  await expect(page.getByRole("alert")).toBeVisible();
  await claim.click();

  await expect(page.getByRole("heading", { name: "You’re a lifetime supporter" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Open Sync settings" })).toHaveAttribute("href", "/sync");
  await expect(page.getByRole("link", { name: "Supporter", exact: true })).toBeVisible();
  expect(claims).toHaveLength(2);
  expect(claims[0].account).toMatch(/^[A-Za-z0-9_-]{22}$/);
  expect(claims.map((request) => request.account)).toEqual([claims[0].account, claims[0].account]);
  expect(claims.map((request) => request.token)).toEqual([gift, gift]);
  expect(checkoutRequests).toHaveLength(0);

  const persisted = await page.evaluate(() => ({
    browserStorage: [JSON.stringify(localStorage), JSON.stringify(sessionStorage)].join("\n"),
    analytics: JSON.stringify((window as Window & { dataLayer?: unknown[] }).dataLayer),
  }));
  expect(persisted.browserStorage).not.toContain(gift);
  expect(persisted.analytics).not.toContain(gift);

  await page.getByRole("link", { name: "Open Sync settings" }).click();
  await expect(page.getByText("You're a lifetime supporter. Thank you!")).toBeVisible();
  await expect(page.getByRole("button", { name: "Show my sync code" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Manage subscription" })).toHaveCount(0);
});

test("SY-94: reopening a gift in the same tab removes its private fragment", async ({ page }) => {
  await page.goto("/gift");
  await expect(page.getByText("Open the original gift link from the sender.", { exact: false })).toBeVisible();
  await page.evaluate((token) => {
    location.hash = token;
  }, gift);
  await expect(page.getByRole("button", { name: "Claim lifetime access" })).toBeEnabled();
  await expect(page).toHaveURL(/\/gift$/);
});
