/**
 * CSV, TSV, spreadsheet, and Google Form response parsers (spec SV-16).
 */

import { RelationshipMenuItemValue } from "../model/menu";
import { FormatImport, ImportedMenu, addItem, answerValue, countItems, newMenu, text } from "./answer-words";

/** Tabs when the first line has more of them, then semicolons, then commas. */
const pickDelimiter = (source: string) => {
  const firstLine = source.slice(0, source.indexOf("\n") + 1 || source.length);
  const count = (char: string) => firstLine.split(char).length - 1;
  const tabs = count("\t");
  const semicolons = count(";");
  const commas = count(",");
  if (tabs > commas && tabs > semicolons) return "\t";
  return semicolons > commas ? ";" : ",";
};

/** One row of cells. Quoted cells keep their commas, quotes and line breaks (RFC 4180). */
export const parseRows = (input: string): string[][] => {
  const source = input.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  const delimiter = pickDelimiter(source);
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < source.length; i++) {
    const char = source[i];
    if (quoted) {
      if (char === '"') {
        if (source[i + 1] === '"') {
          cell += '"';
          i++;
        } else quoted = false;
      } else cell += char;
      continue;
    }
    if (char === '"' && cell.trim() === "") {
      quoted = true;
      cell = "";
    } else if (char === delimiter) {
      row.push(cell);
      cell = "";
    } else if (char === "\n") {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else cell += char;
  }
  if (cell !== "" || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }
  return rows.filter((cells) => cells.some((value) => value.trim() !== ""));
};

/** Column names, normalised, so "Category ", "GROUP" and "Section" all match. */
const HEADER_ALIASES = {
  group: ["group", "category", "categories", "section", "area", "topic", "theme", "type"],
  item: ["item", "items", "activity", "activities", "question", "questions", "action", "thing", "name", "statement"],
  answer: [
    "answer",
    "answers",
    "preference",
    "preferences",
    "value",
    "importance",
    "rating",
    "response",
    "choice",
    "level",
    "selection",
    "selected",
    "mark",
  ],
  note: ["note", "notes", "comment", "comments", "detail", "details", "why", "explanation"],
  person: ["person", "people", "who", "respondent", "partner", "author"],
  title: ["title", "menu", "menu title", "name of menu"],
} as const;

const normalizeHeader = (header: string) =>
  header
    .toLowerCase()
    .replace(/[_[\]()]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

const headerIndex = (headers: string[], kind: keyof typeof HEADER_ALIASES) =>
  headers.findIndex((header) => (HEADER_ALIASES[kind] as readonly string[]).includes(normalizeHeader(header)));

/** "Weekly time together (Ana)" or "Ana — Weekly time together": the other person's column. */
const stripPersonSuffix = (header: string): { item: string; person?: string } => {
  const bracketed = header.match(/^(.*?)\s*[[(]\s*([^)\]]{1,40})\s*[)\]]$/);
  if (bracketed) return { item: bracketed[1].trim() || header, person: bracketed[2].trim() };
  const dashed = header.match(/^([^—–:|]{1,30})\s*[—–:|]\s*(.+)$/);
  if (dashed) return { item: dashed[2].trim(), person: dashed[1].trim() };
  return { item: header };
};

/** "C O M M I T M E N T" stretched across a row, as these sheets type it. */
const tidyTitle = (raw: string): string => {
  const words = raw.trim().split(/\s{2,}/);
  return words
    .map((word) => (/^(?:\S )+\S$/.test(word) ? word.replace(/ /g, "") : word.replace(/\s+/g, " ")))
    .filter(Boolean)
    .map((word) =>
      word === word.toUpperCase() && word.length > 1 ? word[0] + word.slice(1).toLowerCase() : word
    )
    .join(" ");
};

/** A cell that is only a glyph (⬜, a tick, an emoji): status, never a title or item. */
const glyphOnly = (value: string) => !/[\p{L}\p{N}]/u.test(value);

/**
 * A spreadsheet laid out in side-by-side sections, the way the widely shared
 * "non-escalator relationship menu" sheets are: an answer (often an emoji) in one
 * column and its item in the next, repeated across the page, with a section title
 * appearing in that same answer column when a section starts.
 */
