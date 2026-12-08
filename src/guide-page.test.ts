import { guideLinkKind, startGuidePage } from "./guide-page";
import { GUIDE_PAGES } from "./guides";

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

  it("and no other page at the root is a guide page", () => {
    const guides = Object.entries(pages)
      .filter(([, html]) => html.includes('<body class="resource-page">'))
      .map(([file]) => file.slice(2, -"index.html".length))
      .filter((folder) => folder !== "/build/");
    expect(guides.sort()).toEqual([...GUIDE_PAGES].sort());
  });
});
