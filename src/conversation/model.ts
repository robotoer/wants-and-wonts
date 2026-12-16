/**
 * Core conversation data model and pure immutable mutations (spec §7c, CV-1…).
 */

import { compareMenus } from "../compare/data-comparer";
import { BUCKETS, Bucket, bucketOf } from "../compare/compare-focus";
import { createDict } from "../lib/dict";
import { DecodedCompareSlug, decodeCompareSlug, normalizeCompareEntry } from "../links/compare-slug";
import { newMenuId } from "../menu/menu-id";
import { AgendaOptions, DEFAULT_AGENDA, Outcome, Topic, agendaFor, discussionKey } from "./agenda";
import type { SavedCoachGuide } from "./coach-guide";

/** A comment left on a topic or an area, for the others to read later. */
export type Comment = {
  id: string;
  /** Who wrote it: a column of the comparison (0 = first menu), or null if unknown. */
  by: number | null;
  text: string;
  at: number;
  /** Removed by its writer; kept (without text) so a merge doesn't bring it back. */
  deleted?: boolean;
};

/** What was said and decided about one topic (an item). */
export type TopicEntry = {
  note?: string;
  /**
   * What each person means by this item, keyed by column ("0", "1", …) (CV-19).
   */
  meanings?: Record<string, string>;
  outcome?: Outcome;
  followUp?: string;
  /** When note, outcome or follow-up last changed (they merge together). */
  updatedAt: number;
  comments: Comment[];
};

/** One person's notes on an area, in three prompts (CV-5). */
export type PersonAreaNotes = {
  matters?: string;
  unsure?: string;
  helps?: string;
  updatedAt: number;
};

export const AREA_PROMPTS: { field: "matters" | "unsure" | "helps"; label: string; placeholder: string }[] = [
  { field: "matters", label: "What matters most to me here", placeholder: "e.g. Feeling chosen, time that's just ours" },
  { field: "unsure", label: "What I'm unsure or worried about", placeholder: "e.g. I'm not sure how often feels right yet" },
  { field: "helps", label: "What would help me", placeholder: "e.g. Talking about it before, not in the moment" },
];

/** Everything about one area (a group of the menu). */
export type AreaEntry = {
  /** Per person, keyed by column ("0", "1", …). */
  people: Record<string, PersonAreaNotes>;
  comments: Comment[];
};

/** A part of the conversation: some topics to talk through in one sitting (CV-3). */
export type Part = {
  id: string;
  order: number;
  title: string;
  topicKeys: string[];
  /** A date (YYYY-MM-DD) people picked for it, if any. */
  when?: string;
  done?: boolean;
  note?: string;
  updatedAt: number;
};

/** How notes from each person's menu show on a topic (CV-16). */
export type MenuNotesView = "show" | "highlight" | "hide";

/**
 * How this conversation is set up (CV-15…CV-17): what's on the agenda, in which
 * order, how menu notes show, and whether suggested questions do.
 */
export type ConversationSettings = AgendaOptions & {
  menuNotes: MenuNotesView;
  prompts: boolean;
  updatedAt: number;
};

export const DEFAULT_SETTINGS: Omit<ConversationSettings, "updatedAt"> = {
  ...DEFAULT_AGENDA,
  menuNotes: "show",
  prompts: true,
};

/** A conversation's settings, or the defaults (the agenda it has always had). */
export const settingsOf = (c: Pick<Conversation, "settings">): ConversationSettings =>
  c.settings ?? { ...DEFAULT_SETTINGS, updatedAt: 0 };

/** One compared menu: its link slug, and when it was last replaced. */
export type MenuSlot = { slug: string; updatedAt: number };

export type Conversation = {
  kind: "conversation";
  version: 1;
  /** Random, like menu ids; the same in every copy of this conversation. */
  id: string;
  title: string;
  titleUpdatedAt: number;
  createdAt: number;
  updatedAt: number;
  menus: MenuSlot[];
  parts: Part[];
  topics: Record<string, TopicEntry>;
  areas: Record<string, AreaEntry>;
  coach?: SavedCoachGuide;
  /** Absent until someone changes a setting. */
  settings?: ConversationSettings;
};

export const CONVERSATION_LIMITS = {
  title: 120,
  note: 4000,
  meaning: 400,
  followUp: 400,
  partTitle: 120,
  comment: 1000,
  commentsPerTarget: 300,
  parts: 60,
  menus: 8,
  topicKeys: 400,
};