export const parseSectionGrid = (rows: string[][], fallbackTitle: string): FormatImport | null => {
  const isItemRow = (cells: string[]) =>
    cells.some((cell, column) => {
      const answer = answerValue(text(cell));
      if (!answer) return false;
      const next = text(cells[column + 1] ?? "");
      return !!next && answerValue(next) === undefined && !glyphOnly(next);
    });
  const firstItem = rows.findIndex(isItemRow);
  if (firstItem < 0) return null;

  const menu = newMenu();
  const groupForColumn = new Map<number, string>();
  let items = 0;
  for (const cells of rows.slice(Math.max(0, firstItem - 2))) {
    for (let column = 0; column < cells.length; column++) {
      const value = text(cells[column]);
      if (!value) continue;
      const answer = answerValue(value);
      // A glyph that isn't an answer (⬜, a stray tick) is status, not a title.
      if (!answer && glyphOnly(value)) continue;
      const next = text(cells[column + 1] ?? "");
      if (answer && next && answerValue(next) === undefined && !glyphOnly(next)) {
        addItem(menu, groupForColumn.get(column) ?? "", next, answer);
        items++;
        continue;
      }
      // A title: no answer, a short label, and nothing beside it.
      if (!answer && !next && value.length <= 40 && !/[.:;!?]$/.test(value)) {
        groupForColumn.set(column, tidyTitle(value));
      }
    }
  }
  if (items < 5) return null;
  return { source: "table", menus: [{ title: fallbackTitle, menu }], skipped: 0 };
};

/** Headers that name an answer rather than hold text: "Must", "Must have", "Off limits"… */
const answerColumn = (header: string): RelationshipMenuItemValue | undefined => {
  const name = normalizeHeader(header);
  if (!name) return undefined;
  if (/^(must|must have|need|needs|required|essential)$/.test(name)) return "must-have";
  if (/^(like|like to have|would like|want|wants|nice to have|prefer)$/.test(name)) return "like-to-have";
  if (/^(maybe|unsure|open|sometimes|perhaps)$/.test(name)) return "maybe";
  if (/^(soft no|rather not|prefer not|soft)$/.test(name)) return "soft-no";
  if (/^(off|off limits|no|never|boundary|hard no)$/.test(name)) return "off-limits";
  return undefined;
};

/** Whether a cell marks its column, as these sheets do: X, ✓, 1, or the answer itself. */
const marked = (value: string): boolean => {
  const cell = value.trim();
  if (!cell) return false;
  if (/^(x|✓|✔|✔️|☑|☑️|y|yes|true|1|✓)$/i.test(cell)) return true;
  return answerValue(cell) !== undefined;
};

/**
 * A sheet with one answer per row written as a mark under a column per answer:
 * `Item | Must have | Like to have | Maybe | Off limits`, with an X (or the answer
 * itself) in one of them.
 */
export const parseAnswerColumns = (
  headers: string[],
  body: string[][],
  groupAt: number,
  itemAt: number,
  noteAt: number,
  fallbackTitle: string
): FormatImport | null => {
  const columns = headers.map(answerColumn);
  const answerColumns = columns
    .map((answer, index) => ({ answer, index }))
    .filter((entry): entry is { answer: RelationshipMenuItemValue; index: number } => !!entry.answer);
  if (answerColumns.length < 2) return null;
  const menu = newMenu();
  let items = 0;
  let skipped = 0;
  for (const cells of body) {
    const item = text(cells[itemAt]);
    if (!item) {
      skipped++;
      continue;
    }
    const value = answerColumns.find(({ index }) => marked(cells[index] ?? ""))?.answer;
    addItem(menu, groupAt >= 0 ? text(cells[groupAt]) : "", item, value, noteAt >= 0 ? text(cells[noteAt]) : undefined);
    items++;
  }
  if (items === 0) return null;
  return { source: "table", menus: [{ title: fallbackTitle, menu }], skipped };
};

/**
 * Reads a spreadsheet as one menu, or one menu per person when the answers are
 * side by side (a column each) or one per row (a Google Form response).
 */
