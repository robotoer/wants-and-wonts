import { ANSWER_CHOICES } from "./menu/answer-choices";
import { MENU_TEMPLATES } from "./menu/templates";
import { PRINT_SHEETS, pdfPath, printSheetHtml, sheetFingerprint, SITE } from "./print-sheets";

/**
 * Guide pages that show a template's items word for word. Each names its template
 * with data-template, so the page and the template can't drift apart.
 */
const pages = import.meta.glob(["../printable-relationship-menu/index.html", "../friendship-menu/index.html"], {
  query: "?raw",
  import: "default",
  eager: true,
}) as Record<string, string>;

const parse = (file: string): Document => {
  expect(pages[file], `missing ${file}`).toBeDefined();
  return new DOMParser().parseFromString(pages[file], "text/html");
};

/** An element's text as the template would write it: the pages use ‘ and ’, the templates '. */
const text = (element: Element) =>
  (element.textContent ?? "")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/[‘’]/g, "'");

/** The template a page names, as groups of items in order. */
const templateGroups = (id: string | null) => {
  const template = MENU_TEMPLATES.find((t) => t.id === id);
  expect(template, `no template "${id}"`).toBeDefined();
  return Object.entries(template!.groups).map(([name, items]) => ({ name, items }));
};

/** What every sheet to print must do, on the printable menu page and in each PDF. */
const describeSheet = (sheet: Element) => {
  const id = sheet?.getAttribute("data-template") ?? null;
  const tables = () => Array.from(sheet.querySelectorAll("table"));

  it("lists exactly its template's items, in the template's groups and order", () => {
    const listed = tables()
      .filter((table) => table.querySelector('tbody th[scope="row"]'))
      .map((table) => ({
        name: text(table.querySelector("caption")!),
        items: Array.from(table.querySelectorAll('tbody th[scope="row"]'), text),
      }));
    expect(listed).toEqual(templateGroups(id));
  });

  it("ends with empty rows for your own items", () => {
    const own = tables().at(-1)!;
    expect(text(own.querySelector("caption")!)).toBe("Your own items");
    expect(own.querySelectorAll('th[scope="row"]')).toHaveLength(0);
    expect(own.querySelectorAll("tbody tr").length).toBeGreaterThan(0);
  });

  it("gives every row an empty box for each of the five answers, and room for a note", () => {
    for (const table of tables()) {
      const columns = Array.from(table.querySelectorAll("thead th"), text);
      expect(columns).toEqual(["Item", ...ANSWER_CHOICES.map((choice) => choice.label), "Notes"]);
      for (const row of Array.from(table.querySelectorAll("tbody tr"))) {
        expect(row.children).toHaveLength(columns.length);
        expect(Array.from(row.querySelectorAll("td"), text).join("")).toBe("");
      }
    }
  });

  it("explains the five answers the way the app does", () => {
    const key = Array.from(sheet.querySelectorAll(".print-key > div"), (entry) => ({
      label: text(entry.querySelector("dt")!),
      meaning: text(entry.querySelector("dd")!),
    }));
    expect(key).toEqual(ANSWER_CHOICES.map(({ label, meaning }) => ({ label, meaning })));
  });
};

describe("the printable relationship menu", () => {
  const doc = parse("../printable-relationship-menu/index.html");
  const sheet = doc.querySelector(".print-sheet[data-template]")!;
  const id = sheet?.getAttribute("data-template") ?? null;

  describeSheet(sheet);

  it("opens the same template online, and no other", () => {
    const links = Array.from(doc.querySelectorAll('a[href^="/menu"]'), (a) => a.getAttribute("href"));
    expect(links.length).toBeGreaterThan(0);
    for (const href of links) expect(href).toBe(`/menu?template=${id}`);
  });
});

describe("the friendship menu guide", () => {
  const doc = parse("../friendship-menu/index.html");
  const list = doc.querySelector("[data-template]")!;
  const id = list?.getAttribute("data-template") ?? null;

  it("lists exactly its template's items, in the template's groups and order", () => {
    const listed = Array.from(list.querySelectorAll("h3"), (heading) => ({
      name: text(heading),
      items: Array.from(heading.nextElementSibling?.querySelectorAll("li") ?? [], text),
    }));
    expect(listed).toEqual(templateGroups(id));
  });

  it("starts that template", () => {
    expect(doc.querySelector(".resource-hero .button-primary")?.getAttribute("href")).toBe(`/menu?template=${id}`);
  });
});

// Every guide page, raw, to check which ones link to each PDF.
const guidePages = import.meta.glob("../*/index.html", { query: "?raw", import: "default", eager: true }) as Record<
  string,
  string
>;
const sitemap = import.meta.glob("../public/sitemap.xml", { query: "?raw", import: "default", eager: true }) as Record<
  string,
  string
>;
// The PDFs as text: the binary parts don't survive, but the plain metadata does.
const pdfs = import.meta.glob("../public/pdf/*.pdf", { query: "?raw", import: "default", eager: true }) as Record<
  string,
  string
>;

describe.each(PRINT_SHEETS)("NV-5: the PDF $file", (printSheet) => {
  const doc = new DOMParser().parseFromString(printSheetHtml(printSheet), "text/html");
  const sheet = doc.querySelector(".print-sheet")!;

  it("is the sheet for its template", () => {
    expect(sheet.getAttribute("data-template")).toBe(printSheet.template);
  });

  describeSheet(sheet);

  it("points back to its guide page, which offers it", () => {
    expect(sheet.querySelector(".print-source a")?.getAttribute("href")).toBe(`${SITE}${printSheet.guide}`);
    expect(guidePages[`..${printSheet.guide}index.html`]).toContain(`href="${pdfPath(printSheet)}"`);
  });

  it("is in the sitemap", () => {
    expect(Object.values(sitemap)[0]).toContain(`<loc>${SITE}${pdfPath(printSheet)}</loc>`);
  });

  // `yarn pdfs` stores the sheet's fingerprint in each PDF it prints, as plain text.
  it("is up to date: run `yarn pdfs` after changing the sheet or its template", () => {
    const pdf = pdfs[`../public${pdfPath(printSheet)}`];
    expect(pdf, `missing public${pdfPath(printSheet)}: run yarn pdfs`).toBeDefined();
    expect(pdf.match(/\/WantsAndWontsSheet \(([0-9a-f]+)\)/)?.[1]).toBe(sheetFingerprint(printSheet));
  });
});
