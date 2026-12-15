/**
 * relationshipmenu.org file parser (`.json`, `.rmenu`, `.relationshipmenu`, spec SV-16).
 */

import { Person, RelationshipMenuItemValue } from "../model/menu";
import { FormatImport, ImportedMenu, addItem, answerValue, hasAnswers, newMenu, text } from "./answer-words";

type AnyRecord = Record<string, unknown>;

const isRecord = (value: unknown): value is AnyRecord => typeof value === "object" && value !== null && !Array.isArray(value);

/** English text from `"Name"` or `{ en: "Name" }` (their templates are multilingual). */
const localized = (value: unknown): string => {
  if (typeof value === "string") return value.trim();
  if (!isRecord(value)) return "";
  return text(value.en) || text(Object.values(value).find((entry) => typeof entry === "string"));
};

/** The note as their files hold it: a string, `[{ text }]`, or `{ text }`. */
const theirNote = (value: unknown): string => {
  if (typeof value === "string") return value.trim();
  if (Array.isArray(value)) return value.map(theirNote).filter(Boolean).join(" ").trim();
  if (isRecord(value)) return text(value.text);
  return "";
};

/**
 * A person's answers in their file, checking all schema shapes shipped across versions.
 */
const personAnswers = (person: AnyRecord, items: { name: string; group: string }[]): Map<string, RelationshipMenuItemValue> => {
  const answers = new Map<string, RelationshipMenuItemValue>();
  const put = (key: string, raw: unknown) => {
    const value = answerValue(raw);
    const item = key.trim().toLowerCase();
    if (value && item && !answers.has(item)) answers.set(item, value);
  };
  const walk = (source: unknown) => {
    if (Array.isArray(source)) {
      source.forEach((entry, index) => {
        if (isRecord(entry)) {
          const key = text(entry.name) || text(entry.item) || text(entry.title) || text(entry.id) || items[index]?.name;
          if (key) put(key, entry.preference ?? entry.value ?? entry.answer ?? entry.level ?? entry.response);
          return;
        }
        const value = answerValue(entry);
        if (value && items[index]) answers.set(items[index].name.toLowerCase(), value);
      });
      return;
    }
    if (isRecord(source)) {
      for (const [key, entry] of Object.entries(source)) {
        if (isRecord(entry)) put(key, entry.preference ?? entry.value ?? entry.answer ?? entry.level);
        else put(key, entry);
      }
    }
  };
  for (const key of ["preferences", "preference", "answers", "answer", "response", "responses", "items", "values"]) {
    walk(person[key]);
  }
  return answers;
};

/**
 * A relationshipmenu.org menu file: `.json`, `.rmenu` or `.relationshipmenu`, any
 * schema version they've shipped. One menu per person on it; a file with no people
 * is one menu with whatever answers its items carry.
 */
export const parseRelationshipMenuFile = (input: string, fallbackTitle: string): FormatImport | null => {
  let data: unknown;
  try {
    data = JSON.parse(input);
  } catch {
    return null;
  }
  if (!isRecord(data)) return null;
  const sections = data.menu ?? data.sections ?? data.categories;
  if (!Array.isArray(sections)) return null;

  type Entry = { group: string; name: string; note: string; value?: RelationshipMenuItemValue };
  const entries: Entry[] = [];
  let skipped = 0;
  for (const section of sections) {
    if (!isRecord(section)) {
      skipped++;
      continue;
    }
    const group = localized(section.name) || localized(section.title) || "Menu";
    const items = Array.isArray(section.items) ? section.items : [];
    for (const item of items) {
      if (!isRecord(item)) {
        skipped++;
        continue;
      }
      const name = localized(item.name) || localized(item.title) || localized(item.text);
      if (!name) {
        skipped++;
        continue;
      }
      entries.push({
        group,
        name,
        note: theirNote(item.note),
        value: answerValue(item.preference ?? item.value ?? item.answer),
      });
    }
  }
  if (entries.length === 0) return null;

  const people = Array.isArray(data.people) ? data.people.filter(isRecord) : [];
  const reference = entries.map((entry) => ({ name: entry.name, group: entry.group }));
  if (people.length === 0) {
    const menu = newMenu();
    for (const entry of entries) addItem(menu, entry.group, entry.name, entry.value, entry.note);
    return { source: "relationshipmenu", menus: [{ title: fallbackTitle, menu }], skipped };
  }
  const menus = people.map((person) => {
    const menu = newMenu();
    const answers = personAnswers(person, reference);
    for (const entry of entries) {
      const value = entry.value ?? answers.get(entry.name.toLowerCase());
      addItem(menu, entry.group, entry.name, value, entry.note);
    }
    const name = localized(person.name) || localized(person.display_name) || localized(person.author) || fallbackTitle;
    const personInfo: Person = { name };
    if (!hasAnswers(menu)) {
      return { title: name, menu, person: personInfo } as ImportedMenu;
    }
    return { title: name, menu, person: personInfo } as ImportedMenu;
  });
  return { source: "relationshipmenu", menus, skipped };
};
