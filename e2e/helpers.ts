import { BrowserContext, Page } from '@playwright/test';

export type ShareValues = {
  menuLink: string;
  menuSlug: string;
  templateLink: string;
  templateSlug: string;
};

/**
 * Opens the blank menu editor when `/menu` is showing the template picker (NV-3).
 */
export async function startBlankMenu(page: Page): Promise<void> {
  const blank = page.locator('.template-card-blank');
  const title = page.locator('input.menu-title');
  await blank.or(title).first().waitFor({ state: 'visible', timeout: 15000 });
  if (await blank.isVisible()) {
    await blank.click();
    await title.waitFor({ state: 'visible', timeout: 15000 });
  }
}

/**
 * Opens the menu page's Share dialog, reads its four values by label, and closes it
 * again (the dialog is modal, so it would otherwise block later clicks).
 */
export async function getShareValues(page: Page): Promise<ShareValues> {
  await page.getByRole('button', { name: 'Share', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: /^Share / });
  await dialog.waitFor({ state: 'visible', timeout: 10000 });
  const read = (name: string) =>
    dialog.getByRole('textbox', { name, exact: true, includeHidden: true }).inputValue();
  const values = {
    menuLink: await read('Menu link'),
    menuSlug: await read('Menu slug'),
    templateLink: await read('Template link'),
    templateSlug: await read('Template slug'),
  };
  await dialog.getByRole('button', { name: 'Close share dialog' }).click();
  await dialog.waitFor({ state: 'hidden' });
  return values;
}

/**
 * Starts the menu editor in the full list (ED-24) in this browser context. Phones
 * otherwise start with one question at a time; tests about editing the list on a
 * phone choose the list, as a person would.
 */
export const useFullList = (context: BrowserContext) =>
  context.addInitScript(() => {
    try {
      localStorage.setItem("menu-entry-mode", "list");
    } catch {
      // Storage blocked in this test: the default applies.
    }
  });
