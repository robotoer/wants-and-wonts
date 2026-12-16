/**
 * Guided discussion agenda (spec §7b, DS-1..DS-8): topic kinds, outcomes,
 * deterministic prompts, and agenda building/ordering.
 */

import { hashString } from "../lib/hash";
import { MenuComparison } from "../model/compare";
import { answerGap, flattenComparison, GroupedItem } from "../compare/compare-insights";
import { BUCKETS, Bucket, bucketOf } from "../compare/compare-focus";
import { itemId } from "../compare/data-comparer";

export { hashString };

/**
 * Kinds of topic, in agenda order: start with something you share, then differences,
 * then conflicts, then items not everyone has answered.
 */
export type TopicKind = "celebrate" | "explore" | "conflict" | "check-in";

export type Topic = GroupedItem & {
  /** Stable id for this item (normalised group + item text). */
  key: string;
  kind: TopicKind;
  /** Where people stand on it, in finer detail than `kind` (src/compare/compare-focus.ts). */
  bucket: Bucket;
  prompts: string[];
};

export type Outcome = "agreed" | "compromise" | "revisit" | "agree-to-disagree" | "boundary";

export const OUTCOMES: { id: Outcome; label: string; hint: string }[] = [
  { id: "agreed", label: "Agreed", hint: "We're on the same page" },
  { id: "compromise", label: "Compromise", hint: "We found a middle ground" },
  { id: "revisit", label: "Revisit later", hint: "Not settled yet; come back to it" },
  { id: "agree-to-disagree", label: "Agree to disagree", hint: "Different views, and that's okay" },
  { id: "boundary", label: "Boundary", hint: "A firm limit we'll both respect" },
];

export const TOPIC_KINDS: Record<TopicKind, { label: string; intro: string }> = {
  celebrate: { label: "Shared ground", intro: "Something you both want. Start here." },
  explore: { label: "Talk about it", intro: "Your answers differ, but nobody ruled it out." },
  conflict: { label: "Conflict", intro: "Someone wants this and someone marked it Off limits." },
  "check-in": { label: "Check in", intro: "Not everyone has answered this yet." },
};

const PROMPTS: Record<TopicKind, string[]> = {
  celebrate: [
    "What does this look like for each of you, day to day?",
    "What's one way you could make more room for this?",
    "Why does this matter to you?",
    "Is there anything about this you've never said out loud?",
  ],
  explore: [
    "What does your answer mean to you? Describe it in your own words.",
    "What would make this feel more like a yes, or more comfortable, for you?",
    "Is there a version of this that would work for both of you?",
    "What's underneath your answer: a need, a worry, a past experience?",
    "How often, how much, or when would feel right?",
  ],
  conflict: [
    "Take turns: what's behind your answer? The other person only listens, then sums up what they heard.",
    "What are you worried would happen if it went the other way?",
    "Is this a firm limit for now, or something that could change with time or trust?",
    "What would respecting the 'no' look like, without the other person losing something important?",
    "Is there a smaller, related thing you could both say yes to?",
  ],
  "check-in": [
    "Would you like to answer this now, together?",
    "Is it unanswered because you're unsure, or because it doesn't apply?",
    "Should this be on both of your menus?",
  ],
};

/** Prompts for agreed items people choose to put on the agenda (CV-15). */
const AGREED_PROMPTS: Partial<Record<Bucket, string[]>> = {
  "shared-maybe": [
    "You're both unsure. What makes each of you hesitate?",
    "What would you need to know or feel first?",
    "Is there a small, low-stakes way to try it and see?",
  ],
  "shared-soft-no": [
    "You both leaned no. Is that a firm limit, or a \"not for now\"?",
    "What would make either of you more comfortable with it?",
    "Is it worth saying why, so it's understood rather than assumed?",
  ],
  "shared-no": [
    "You both ruled this out. Is it worth saying why, so it's understood?",
    "Is this a firm limit for both of you, or a 'not now'?",
  ],
};

/** How topics of a bucket are labelled when it says more than their kind. */
export const BUCKET_LABELS: Partial<Record<Bucket, { label: string; intro: string }>> = {
  "shared-maybe": { label: "Both unsure", intro: "You both answered Maybe." },
  "shared-soft-no": { label: "Both leaned no", intro: "You both answered Soft no." },
  "shared-no": { label: "Shared limit", intro: "You both marked it Off limits." },
};

/** The label for a topic: its bucket's, where that's more precise, else its kind's. */
export const topicLabel = (t: Pick<Topic, "kind" | "bucket">) => BUCKET_LABELS[t.bucket] ?? TOPIC_KINDS[t.kind];

/** Ground rules shown before the agenda. */
export const GROUND_RULES = [
  "Take turns. Whoever's speaking finishes before the other responds.",
  "Be curious, not persuasive. You're learning what the other person needs.",
  "Say \"I feel… / I need…\" rather than \"You always…\".",
  "Anyone can pause or skip a topic. Nothing has to be decided today.",
];

