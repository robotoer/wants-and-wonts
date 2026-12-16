/**
 * Splitting a conversation's agenda into multi-sitting parts and computing
 * area-level insights (spec CV-3, CV-4).
 */

import { compareMenus } from "../compare/data-comparer";
import { compareInsights, GroupSummary } from "../compare/compare-insights";
import { newMenuId } from "../menu/menu-id";
import { AgendaOptions, Topic } from "./agenda";
import { CONVERSATION_LIMITS, Conversation, Part, decodedMenus } from "./model";

/**
 * The agenda in parts of at most `perPart` topics, keeping each area together where
 * it fits. Areas go easiest first (most shared, fewest conflicts), as in the agenda,
 * or hardest first when the conversation is set up that way (CV-17).
 */
export const suggestParts = (
  agenda: Topic[],
  perPart = 6,
  now = Date.now(),
  makeId = newMenuId,
  order: AgendaOptions["order"] = "gentle"
): Part[] => {
  const areas: { group: string; topics: Topic[]; hardness: number; first: number; checkInOnly: boolean }[] = [];
  agenda.forEach((t, i) => {
    let area = areas.find((a) => a.group === t.group);
    if (!area) areas.push((area = { group: t.group, topics: [], hardness: 0, first: i, checkInOnly: true }));
    area.topics.push(t);
    if (t.kind !== "check-in") area.checkInOnly = false;
    area.hardness += t.kind === "conflict" ? 3 : t.kind === "explore" ? 1 : t.kind === "check-in" ? 0.5 : 0;
  });
  const sign = order === "hardest" ? -1 : 1;
  areas.sort(
    (a, b) =>
      Number(a.checkInOnly) - Number(b.checkInOnly) ||
      sign * (a.hardness / a.topics.length - b.hardness / b.topics.length) ||
      a.first - b.first
  );

  const parts: { groups: string[]; keys: string[] }[] = [];
  for (const area of areas) {
    for (let i = 0; i < area.topics.length; i += perPart) {
      const chunk = area.topics.slice(i, i + perPart).map((t) => t.key);
      const last = parts[parts.length - 1];
      if (last && i === 0 && last.keys.length + chunk.length <= perPart) {
        last.keys.push(...chunk);
        last.groups.push(area.group);
      } else parts.push({ groups: [area.group], keys: chunk });
    }
  }
  return parts.map((p, i) => ({
    id: makeId(),
    order: i,
    title: p.groups.join(", ").slice(0, CONVERSATION_LIMITS.partTitle),
    topicKeys: p.keys,
    updatedAt: now,
  }));
};

/**
 * The parts with the current agenda's topics: keys no longer in the agenda (menus
 * changed) are left out, and topics in no part go into a final "Not planned yet".
 */
export const partsWithTopics = (parts: Part[], agenda: Topic[]): { part: Part | null; topics: Topic[] }[] => {
  const byKey = new Map(agenda.map((t) => [t.key, t]));
  const placed = new Set<string>();
  const out: { part: Part | null; topics: Topic[] }[] = parts.map((part) => {
    const topics = part.topicKeys.map((k) => byKey.get(k)).filter((t): t is Topic => !!t && !placed.has(t.key));
    topics.forEach((t) => placed.add(t.key));
    return { part, topics };
  });
  const rest = agenda.filter((t) => !placed.has(t.key));
  if (rest.length > 0) out.push({ part: null, topics: rest });
  return out;
};

/** Minutes to set aside for some topics: about four each, at least ten. */
export const minutesFor = (topicCount: number) => Math.max(10, topicCount * 4);

/** Plain sentences about how an area's answers line up. No verdicts, just counts. */
export const areaInsights = (summary: GroupSummary, topics: Topic[], names: string[]): string[] => {
  const lines: string[] = [];
  const answered = summary.total - summary.open;
  if (summary.alignment !== null) {
    lines.push(`You agree on ${summary.agree} of the ${answered} item${answered === 1 ? "" : "s"} everyone answered here.`);
  }
  if (summary.bothWant > 0) lines.push(`${summary.bothWant} shared want${summary.bothWant === 1 ? "" : "s"}: a good place to start.`);
  const conflicts = topics.filter((t) => t.kind === "conflict");
  if (conflicts.length > 0) {
    lines.push(
      `${conflicts.length} conflict${conflicts.length === 1 ? "" : "s"} (someone marked it Off limits): ${conflicts
        .map((t) => t.item)
        .slice(0, 3)
        .join(", ")}${conflicts.length > 3 ? "…" : ""}. Off limits is a complete answer; talk about what's behind it, not whether to change it.`
    );
  }
  const explore = topics.filter((t) => t.kind === "explore");
  if (explore.length > 0) {
    lines.push(`${explore.length} difference${explore.length === 1 ? "" : "s"} where nobody said no, worth exploring.`);
  }
  if (summary.open > 0) lines.push(`${summary.open} item${summary.open === 1 ? " isn't" : "s aren't"} answered by everyone yet.`);
  const musts = names.map((_, i) => topics.filter((t) => t.values[i] === "must-have").length);
  const max = Math.max(0, ...musts);
  if (max > 0 && musts.filter((m) => m === max).length === 1 && names.length > 1) {
    lines.push(`${names[musts.indexOf(max)]} has the most Must haves in this area (${max}).`);
  }
  return lines;
};

/** Each area of the agenda with its summary, in agenda order. */
export const agendaAreas = (c: Pick<Conversation, "menus">, agenda: Topic[]) => {
  const menus = decodedMenus(c);
  const insights = compareInsights(compareMenus(menus.map((d) => d.menu)), menus.length);
  const groups = [...new Set(agenda.map((t) => t.group))];
  return groups.map((group) => ({
    group,
    summary: insights.byGroup.find((g) => g.group === group)!,
    topics: agenda.filter((t) => t.group === group),
  }));
};
