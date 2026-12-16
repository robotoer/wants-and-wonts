/**
 * Conversation links, Markdown summaries, and menu-update detection (CV-6, CV-7, CV-12, DS-7).
 */

import { hashString } from "../lib/hash";
import { decodeData, encodeData } from "../links/data-encoder";
import { DecodedCompareSlug, decodeCompareSlug, encodeMenuSlug } from "../links/compare-slug";
import { COMPARE_VALUE_LABELS, compareValueClass } from "../model/compare";
import { RelationshipMenuItemValue } from "../model/menu";
import { OUTCOMES, TOPIC_KINDS, Topic, isTopicCovered } from "./agenda";
import { parseConversation } from "./merge";
import { AREA_PROMPTS, Conversation, decodedMenus, menuNames } from "./model";
import { partsWithTopics } from "./parts";
import type { DiscussionRecord } from "./store";

/**
 * The link to a conversation. Everything is in the #hash, which browsers keep to
 * themselves: it never reaches our server or its logs, nor analytics.
 */
export const conversationLink = (origin: string, c: Conversation) => `${origin}/talk#c=${encodeData(c)}`;

/** The conversation in a link, an address hash (`#c=…`) or the bare payload; null if none. */
export const conversationFromLink = (value: string): Conversation | null => {
  const hash = value.includes("#") ? value.slice(value.indexOf("#") + 1) : value;
  const payload = new URLSearchParams(hash).get("c") ?? (hash.startsWith("c=") ? hash.slice(2) : null);
  if (!payload) return null;
  try {
    return parseConversation(decodeData(payload.replace(/ /g, "+")));
  } catch {
    return null;
  }
};

/** A short fingerprint of a conversation's content (for "already up to date"). */
export const conversationVersion = (c: Conversation) => hashString(JSON.stringify(c)).toString(36);

const DISCUSSION_ANSWER_LABEL: Record<RelationshipMenuItemValue, string> = {
  "must-have": "Must have",
  "like-to-have": "Like to have",
  maybe: "Maybe",
  "soft-no": "Soft no",
  "off-limits": "Off limits",
};

/** A plain-text (Markdown) summary of a legacy discussion record, for copying or saving (DS-7). */
export const discussionSummary = (
  agenda: Topic[],
  record: DiscussionRecord,
  names: string[],
  date = new Date(record.updatedAt)
): string => {
  const lines = [
    `# Our relationship menu discussion`,
    ``,
    `${names.join(", ")} · ${date.toLocaleDateString(undefined, { year: "numeric", month: "long", day: "numeric" })}`,
    ``,
  ];
  for (const outcome of [...OUTCOMES, { id: undefined, label: "Not settled yet", hint: "" }]) {
    const topics = agenda.filter(
      (t) => isTopicCovered(record.topics[t.key]) && record.topics[t.key]?.outcome === outcome.id
    );
    if (topics.length === 0) continue;
    lines.push(`## ${outcome.label}`, ``);
    for (const t of topics) {
      const r = record.topics[t.key]!;
      const answers = t.values
        .map((v, i) => `${names[i] ?? `Menu ${i + 1}`}: ${v ? DISCUSSION_ANSWER_LABEL[v] : v === null ? "not on menu" : "no answer"}`)
        .join("; ");
      lines.push(`- **${t.item}** (${t.group}). ${answers}`);
      if (r.note?.trim()) lines.push(`  - Notes: ${r.note.trim().replace(/\s*\n\s*/g, " ")}`);
      if (r.followUp?.trim()) lines.push(`  - Next step: ${r.followUp.trim().replace(/\s*\n\s*/g, " ")}`);
    }
    lines.push(``);
  }
  const skipped = agenda.filter((t) => !isTopicCovered(record.topics[t.key])).length;
  if (skipped > 0) lines.push(`_${skipped} topic${skipped === 1 ? "" : "s"} not discussed yet._`, ``);
  return lines.join("\n");
};

const answerText = (v: Topic["values"][number]) =>
  v ? COMPARE_VALUE_LABELS[compareValueClass(v)] : v === null ? "not on menu" : "no answer";

/**
 * The last line of every copied, downloaded or printed summary.
 */
export const SUMMARY_CREDIT = "Made with Wants & Won'ts, a free relationship menu you each fill in, then compare: https://wantsandwonts.com/";

