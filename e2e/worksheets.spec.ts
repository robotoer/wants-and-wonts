import { expect, test } from "@playwright/test";

const worksheetPath = "/polyamory-agreements-worksheet/";
const therapistPath = "/for-therapists/";
const templatePath = "/menu?template=polyamory-agreements";
const templateTitle = "Polyamory & Open Agreements";

test("the homepage leads to both public resources and clinicians can open the worksheet", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator(`a[href="${worksheetPath}"]`)).toBeVisible();
  await page.locator(`a[href="${therapistPath}"]`).click();
  await expect(page).toHaveURL(new RegExp(`${therapistPath}$`));
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("A relationship menu to share with clients");
  await page.getByRole("link", { name: "Open the client worksheet", exact: true }).click();

  await expect(page).toHaveURL(new RegExp(`${worksheetPath}$`));
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Polyamory agreement template: examples by topic");
  // The examples are the template's own items, in its seven groups.
  const examples = page.locator("section").filter({
    has: page.getByRole("heading", { name: "Polyamory agreement examples by topic" }),
  });
  await expect(examples.locator("h3")).toHaveCount(7);
  await expect(examples.locator("ul > li")).toHaveCount(36);
  const example = page.getByRole("table", { name: "Fictional answers from Jules and Sam" });
  await expect(example.getByRole("columnheader", { name: "Jules" })).toBeVisible();
  await expect(example.getByRole("columnheader", { name: "Sam" })).toBeVisible();
});

test("the worksheet starts a blank built-in template and preserves an existing answered copy", async ({ page }) => {
  await page.goto(worksheetPath);
  const openTemplate = page.getByRole("link", { name: "Open the agreement template", exact: true }).first();
  await expect(openTemplate).toHaveAttribute("href", templatePath);
  await openTemplate.click();

  const title = page.locator("input.menu-title");
  const answers = page.locator(".menu-item select");
  await expect(title).toHaveValue(templateTitle);
  await expect(page.locator(".menu-item-input").first()).toHaveValue("Kitchen-table style closeness");
  await expect(answers.first()).toHaveValue("");
  expect(await answers.evaluateAll((elements) => elements.every((element) => !(element as HTMLSelectElement).value))).toBe(true);

  const events = await page.evaluate(() =>
    ((window as unknown as { dataLayer?: IArguments[] }).dataLayer ?? [])
      .map((args) => Array.from(args))
      .filter(([command]) => command === "event")
      .map(([, name, params]) => ({ name, params }))
  );
  expect(events).toContainEqual({ name: "template_chosen", params: { template_id: "polyamory-agreements" } });
  expect(events.map(({ name }) => name)).not.toContain("shared_link_opened");

  await answers.first().selectOption("maybe");
  await expect(page.locator(".save-status")).toHaveText("Saved");
  await page.goto(worksheetPath);
  await openTemplate.click();
  await expect(title).toHaveValue(`${templateTitle} (2)`);
  await expect(answers.first()).toHaveValue("");

  await page.getByRole("link", { name: "Library", exact: true }).click();
  const original = page.locator(".menu-tile-wrapper").filter({
    has: page.getByRole("heading", { name: templateTitle, exact: true }),
  });
  await original.getByRole("link", { name: "View", exact: true }).click();
  await expect(title).toHaveValue(templateTitle);
  await expect(answers.first()).toHaveValue("maybe");
});

