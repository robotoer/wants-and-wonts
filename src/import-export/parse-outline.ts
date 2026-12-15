/**
 * Markdown, Notion, and plain-text outline parser (spec SV-16).
 */

import { RelationshipMenuItemValue } from "../model/menu";
import { FormatImport, addItem, answerValue, newMenu } from "./answer-words";

const BULLET = /^\s*(?:[-*+•·▪▫◦]|\[[ xX✓]?\]|[☐☑□✓✔])?\s*/;

/** A trailing or leading answer written next to an item, in any of the usual shapes. */
const splitAnswer = (raw: string): { item: string; value?: RelationshipMenuItemValue } => {
  const line = raw.trim();
  const patterns: RegExp[] = [
    /^(.*?)\s*[-–—:|]\s*(.+)$/,
    /^(.*?)\s*\((must[- ]?have|like[- ]?to[- ]?have|maybe|soft[- ]?no|off[- ]?limits)[^)]*\)$/i,
    /^(.*?)\s*\[([^\]]+)\]$/,
    /^(.+?)\s+\((.*?)\)$/,
  ];
  for (const pattern of patterns) {
    const match = line.match(pattern);
    if (!match) continue;
    const value = answerValue(match[2]);
    if (value) return { item: match[1].trim(), value };
  }
  const words = line.split(/\s+/);
  const tail = answerValue(words.slice(-2).join(" "));
  if (tail && words.length > 2) return { item: words.slice(0, -2).join(" "), value: tail };
  const last = answerValue(words[words.length - 1]);
  if (last && words.length > 1) return { item: words.slice(0, -1).join(" "), value: last };
  return { item: line };
};

/**
 * A pasted outline: "## Group" lines with bullets or lines under them, and answers
 * written at the end of an item ("Weekly time together — must have").
 * A line with no bullet that ends in a colon is a group too.
 */
export const parseOutline = (input: string, fallbackTitle: string): FormatImport | null => {
  const lines = input.replace(/\r\n?/g, "\n").split("\n");
  const menu = newMenu();
  let group = "";
  let skipped = 0;
  let items = 0;
  for (const raw of lines) {
    const line = raw.trimEnd();
    if (!line.trim()) continue;
    const heading = line.match(/^#{1,6}\s+(.+?)\s*#*$/);
    if (heading) {
      group = heading[1].trim();
      continue;
    }
    const isBullet = /^\s*(?:[-*+•·▪▫◦]|\[[ xX✓]?\]|[☐☑□✓✔])\s*/.test(line);
    const body = line.replace(BULLET, "").trim();
    if (!body) continue;
    if (!isBullet && /:$/.test(body) && body.length <= 60) {
      group = body.replace(/:$/, "").trim();
      continue;
    }
    const { item, value } = splitAnswer(body);
    if (!item) {
      skipped++;
      continue;
    }
    addItem(menu, group, item, value);
    items++;
  }
  if (items === 0) return null;
  return { source: "outline", menus: [{ title: fallbackTitle, menu }], skipped };
};
