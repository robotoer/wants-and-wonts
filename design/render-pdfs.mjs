// Prints each sheet in src/print-sheets.ts to public/pdf/<file>, with the Chromium that
// Playwright already installs for the e2e tests. Run it after changing a sheet or one of
// its templates: guide-templates.test.ts fails until the PDFs match again.
// Usage: yarn pdfs
import { chromium } from "@playwright/test";
import { createServer } from "vite";
import { PDFDict, PDFDocument, PDFName, PDFString } from "pdf-lib";
import { mkdir, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";

const root = fileURLToPath(new URL("..", import.meta.url));
const outDir = resolve(root, "public/pdf");

// The PDFs carry no date of their own, so printing again unchanged gives the same files.
const FIXED_DATE = new Date("2026-01-01T00:00:00Z");

/** On every page: where it's from, and which page of how many. */
const footer = `
  <div style="width:100%;padding:0 12mm;font:8px Arial,Helvetica,sans-serif;color:#333;display:flex;justify-content:space-between">
    <span>Wants &amp; Won’ts · wantsandwonts.com</span>
    <span>Page <span class="pageNumber"></span> of <span class="totalPages"></span></span>
  </div>`;

const server = await createServer({ root, logLevel: "warn", server: { port: 5180 } });
await server.listen();
const browser = await chromium.launch();
try {
  const base = server.resolvedUrls.local[0];
  const { PRINT_SHEETS, sheetSubject, sheetFingerprint, SITE } = await server.ssrLoadModule("/src/print-sheets.ts");
  await mkdir(outDir, { recursive: true });

  for (const sheet of PRINT_SHEETS) {
    const page = await browser.newPage();
    await page.goto(new URL(`design/print-sheet.html?file=${encodeURIComponent(sheet.file)}`, base).href);
    await page.waitForSelector("html[data-ready]");
    const printed = await page.pdf({
      format: "Letter",
      // Letter with these margins also prints on A4 at full size.
      margin: { top: "12mm", right: "12mm", bottom: "16mm", left: "12mm" },
      displayHeaderFooter: true,
      headerTemplate: "<span></span>",
      footerTemplate: footer,
      tagged: true,
    });
    await page.close();

    const pdf = await PDFDocument.load(printed, { updateMetadata: false });
    pdf.setTitle(sheet.title, { showInWindowTitleBar: true });
    pdf.setAuthor("Wants & Won’ts");
    pdf.setSubject(sheetSubject(sheet));
    pdf.setKeywords([sheet.heading.toLowerCase(), "printable", "pdf", "relationship menu", "Wants & Won’ts"]);
    pdf.setCreator(`Wants & Won’ts (${SITE}${sheet.guide})`);
    pdf.setProducer("Wants & Won’ts");
    pdf.setLanguage("en");
    pdf.setCreationDate(FIXED_DATE);
    pdf.setModificationDate(FIXED_DATE);
    const info = pdf.context.lookup(pdf.context.trailerInfo.Info, PDFDict);
    info.set(PDFName.of("WantsAndWontsSheet"), PDFString.of(sheetFingerprint(sheet)));
    delete pdf.context.trailerInfo.ID;

    const out = resolve(outDir, sheet.file);
    await writeFile(out, await pdf.save({ useObjectStreams: false }));
    console.log(`Wrote ${out} (${pdf.getPageCount()} pages)`);
  }
} finally {
  await browser.close();
  await server.close();
}