/** `count` prompts for a topic, chosen deterministically from its key. */
export const promptsFor = (kind: TopicKind, key: string, count = 3, bucket?: Bucket): string[] => {
  const list = (bucket && AGREED_PROMPTS[bucket]) || PROMPTS[kind];
  const start = hashString(key) % list.length;
  return Array.from({ length: Math.min(count, list.length) }, (_, i) => list[(start + i) % list.length]);
};

export const topicKey = (group: string, item: string) => `${itemId(group)}\u0000${itemId(item)}`;

const KIND_OF_BUCKET: Record<Bucket, TopicKind> = {
  conflict: "conflict",
  talk: "explore",
  degree: "explore",
  open: "check-in",
  "shared-want": "celebrate",
  "shared-maybe": "celebrate",
  "shared-soft-no": "celebrate",
  "shared-no": "celebrate",
};

/** Which items an agenda has, and in which order (CV-15, CV-17). */
export type AgendaOptions = {
  /** Which buckets are on it. */
  include: Record<Bucket, boolean>;
  /** With "Everyone wants it" not included: start with up to this many of them anyway. */
  warmUp: number;
  /** Shared ground first and conflicts last, or the reverse. */
  order: "gentle" | "hardest";
};

const BUCKET_IDS = Object.keys(BUCKETS) as Bucket[];

/** The agenda the app has always suggested: every difference, conflict and open item, and two shared wants. */
export const DEFAULT_AGENDA: AgendaOptions = {
  include: Object.fromEntries(BUCKET_IDS.map((b) => [b, ["conflict", "talk", "open", "degree"].includes(b)])) as Record<
    Bucket,
    boolean
  >,
  warmUp: 2,
  order: "gentle",
};

/**
 * The agenda for some options (DS-2, CV-15): shared wants (all of them, or up to
 * `warmUp`, Must haves first), then items everyone is unsure about, then shared
 * soft nos, then shared limits, then differences and conflicts (largest gap first),
 * then items not everyone answered; only buckets that are included. "Hardest first"
 * reverses the order of those groups. Ties keep menu order.
 */
export const agendaFor = (comparison: MenuComparison, options: AgendaOptions): Topic[] => {
  const items = flattenComparison(comparison).map((item, index) => ({ item, index, bucket: bucketOf(item.values) }));
  const inBuckets = (...buckets: Bucket[]) => items.filter((x) => buckets.includes(x.bucket) && options.include[x.bucket]);
  const byGap = (a: (typeof items)[number], b: (typeof items)[number]) =>
    (answerGap(b.item.values) ?? 0) - (answerGap(a.item.values) ?? 0) || a.index - b.index;
  const mustCount = (x: (typeof items)[number]) => x.item.values.filter((v) => v === "must-have").length;
  const wants = items
    .filter((x) => x.bucket === "shared-want")
    .sort((a, b) => mustCount(b) - mustCount(a) || a.index - b.index)
    .slice(0, options.include["shared-want"] ? undefined : options.warmUp);

  const groups = [
    wants,
    inBuckets("shared-maybe"),
    inBuckets("shared-soft-no"),
    inBuckets("shared-no"),
    inBuckets("talk", "degree").sort(byGap),
    inBuckets("conflict").sort(byGap),
    inBuckets("open"),
  ];
  const ordered = (options.order === "hardest" ? [groups[5], groups[4], groups[6], groups[3], groups[2], groups[1], groups[0]] : groups).flat();
  return ordered.map(({ item, bucket }) => {
    const key = topicKey(item.group, item.item);
    const kind = KIND_OF_BUCKET[bucket];
    return { ...item, key, kind, bucket, prompts: promptsFor(kind, key, 3, bucket) };
  });
};

/**
 * The agenda: up to `maxCelebrate` shared wants (Must have first), then every
 * difference and every conflict (largest gap first), then items not everyone
 * answered. Agreed items that aren't shared wants are left out.
 */
export const buildAgenda = (comparison: MenuComparison, maxCelebrate = 2): Topic[] =>
  agendaFor(comparison, { ...DEFAULT_AGENDA, warmUp: maxCelebrate });

/** What people wrote down for one topic. */
export type TopicRecord = { note?: string; outcome?: Outcome; followUp?: string };

/** Whether a topic has anything recorded (outcome, note, or follow-up). */
export const isTopicCovered = (record: Pick<TopicRecord, "outcome" | "note" | "followUp"> | undefined): boolean =>
  !!record && (!!record.outcome || !!record.note?.trim() || !!record.followUp?.trim());

/** Backward-compatible alias for `isTopicCovered`. */
export const isCovered = isTopicCovered;

/**
 * Storage key for a discussion between these people: stable when answers change,
 * so notes survive edits. Based on the menus' titles and names.
 */
export const discussionKey = (menus: { title: string; person?: { name?: string } }[]) =>
  `discussion:${hashString(
    menus
      .map((m) => `${m.person?.name ?? ""}\u0000${m.title}`)
      .sort()
      .join("\u0001")
  ).toString(36)}`;
