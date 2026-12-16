import { guideLinkKind, startGuidePage } from "./guide-page";
import { GUIDE_PAGES } from "./guides";
import { PRINT_SHEETS } from "./print-sheets";

type AnalyticsWindow = Window & { dataLayer?: IArguments[]; gtag?: unknown };

const calls = () => ((window as AnalyticsWindow).dataLayer ?? []).map((args) => Array.from(args));
const events = () => calls().filter((c) => c[0] === "event");

// Every guide page, its sitemap entry and its build input (src/guides.ts).
const pages = import.meta.glob("../*/index.html", { query: "?raw", import: "default", eager: true }) as Record<
  string,
  string
>;
const sitemap = import.meta.glob("../public/sitemap.xml", { query: "?raw", import: "default", eager: true }) as Record<
  string,
  string
>;
const viteConfig = import.meta.glob("../vite.config.mts", { query: "?raw", import: "default", eager: true }) as Record<
  string,
  string
>;

const ORIGIN = "https://wantsandwonts.com";

beforeEach(() => {
  delete (window as AnalyticsWindow).dataLayer;
  delete (window as AnalyticsWindow).gtag;
  localStorage.clear();
});

describe("PR-6: guide pages say which kind of link was followed, never the link", () => {
  it("names each kind of link", () => {
    const page = `${ORIGIN}/define-the-relationship/?utm_source=reddit`;
    expect(guideLinkKind("/menu?template=early-dating", page)).toBe("template");
    expect(guideLinkKind("/menu", page)).toBe("blank_menu");
    expect(guideLinkKind("/compare", page)).toBe("compare");
    expect(guideLinkKind("/", page)).toBe("home");
    expect(guideLinkKind("/relationship-boundaries-list/", page)).toBe("guide");
    expect(guideLinkKind(`${ORIGIN}/for-therapists/`, page)).toBe("guide");
    expect(guideLinkKind("/pdf/relationship-menu.pdf", page)).toBe("pdf");
    expect(guideLinkKind("#questions", page)).toBe("other");
    expect(guideLinkKind("/define-the-relationship/", page)).toBe("other");
    expect(guideLinkKind("/library", page)).toBe("other");
    expect(guideLinkKind("https://www.solopoly.net/", page)).toBe("other");
    expect(guideLinkKind("http://[bad", page)).toBe("other");
  });

  it("sends one page view (path and plain campaign tags only), then the kind of each link clicked", () => {
    window.history.replaceState(null, "", "/define-the-relationship/?utm_source=reddit&utm_term=Zqx%20words&encoded=Zqx");
    document.body.innerHTML = `<main><a href="/menu?template=early-dating"><span>Start</span></a><a href="/compare">Compare</a></main>`;
    startGuidePage({ production: false });

    expect(events()).toEqual([
      [
        "event",
        "page_view",
        {
          page_path: "/define-the-relationship/",
          page_location: `${window.location.origin}/define-the-relationship/?utm_source=reddit`,
        },
      ],
    ]);
    document.querySelector("span")!.click();
    document.querySelector('a[href="/compare"]')!.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    expect(events().slice(1)).toEqual([
      ["event", "guide_link_clicked", { link_kind: "template" }],
      ["event", "guide_link_clicked", { link_kind: "compare" }],
    ]);
    expect(JSON.stringify(calls())).not.toContain("Zqx");
  });
});

describe("PR-6: every guide page is built, listed and measured", () => {
  it.each(GUIDE_PAGES)("%s", (path) => {
    const html = pages[`..${path}index.html`];
    expect(html, `missing ${path}index.html`).toBeDefined();
    expect(html).toContain(`<link rel="canonical" href="${ORIGIN}${path}" />`);
    expect(html).toContain('<script type="module" src="/src/guide-entry.ts"></script>');
    expect(Object.values(sitemap)[0]).toContain(`<loc>${ORIGIN}${path}</loc>`);
    expect(Object.values(viteConfig)[0]).toContain(`"${path.slice(1)}index.html"`);
    // Every guide links to every other one, so search engines find them all.
    for (const other of GUIDE_PAGES) expect(html, `${path} should link to ${other}`).toContain(`href="${other}"`);
  });

  // Bing reads <lastmod> as a freshness signal, and Google asks pages to say who wrote them.
  // One date per guide, in three places: the visible "Last updated", the page's dateModified
  // and the sitemap. Change all three only when the guide's content changes.
  it.each(GUIDE_PAGES)("%s says who wrote it and when it last changed, the same date everywhere", (path) => {
    const html = pages[`..${path}index.html`];
    const shown = html.match(/class="resource-byline">[\s\S]*?<time datetime="(\d{4}-\d{2}-\d{2})">/)?.[1];
    expect(shown, `${path} needs a byline with a <time datetime>`).toBeDefined();
    expect(html).toContain(`"dateModified": "${shown}"`);
    expect(Object.values(sitemap)[0]).toContain(`<loc>${ORIGIN}${path}</loc><lastmod>${shown}</lastmod>`);
  });

  it("gives every sitemap entry a lastmod date", () => {
    const entries = Object.values(sitemap)[0].match(/<url>.*?<\/url>/g) ?? [];
    // The home page, every guide, and every PDF (src/print-sheets.ts).
    expect(entries.length).toBe(GUIDE_PAGES.length + 1 + PRINT_SHEETS.length);
    for (const entry of entries) expect(entry).toMatch(/<lastmod>\d{4}-\d{2}-\d{2}<\/lastmod><\/url>$/);
  });

  it("and no other page at the root is a guide page", () => {
    const guides = Object.entries(pages)
      .filter(([, html]) => html.includes('<body class="resource-page">'))
      .map(([file]) => file.slice(2, -"index.html".length))
      .filter((folder) => folder !== "/build/");
    expect(guides.sort()).toEqual([...GUIDE_PAGES].sort());
  });
});
