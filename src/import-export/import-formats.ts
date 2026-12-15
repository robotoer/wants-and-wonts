/**
 * Menus made somewhere else (spec SV-16): relationshipmenu.org files, spreadsheets
 * (Google Sheets, Excel, Airtable), Google Forms responses and pasted outlines
 * (Markdown, Notion, plain lists).
 *
 * Public facade dispatching across `parse-rmenu`, `parse-table`, and `parse-outline`.
 */

import { type FormatImport, type ImportedMenu, countItems } from "./answer-words";
import { parseOutline } from "./parse-outline";
import { parseRelationshipMenuFile } from "./parse-rmenu";
import { parseAnswerColumns, parseRows, parseSectionGrid, parseTable } from "./parse-table";

export { answerValue, type FormatImport, type FormatSource, type ImportedMenu } from "./answer-words";
export { parseAnswerColumns, parseRows, parseSectionGrid, parseTable };
export { parseRelationshipMenuFile };
export { parseOutline };

export type MenuFileKind = "json" | "table" | "outline";

/** What a chosen file is, from its name and (when that says nothing) its first bytes. */
export const fileKind = (fileName: string, content: string): MenuFileKind => {
  const name = fileName.toLowerCase();
  if (/\.(rmenu|relationshipmenu|json)$/.test(name)) return "json";
  if (/\.(csv|tsv)$/.test(name)) return "table";
  if (/\.(md|markdown|txt)$/.test(name)) return "outline";
  const head = content.trimStart();
  if (/^[[{]/.test(head)) return "json";
  if (head.includes(",") && head.split("\n")[0].split(",").length >= 2) return "table";
  return "outline";
};

const fieldCount = (line: string) => (line.match(/[,\t;]/g)?.length ?? 0) + 1;

/** The menu title a file suggests: its name without the extension, tidied. */
export const titleFromFileName = (fileName: string): string => {
  const base = fileName.replace(/^.*[\\/]/, "").replace(/\.[^.]+$/, "").replace(/[_-]+/g, " ").trim();
  return base ? base.replace(/\b\w/g, (letter) => letter.toUpperCase()) : "Imported menu";
};

/**
 * Reads a chosen file (SV-16). Tries the reader its name points at, then the others,
 * so a mislabelled export still works. Returns null when nothing in it is a menu.
 */
export const readMenuFile = (content: string, fileName: string): FormatImport | null => {
  const fallbackTitle = titleFromFileName(fileName);
  const readers: Record<MenuFileKind, () => FormatImport | null> = {
    json: () => parseRelationshipMenuFile(content, fallbackTitle),
    table: () => parseTable(content, fallbackTitle),
    outline: () => parseOutline(content, fallbackTitle),
  };
  const looksLikeJson = /^[[{]/.test(content.trimStart());
  const lines = content.trimStart().split(/\r?\n/);
  const first: MenuFileKind = looksLikeJson
    ? "json"
    : lines.length >= 2 && /[,\t;]/.test(lines[0]) && fieldCount(lines[0]) >= 2 && fieldCount(lines[1]) >= 2
      ? "table"
      : fileKind(fileName, content);
  const order: MenuFileKind[] = [first, ...(["json", "table", "outline"] as MenuFileKind[]).filter((kind) => kind !== first)];
  for (const kind of order) {
    const result = readers[kind]();
    if (result && result.menus.some((entry) => countItems(entry.menu) > 0)) return result;
  }
  return null;
};

/** Items in every menu read, for the summary. */
export const importedItemCount = (menus: readonly ImportedMenu[]) =>
  menus.reduce((total, entry) => total + countItems(entry.menu), 0);