export const parseTable = (input: string, fallbackTitle: string): FormatImport | null => {
  const rows = parseRows(input);
  if (rows.length < 2) return null;
  const headers = rows[0].map((header) => header.trim());
  if (headers.length < 2) return null;

  const groupAt = headerIndex(headers, "group");
  let itemAt = headerIndex(headers, "item");
  const answerAt = headerIndex(headers, "answer");
  const noteAt = headerIndex(headers, "note");
  const personAt = headerIndex(headers, "person");
  const titleAt = headerIndex(headers, "title");
  const body = rows.slice(1);

  const answerGrid = parseAnswerColumns(headers, body, groupAt, itemAt, noteAt, fallbackTitle);
  if (answerGrid) return answerGrid;

  if (itemAt >= 0 && (answerAt >= 0 || (groupAt >= 0 && noteAt >= 0))) {
    const menu = newMenu();
    let skipped = 0;
    for (const cells of body) {
      const item = text(cells[itemAt]);
      if (!item) {
        skipped++;
        continue;
      }
      const value = answerAt >= 0 ? answerValue(cells[answerAt]) : undefined;
      addItem(
        menu,
        groupAt >= 0 ? text(cells[groupAt]) : "",
        item,
        value,
        noteAt >= 0 ? text(cells[noteAt]) : undefined
      );
    }
    const person = personAt >= 0 ? text(body[0]?.[personAt]) : "";
    const imported = {
      title: (titleAt >= 0 ? text(body[0]?.[titleAt]) : "") || person || fallbackTitle,
      menu,
      ...(person ? { person: { name: person } } : {}),
      skipped,
    } as ImportedMenu & { skipped: number };
    return { source: "table", menus: [imported], skipped: 0 };
  }

  const grid = parseSectionGrid(rows, fallbackTitle);
  if (grid) return grid;

  const nameAt =
    personAt >= 0
      ? personAt
      : headers.findIndex((h) => /^(name|your name|who are you|respondent)$/i.test(normalizeHeader(h)));
  const emailAt = headers.findIndex((h) => /^e ?mail( address)?$/i.test(normalizeHeader(h)));
  const itemIsPerson = itemAt >= 0 && nameAt === itemAt;
  if (itemIsPerson) itemAt = -1;
  const ignore = new Set([groupAt, itemAt, noteAt, personAt, titleAt, nameAt, emailAt].filter((index) => index >= 0));
  const valueColumns = headers.map((_, index) => index).filter((index) => !ignore.has(index));

  const byPerson = new Map<string, ImportedMenu>();
  for (const column of valueColumns) {
    const parsed = stripPersonSuffix(headers[column] ?? "");
    if (!parsed.person) continue;
    const entry = byPerson.get(parsed.person) ?? { title: parsed.person, menu: newMenu(), person: { name: parsed.person } };
    for (const cells of body) {
      const value = answerValue(cells[column]);
      if (value === undefined) continue;
      addItem(entry.menu, groupAt >= 0 ? text(cells[groupAt]) : "", parsed.item, value, noteAt >= 0 ? text(cells[noteAt]) : undefined);
    }
    byPerson.set(parsed.person, entry);
  }
  if (byPerson.size >= 2) {
    const grouped = [...byPerson.values()].filter((entry) => countItems(entry.menu) > 0);
    if (grouped.length >= 2) return { source: "table", menus: grouped, skipped: 0 };
  }

  if (groupAt < 0 && itemAt < 0 && valueColumns.length >= 2) {
    const menus: ImportedMenu[] = [];
    let skipped = 0;
    for (const cells of body) {
      if (!cells.some((cell) => text(cell))) continue;
      const menu = newMenu();
      let used = 0;
      for (const column of valueColumns) {
        const header = headers[column]?.trim();
        const value = answerValue(cells[column]);
        if (!header || value === undefined) continue;
        addItem(menu, groupAt >= 0 ? text(cells[groupAt]) : "", stripPersonSuffix(header).item, value, noteAt >= 0 ? text(cells[noteAt]) : undefined);
        used++;
      }
      if (used === 0) {
        skipped++;
        continue;
      }
      const name = (nameAt >= 0 ? text(cells[nameAt]) : "") || (emailAt >= 0 ? text(cells[emailAt]) : "") || fallbackTitle;
      menus.push({ title: name, menu, person: { name } });
    }
    if (menus.length > 0) return { source: "table", menus, skipped };
    return null;
  }

  if (itemAt >= 0 || groupAt >= 0) {
    const itemColumn = itemAt >= 0 ? itemAt : valueColumns[0];
    const columns = headers.map((_, index) => index).filter((index) => index !== itemColumn && index !== groupAt && index !== noteAt && index !== titleAt);
    const menus = columns.map((column) => {
      const menu = newMenu();
      for (const cells of body) {
        const item = text(cells[itemColumn]);
        if (!item) continue;
        const value = answerValue(cells[column]);
        if (value === undefined) continue;
        addItem(menu, groupAt >= 0 ? text(cells[groupAt]) : "", item, value, noteAt >= 0 ? text(cells[noteAt]) : undefined);
      }
      const person = headers[column]?.trim() || fallbackTitle;
      return { title: person, menu, person: { name: person } } as ImportedMenu;
    });
    const usable = menus.filter((entry) => countItems(entry.menu) > 0);
    if (usable.length > 0) return { source: "table", menus: usable, skipped: menus.length - usable.length };
  }
  return null;
};
