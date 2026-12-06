import { test, expect, devices } from "@playwright/test";

// One question at a time (spec ED-24).
test.describe("One question at a time (ED-24)", () => {
  test("on a phone: answer each item in turn, add one at the end of a group, and see it all in the list", async ({ browser, baseURL }) => {
    const phone = await browser.newContext({ ...devices["iPhone 13"], baseURL });
    const page = await phone.newPage();
    await page.goto("/menu");
    await page.getByRole("button", { name: /Early Dating/ }).click();
    const quiz = page.getByRole("region", { name: "One question at a time" });
    await expect(quiz).toBeVisible();
    const question = quiz.getByRole("heading", { level: 2 });
    const first = (await question.textContent())!;

    // Every answer fits on screen without scrolling.
    await expect(quiz.getByRole("button", { name: /Off limits/ })).toBeInViewport();
    await quiz.getByRole("button", { name: /Must have/ }).tap();
    await expect(question).not.toHaveText(first);
    await expect(quiz.getByText(/^1 of \d+ answered$/)).toBeVisible();

    // Skip to the end of the first group, then add an item, which is asked next.
    while (!(await question.textContent())!.startsWith("Anything else")) {
      await quiz.getByRole("button", { name: /Skip ▶|Next ▶/ }).tap();
    }
    await quiz.getByRole("textbox", { name: /New item/ }).fill("Cooking together on Sundays");
    await quiz.getByRole("button", { name: "Add", exact: true }).tap();
    await expect(question).toHaveText("Cooking together on Sundays");
    await quiz.getByRole("button", { name: /Like to have/ }).tap();
    await expect(question).toHaveText(/^Anything else/);
    expect(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)).toBe(false);

    // The full list has the same answers and the new item.
    await page.getByRole("button", { name: "Full list", exact: true }).tap();
    await expect(page.getByRole("combobox", { name: `Preference for ${first}` })).toHaveValue("must-have");
    await expect(page.getByRole("combobox", { name: "Preference for Cooking together on Sundays" })).toHaveValue("like-to-have");
    await phone.close();
  });

  test("on a wider screen the full list comes first, with one at a time a click away", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto("/menu?template=early-dating");
    await expect(page.locator(".menu-item").first()).toBeVisible();
    await expect(page.getByRole("button", { name: "Full list" })).toHaveAttribute("aria-pressed", "true");
    await page.getByRole("button", { name: "One at a time" }).click();
    await expect(page.getByRole("region", { name: "One question at a time" })).toBeVisible();
    // The choice is remembered.
    await page.reload();
    await expect(page.getByRole("region", { name: "One question at a time" })).toBeVisible();
  });
});