/** The whole conversation as Markdown: parts, area notes, topics and comments (CV-12). */
export const conversationSummary = (c: Conversation, agenda: Topic[], names: string[], date = new Date(c.updatedAt)) => {
  const who = (by: number | null) => (by === null ? "Someone" : names[by] ?? `Person ${by + 1}`);
  const flat = (s: string) => s.trim().replace(/\s*\n\s*/g, " ");
  const lines = [
    `# ${c.title || "Our relationship menu conversation"}`,
    ``,
    `${names.join(", ")} · ${date.toLocaleDateString(undefined, { year: "numeric", month: "long", day: "numeric" })}`,
    ``,
  ];
  for (const outcome of [...OUTCOMES, { id: undefined, label: "Not settled yet" }]) {
    const topics = agenda.filter((t) => {
      const r = c.topics[t.key];
      return isTopicCovered(r) && r!.outcome === outcome.id;
    });
    if (topics.length === 0) continue;
    lines.push(`## ${outcome.label}`, ``);
    for (const t of topics) {
      const r = c.topics[t.key]!;
      lines.push(`- **${t.item}** (${t.group})${r.followUp?.trim() ? `. Next step: ${flat(r.followUp)}` : ""}`);
    }
    lines.push(``);
  }
  lines.push(`---`, ``);
  const parts = partsWithTopics(c.parts, agenda);
  parts.forEach(({ part, topics }, i) => {
    lines.push(`## ${part ? `Part ${i + 1}: ${part.title}` : "Not planned yet"}${part?.done ? " (done)" : ""}`, ``);
    if (part?.when) lines.push(`_Planned for ${part.when}_`, ``);
    if (part?.note?.trim()) lines.push(flat(part.note), ``);
    for (const group of [...new Set(topics.map((t) => t.group))]) {
      lines.push(`### ${group}`, ``);
      const area = c.areas[group];
      for (const [p, n] of Object.entries(area?.people ?? {})) {
        const said = AREA_PROMPTS.filter((q) => n[q.field]?.trim()).map((q) => `${q.label}: ${flat(n[q.field]!)}`);
        if (said.length) lines.push(`- **${who(Number(p))}**: ${said.join(" · ")}`);
      }
      for (const x of area?.comments ?? []) if (!x.deleted) lines.push(`- 💬 ${who(x.by)}: ${flat(x.text)}`);
      for (const t of topics.filter((t) => t.group === group)) {
        const r = c.topics[t.key];
        const outcome = OUTCOMES.find((o) => o.id === r?.outcome)?.label;
        lines.push(
          `- **${t.item}** (${TOPIC_KINDS[t.kind].label}). ${t.values.map((v, j) => `${names[j] ?? `Menu ${j + 1}`}: ${answerText(v)}`).join("; ")}${
            outcome ? ` → **${outcome}**` : ""
          }`
        );
        if (r?.meanings && Object.values(r.meanings).some((said) => said.trim())) {
          const said = Object.entries(r.meanings).map(([p, meaning]) => `${who(Number(p))}: ${flat(meaning)}`);
          lines.push(`  - What it means: ${said.join(" · ")}`);
        }
        if (r?.note?.trim()) lines.push(`  - Notes: ${flat(r.note)}`);
        if (r?.followUp?.trim()) lines.push(`  - Next step: ${flat(r.followUp)}`);
        for (const x of r?.comments ?? []) if (!x.deleted) lines.push(`  - 💬 ${who(x.by)}: ${flat(x.text)}`);
      }
      lines.push(``);
    }
  });
  lines.push(`---`, ``, SUMMARY_CREDIT, ``);
  return lines.join("\n");
};

export type MenuUpdate = { index: number; name: string; slug: string };

/** Library menus (or the link's menus) that are newer versions of the compared ones (CV-7). */
export const findMenuUpdates = (
  conversation: Conversation,
  library: { title: string; encoded: string; person?: DecodedCompareSlug["person"] }[],
  linkMenus: string[] = []
): MenuUpdate[] => {
  const slots = conversation.menus.map((m) => ({ slug: m.slug, d: decodeCompareSlug(m.slug) }));
  const same = (a?: DecodedCompareSlug | null, b?: DecodedCompareSlug | null) =>
    !!a && !!b && a.title === b.title && (a.person?.name ?? "") === (b.person?.name ?? "");
  const names = menuNames(decodedMenus(conversation));
  const candidates = [
    ...linkMenus,
    ...library.map((doc) => encodeMenuSlug(doc.title, doc.encoded, doc.person)),
  ];
  const updates: MenuUpdate[] = [];
  for (const slug of candidates) {
    const d = decodeCompareSlug(slug);
    const matching = slots.map((s, i) => (same(s.d, d) ? i : -1)).filter((i) => i !== -1);
    // Only when it clearly belongs to one person's slot, and differs from it.
    if (matching.length !== 1) continue;
    const index = matching[0];
    if (slots[index].slug === slug || updates.some((u) => u.index === index)) continue;
    updates.push({ index, name: names[index], slug });
  }
  return updates;
};