test("the worksheet offers a way back when browser storage is blocked", async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, "localStorage", {
      get() {
        throw new DOMException("Storage blocked", "SecurityError");
      },
    });
  });
  await page.goto(worksheetPath);
  await page.getByRole("link", { name: "Open the agreement template", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("Check that this site can use browser storage");
  await page.getByRole("link", { name: "Browse menu templates", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Pick a starting point" })).toBeVisible();
});

test("the relationship menu guide explains it, and every template link opens that template", async ({ page }) => {
  await page.goto("/");
  await page.locator('a[href="/relationship-menu/"]').first().click();
  await expect(page).toHaveURL(/\/relationship-menu\/$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Relationship menu: a free template and examples");
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", "https://wantsandwonts.com/relationship-menu/");

  const templates = page.locator("section").filter({ has: page.getByRole("heading", { name: "Free relationship menu templates" }) });
  const links = templates.getByRole("link");
  await expect(links).toHaveCount(9);
  const hrefs = await links.evaluateAll((els) => els.map((a) => a.getAttribute("href")));
  for (const href of hrefs) expect(href).toMatch(/^\/menu\?template=[a-z-]+$/);

  await templates.getByRole("link", { name: "Early dating" }).click();
  await expect(page).toHaveURL(/\/menu/);
  await expect(page.locator(".menu-item").first()).toBeVisible();
});

for (const guide of [
  {
    path: "/relationship-anarchy-smorgasbord/",
    heading: "Relationship anarchy smorgasbord: fill it in, then compare",
    start: "Fill in the smorgasbord",
  },
  {
    path: "/non-escalator-relationship/",
    heading: "Non-escalator relationship menu: choose each step of the relationship escalator",
    start: "Start a non-escalator menu",
  },
  {
    path: "/beyond-the-relationship-escalator/",
    heading: "Beyond the relationship escalator: why saying it out loud makes relationships stronger",
    start: "Try the Off the Escalator menu",
  },
  {
    path: "/define-the-relationship/",
    heading: "Define the relationship: what to talk about, and a list to compare first",
    start: "Start a DTR menu",
  },
  {
    path: "/relationship-boundaries-list/",
    heading: "Relationship boundaries list: examples, and a template to compare",
    start: "Start a boundaries list",
  },
  {
    path: "/relationship-check-in-questions/",
    heading: "Relationship check-in questions, and a menu to revisit",
    start: "Start a relationship menu",
  },
  {
    path: "/friendship-menu/",
    heading: "Friendship menu: a relationship menu for friends and queerplatonic partners",
    start: "Start a friendship menu",
  },
  {
    path: "/printable-relationship-menu/",
    heading: "Printable relationship menu: a free PDF template to fill in by hand",
    start: "Fill it in online",
  },
]) {
  test(`the ${guide.path} guide is linked from the relationship menu guide and opens its template`, async ({ page }) => {
    await page.goto("/relationship-menu/");
    await page.locator("main").locator(`a[href="${guide.path}"]`).first().click();
    await expect(page).toHaveURL(new RegExp(`${guide.path}$`));
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(guide.heading);
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", `https://wantsandwonts.com${guide.path}`);

    await page.getByRole("link", { name: guide.start, exact: true }).click();
    await expect(page).toHaveURL(/\/menu/);
    await expect(page.locator(".menu-item").first()).toBeVisible();
  });
}

test("the beyond-the-relationship-escalator essay renders its article, comparison example, and citations", async ({
  page,
}) => {
  await page.goto("/beyond-the-relationship-escalator/");
  await expect(page.locator("article.resource-article")).toBeVisible();
  await expect(page.getByRole("table", { name: "Fictional answers from Ren and Casey, two years in" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Writings and research behind this piece" })).toBeVisible();
});

test("the printable relationship menu prints only the menu, from its own button", async ({ page }) => {
  await page.addInitScript(() => {
    (window as unknown as { printed: number }).printed = 0;
    window.print = () => {
      (window as unknown as { printed: number }).printed += 1;
    };
  });
  await page.goto("/printable-relationship-menu/");
  const sheet = page.locator(".print-sheet");
  // Six groups of the template's 30 items, then empty rows for your own.
  await expect(sheet.getByRole("table")).toHaveCount(7);
  await expect(sheet.locator('tbody th[scope="row"]')).toHaveCount(30);

  const print = page.getByRole("button", { name: "Print this menu", exact: true });
  await print.click();
  expect(await page.evaluate(() => (window as unknown as { printed: number }).printed)).toBe(1);

  await page.emulateMedia({ media: "print" });
  await expect(sheet).toBeVisible();
  await expect(page.locator(".resource-nav")).toBeHidden();
  await expect(page.locator(".resource-footer")).toBeHidden();
  await expect(page.getByRole("heading", { level: 1 })).toBeHidden();
  await expect(print).toBeHidden();
  await expect(page.getByRole("link", { name: "Open this menu online", exact: true })).toBeHidden();
});

for (const guide of ["/printable-relationship-menu/", "/relationship-anarchy-smorgasbord/", worksheetPath]) {
  test(`NV-5: the ${guide} guide offers a PDF to download`, async ({ page }) => {
    await page.goto(guide);
    const href = await page.getByRole("link", { name: "Download the PDF", exact: true }).getAttribute("href");
    expect(href).toMatch(/^\/pdf\/[a-z-]+\.pdf$/);
    const response = await page.request.get(href!);
    expect(response.status()).toBe(200);
    expect(response.headers()["content-type"]).toContain("application/pdf");
    expect((await response.body()).subarray(0, 5).toString()).toBe("%PDF-");
  });
}

test.describe("without JavaScript", () => {
  test.use({ javaScriptEnabled: false });

  test("the printable relationship menu shows the whole menu, and no print button that would do nothing", async ({
    page,
  }) => {
    await page.goto("/printable-relationship-menu/");
    await expect(page.locator(".print-sheet").getByRole("table")).toHaveCount(7);
    await expect(page.getByRole("button", { name: "Print this menu", exact: true })).toBeHidden();
  });
});
