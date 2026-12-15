/**
 * The site's guide pages: plain HTML pages, one folder each at the root, built
 * alongside the app (vite.config.mts) and listed in public/sitemap.xml. Each runs
 * src/guide-entry.ts, so a visit that lands on one from a search is counted with
 * its source (PR-6). guides.test.ts checks that every list agrees.
 */
export const GUIDE_PAGES = [
  "/relationship-menu/",
  "/printable-relationship-menu/",
  "/relationship-anarchy-smorgasbord/",
  "/non-escalator-relationship/",
  "/beyond-the-relationship-escalator/",
  "/define-the-relationship/",
  "/relationship-boundaries-list/",
  "/relationship-check-in-questions/",
  "/polyamory-agreements-worksheet/",
  "/friendship-menu/",
  "/for-therapists/",
] as const;

export const isGuidePage = (pathname: string): boolean => (GUIDE_PAGES as readonly string[]).includes(pathname);
