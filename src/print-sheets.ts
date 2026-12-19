/**
 * The site's PDFs: a template's menu laid out to print and fill in by hand, like the
 * printable relationship menu (/printable-relationship-menu/). design/print-sheet.html
 * lays out one sheet with that page's print styles, and `yarn pdfs`
 * (design/render-pdfs.mjs) prints each one to public/pdf/<file>, where its guide page
 * links to it (NV-5). guide-templates.test.ts fails when a PDF no longer matches its template.
 */
import { ANSWER_CHOICES } from "./menu/answer-choices";
import { MENU_TEMPLATES } from "./menu/templates";

export type PrintSheet = {
  /** The file in public/pdf/, so the PDF's address is /pdf/<file>. */
  file: string;
  /** The template whose items it lists, in its groups and order. */
  template: string;
  /** The heading at the top of the sheet. */
  heading: string;
  /** The PDF's title. Search results show it, so it says what the file is. */
  title: string;
  /** The guide page that offers the PDF, which the sheet points back to. */
  guide: string;
  /** Credit for a sheet that follows someone else's idea. */
  credit?: string;
};

export const SITE = "https://wantsandwonts.com";

export const PRINT_SHEETS: PrintSheet[] = [
  {
    file: "relationship-menu.pdf",
    template: "romantic-starter",
    heading: "Relationship menu",
    title: "Relationship menu: a free printable template (PDF)",
    guide: "/printable-relationship-menu/",
  },
  {
    file: "relationship-anarchy-smorgasbord.pdf",
    template: "relationship-anarchy-smorgasbord",
    heading: "Relationship anarchy smorgasbord",
    title: "Relationship anarchy smorgasbord: a free printable version (PDF)",
    guide: "/relationship-anarchy-smorgasbord/",
    credit:
      "After the Relationship Anarchy Smorgasbord by Lyrica Lawrence and Heather Orr " +
      "(Vancouver Polyamory, 2016). The items here are in our own words, so this isn't " +
      "any numbered version of their chart.",
  },
  {
    file: "polyamory-agreement-template.pdf",
    template: "polyamory-agreements",
    heading: "Polyamory agreement template",
    title: "Polyamory agreement template: a free printable worksheet (PDF)",
    guide: "/polyamory-agreements-worksheet/",
  },
];

/** Where the PDF is served. */
export const pdfPath = (sheet: PrintSheet): string => `/pdf/${sheet.file}`;

/** The sheet's template, as groups of items in order. */
export const sheetGroups = (sheet: PrintSheet): { name: string; items: string[] }[] => {
  const template = MENU_TEMPLATES.find((t) => t.id === sheet.template);
  if (!template) throw new Error(`No template "${sheet.template}" for ${sheet.file}`);
  return Object.entries(template.groups).map(([name, items]) => ({ name, items }));
};

/** The PDF's subject line: what's on it, counted from the template. */
export const sheetSubject = (sheet: PrintSheet): string => {
  const groups = sheetGroups(sheet);
  const items = groups.reduce((count, group) => count + group.items.length, 0);
  return (
    `${sheet.heading} to print and fill in by hand: ${items} items in ${groups.length} groups, ` +
    "with a box for each of five answers and room for notes. Fill in a copy each, then compare. " +
    `From Wants & Won'ts, ${SITE}${sheet.guide}`
  );
};

/** Text as the pages print it: curly apostrophes and quotes, and HTML escaped. */
const html = (text: string): string =>
  text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replace(/(^|[\s(])'/g, "$1‘")
    .replaceAll("'", "’");

const COLUMNS = ["Item", ...ANSWER_CHOICES.map((choice) => choice.label), "Notes"];
const OWN_ROWS = 4;

/** One group: a row per item, an empty box for each answer, and room for a note. */
const table = (caption: string, rows: string[]): string => {
  const head = COLUMNS.map((column) => `<th scope="col">${html(column)}</th>`).join("");
  return [
    '<div class="print-group">',
    '<table class="print-menu">',
    `<caption>${html(caption)}</caption>`,
    `<thead><tr>${head}</tr></thead>`,
    `<tbody>${rows.map((row) => `<tr>${row}</tr>`).join("")}</tbody>`,
    "</table>",
    "</div>",
  ].join("");
};

const answerCells = "<td></td>".repeat(COLUMNS.length - 1);
const itemRow = (item: string): string => `<th scope="row">${html(item)}</th>${answerCells}`;
const ownRow = `<td></td>${answerCells}`;

/**
 * The sheet as HTML, in the same markup as the printable menu's .print-sheet, so it
 * prints with the same styles (src/pages/Resources.css).
 */
export const printSheetHtml = (sheet: PrintSheet): string => {
  const groups = sheetGroups(sheet);
  const key = ANSWER_CHOICES.map(
    ({ label, meaning }) => `<div><dt>${html(label)}</dt><dd>${html(meaning)}</dd></div>`
  ).join("");
  const address = `${SITE}${sheet.guide}`;
  return [
    `<section class="print-sheet" data-template="${sheet.template}">`,
    `<h2>${html(sheet.heading)}</h2>`,
    sheet.credit ? `<p class="print-credit">${html(sheet.credit)}</p>` : "",
    '<p class="print-fields"><span>Name</span><span class="print-blank"></span>',
    '<span>Date</span><span class="print-blank"></span></p>',
    "<p>Fill this in on your own. Tick one box for each item, or leave the row blank to skip it. " +
      "Add a note if a box doesn’t say enough.</p>",
    `<dl class="print-key">${key}</dl>`,
    '<div class="print-tables">',
    ...groups.map((group) => table(group.name, group.items.map(itemRow))),
    table("Your own items", Array.from({ length: OWN_ROWS }, () => ownRow)),
    "</div>",
    "<h3>Comparing your copies</h3>",
    "<p>When you’ve both finished, put your copies side by side. Start with the items you agree on. " +
      "Then talk through the ones where your answers differ, and give the most time to any " +
      "“Must have” next to an “Off limits”.</p>",
    `<p class="print-source">Wants &amp; Won’ts, <a href="${address}">${address.replace("https://", "")}</a>: ` +
      "fill in the same menu online and it lines up your answers for you.</p>",
    "</section>",
  ].join("\n");
};

/**
 * A short fingerprint of everything the PDF says. `yarn pdfs` stores it in the PDF,
 * and a test compares it, so a template change can't leave an old PDF behind.
 */
export const sheetFingerprint = (sheet: PrintSheet): string => {
  const text = [printSheetHtml(sheet), sheet.title, sheetSubject(sheet)].join("\n");
  // FNV-1a, 32 bits: enough to notice a change, not a security measure.
  let hash = 0x811c9dc5;
  for (const char of text) {
    hash ^= char.codePointAt(0)!;
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, "0");
};