export const sortParts = (parts: Part[]) => [...parts].sort((a, b) => a.order - b.order || (a.id < b.id ? -1 : 1));
export const sortComments = (list: Comment[]) => [...list].sort((a, b) => a.at - b.at || (a.id < b.id ? -1 : 1));

/** The names in a comparison: each menu's person, else its title. */
export const menuNames = (menus: DecodedCompareSlug[]) =>
  menus.map((d) => d.person?.name || d.title || "Untitled menu");

/** The menus that decode, in order. */
export const decodedMenus = (c: Pick<Conversation, "menus">): DecodedCompareSlug[] =>
  c.menus.map((m) => decodeCompareSlug(m.slug)).filter((d): d is DecodedCompareSlug => d !== null);

/** The agenda for a conversation's current menus and settings (CV-15). */
export const conversationAgenda = (c: Pick<Conversation, "menus" | "settings">): Topic[] => {
  const menus = decodedMenus(c);
  return menus.length >= 2 ? agendaFor(compareMenus(menus.map((d) => d.menu)), settingsOf(c)) : [];
};

/** A new conversation about these menu slugs (or links). */
export const newConversation = (entries: string[], now = Date.now(), id = newMenuId()): Conversation => {
  const slugs = entries.map(normalizeCompareEntry).filter((e) => decodeCompareSlug(e) !== null);
  const names = menuNames(slugs.map((s) => decodeCompareSlug(s)!));
  return {
    kind: "conversation",
    version: 1,
    id,
    title: names.join(" & ").slice(0, CONVERSATION_LIMITS.title),
    titleUpdatedAt: now,
    createdAt: now,
    updatedAt: now,
    menus: slugs.slice(0, CONVERSATION_LIMITS.menus).map((slug) => ({ slug, updatedAt: now })),
    parts: [],
    topics: createDict<TopicEntry>(),
    areas: createDict<AreaEntry>(),
  };
};

/** Which saved conversation a set of menus belongs to: the same people and titles (CV-2). */
export const matchKeyFor = (menus: DecodedCompareSlug[]) => discussionKey(menus);
export const matchKey = (c: Pick<Conversation, "menus">) => matchKeyFor(decodedMenus(c));

const BUCKET_IDS = Object.keys(BUCKETS) as Bucket[];

/** How many of the conversation's items are in each bucket, for the settings (CV-15). */
export const bucketCounts = (c: Pick<Conversation, "menus">): Record<Bucket, number> => {
  const counts = Object.fromEntries(BUCKET_IDS.map((k) => [k, 0])) as Record<Bucket, number>;
  const menus = decodedMenus(c);
  if (menus.length < 2) return counts;
  for (const group of Object.values(compareMenus(menus.map((d) => d.menu)))) {
    for (const item of group) counts[bucketOf(item.values)]++;
  }
  return counts;
};

const touch = (c: Conversation, now: number, change: Partial<Conversation>): Conversation => ({
  ...c,
  ...change,
  updatedAt: Math.max(now, c.updatedAt),
});

/** Changes some settings (CV-15…CV-17). */
export const updateSettings = (
  c: Conversation,
  change: Partial<Omit<ConversationSettings, "updatedAt">>,
  now = Date.now()
): Conversation => touch(c, now, { settings: { ...settingsOf(c), ...change, updatedAt: now } });

export const setTitle = (c: Conversation, title: string, now = Date.now()) =>
  touch(c, now, { title: title.slice(0, CONVERSATION_LIMITS.title), titleUpdatedAt: now });

export const updateTopic = (
  c: Conversation,
  key: string,
  change: Partial<Pick<TopicEntry, "note" | "outcome" | "followUp">>,
  now = Date.now()
) => {
  const topics = createDict<TopicEntry>(c.topics);
  const prev = topics[key] ?? { updatedAt: 0, comments: [] };
  topics[key] = { ...prev, ...change, updatedAt: now };
  return touch(c, now, { topics });
};

/**
 * CV-19: what one person means by a topic's item. Kept per person, so each side
 * writes their own and both are shown side by side.
 */
export const setMeaning = (c: Conversation, key: string, person: number, said: string, now = Date.now()) => {
  const topics = createDict<TopicEntry>(c.topics);
  const prev = topics[key] ?? { updatedAt: 0, comments: [] };
  const meanings = createDict<string>(prev.meanings);
  const trimmed = said.slice(0, CONVERSATION_LIMITS.meaning);
  if (trimmed.trim()) meanings[String(person)] = trimmed;
  else delete meanings[String(person)];
  topics[key] = {
    ...prev,
    ...(Object.keys(meanings).length ? { meanings } : { meanings: undefined }),
    updatedAt: now,
  };
  return touch(c, now, { topics });
};

export const updateAreaNotes = (
  c: Conversation,
  area: string,
  person: number,
  change: Partial<Omit<PersonAreaNotes, "updatedAt">>,
  now = Date.now()
) => {
  const areas = createDict<AreaEntry>(c.areas);
  const prev = areas[area] ?? { people: createDict<PersonAreaNotes>(), comments: [] };
  const people = createDict<PersonAreaNotes>(prev.people);
  people[String(person)] = { ...people[String(person)], ...change, updatedAt: now };
  areas[area] = { ...prev, people };
  return touch(c, now, { areas });
};

/** Where a comment goes: a topic (by key) or an area (by group name). */
export type CommentTarget = { topic: string } | { area: string };

const withComments = (c: Conversation, target: CommentTarget, edit: (list: Comment[]) => Comment[], now: number) => {
  if ("topic" in target) {
    const topics = createDict<TopicEntry>(c.topics);
    const prev = topics[target.topic] ?? { updatedAt: 0, comments: [] };
    topics[target.topic] = { ...prev, comments: edit(prev.comments) };
    return touch(c, now, { topics });
  }
  const areas = createDict<AreaEntry>(c.areas);
  const prev = areas[target.area] ?? { people: createDict<PersonAreaNotes>(), comments: [] };
  areas[target.area] = { ...prev, comments: edit(prev.comments) };
  return touch(c, now, { areas });
};

export const addComment = (
  c: Conversation,
  target: CommentTarget,
  by: number | null,
  body: string,
  now = Date.now(),
  id = newMenuId()
) => {
  const t = body.trim().slice(0, CONVERSATION_LIMITS.comment);
  if (!t) return c;
  return withComments(c, target, (list) => [...list, { id, by, text: t, at: now }].slice(-CONVERSATION_LIMITS.commentsPerTarget), now);
};

export const deleteComment = (c: Conversation, target: CommentTarget, id: string, now = Date.now()) =>
  withComments(c, target, (list) => list.map((x) => (x.id === id ? { id: x.id, by: x.by, text: "", at: x.at, deleted: true } : x)), now);

export const commentsFor = (c: Conversation, target: CommentTarget): Comment[] =>
  ("topic" in target ? c.topics[target.topic]?.comments : c.areas[target.area]?.comments) ?? [];

export const setParts = (c: Conversation, parts: Part[], now = Date.now()) => touch(c, now, { parts: sortParts(parts) });

export const updatePart = (c: Conversation, id: string, change: Partial<Omit<Part, "id">>, now = Date.now()) =>
  setParts(c, c.parts.map((p) => (p.id === id ? { ...p, ...change, updatedAt: now } : p)), now);

/** Moves a topic to another part (out of whichever part had it). */
export const moveTopic = (c: Conversation, key: string, toPart: string, now = Date.now()) =>
  setParts(
    c,
    c.parts.map((p) => {
      const has = p.topicKeys.includes(key);
      if (p.id === toPart && !has) return { ...p, topicKeys: [...p.topicKeys, key], updatedAt: now };
      if (p.id !== toPart && has) return { ...p, topicKeys: p.topicKeys.filter((k) => k !== key), updatedAt: now };
      return p;
    }),
    now
  );

/** Replaces one menu (a newer version of the same person's menu, CV-7). */
export const replaceMenu = (c: Conversation, index: number, slug: string, now = Date.now()) => {
  if (!decodeCompareSlug(slug) || index < 0 || index >= c.menus.length) return c;
  const menus = c.menus.map((m, i) => (i === index ? { slug: normalizeCompareEntry(slug), updatedAt: now } : m));
  return touch(c, now, { menus });
};

export const saveCoachGuide = (c: Conversation, guide: SavedCoachGuide, now = Date.now()) => touch(c, now, { coach: guide });
