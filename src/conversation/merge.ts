/**
 * Untrusted conversation parsing/sanitization (CV-9) and deterministic CRDT-style
 * merging of two copies of the same conversation (CV-8).
 */

import { BUCKETS, Bucket } from "../compare/compare-focus";
import { canonicalJson, createDict } from "../lib/dict";
import { decodeCompareSlug } from "../links/compare-slug";
import { MENU_ID_PATTERN } from "../menu/menu-id";
import { OUTCOMES, Outcome } from "./agenda";
import { SavedCoachGuide, loadSavedGuide } from "./coach-guide";
import {
  AREA_PROMPTS,
  AreaEntry,
  CONVERSATION_LIMITS,
  Comment,
  Conversation,
  ConversationSettings,
  DEFAULT_SETTINGS,
  MenuSlot,
  Part,
  PersonAreaNotes,
  TopicEntry,
  sortComments,
  sortParts,
} from "./model";

const text = (v: unknown, max: number): string | undefined =>
  typeof v === "string" && v.length > 0 ? v.slice(0, max) : undefined;
export const sanitizeTime = (v: unknown): number =>
  typeof v === "number" && Number.isFinite(v) && v >= 0 ? Math.floor(v) : 0;
const isId = (v: unknown): v is string => typeof v === "string" && MENU_ID_PATTERN.test(v);

const parseComments = (raw: unknown): Comment[] => {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: Comment[] = [];
  for (const c of raw) {
    if (!c || typeof c !== "object" || !isId(c.id) || seen.has(c.id)) continue;
    seen.add(c.id);
    const by = Number.isInteger(c.by) && c.by >= 0 && c.by < CONVERSATION_LIMITS.menus ? c.by : null;
    if (c.deleted === true) out.push({ id: c.id, by, text: "", at: sanitizeTime(c.at), deleted: true });
    else {
      const t = text(c.text, CONVERSATION_LIMITS.comment);
      if (t) out.push({ id: c.id, by, text: t, at: sanitizeTime(c.at) });
    }
  }
  return sortComments(out).slice(-CONVERSATION_LIMITS.commentsPerTarget);
};

export const parseTopic = (raw: unknown): TopicEntry | null => {
  if (!raw || typeof raw !== "object") return null;
  const v = raw as Record<string, unknown>;
  const outcome = OUTCOMES.some((o) => o.id === v.outcome) ? (v.outcome as Outcome) : undefined;
  const note = text(v.note, CONVERSATION_LIMITS.note);
  const followUp = text(v.followUp, CONVERSATION_LIMITS.followUp);
  const meanings = createDict<string>();
  if (v.meanings && typeof v.meanings === "object" && !Array.isArray(v.meanings)) {
    for (const [k, value] of Object.entries(v.meanings as Record<string, unknown>)) {
      const said = text(value, CONVERSATION_LIMITS.meaning);
      if (said && /^\d{1,2}$/.test(k) && Number(k) < CONVERSATION_LIMITS.menus) meanings[k] = said;
    }
  }
  return {
    ...(note ? { note } : {}),
    ...(Object.keys(meanings).length ? { meanings } : {}),
    ...(outcome ? { outcome } : {}),
    ...(followUp ? { followUp } : {}),
    updatedAt: sanitizeTime(v.updatedAt),
    comments: parseComments(v.comments),
  };
};

const parseArea = (raw: unknown): AreaEntry | null => {
  if (!raw || typeof raw !== "object") return null;
  const v = raw as Record<string, unknown>;
  const people = createDict<PersonAreaNotes>();
  if (v.people && typeof v.people === "object") {
    for (const [k, p] of Object.entries(v.people as Record<string, unknown>)) {
      if (!/^[0-7]$/.test(k) || !p || typeof p !== "object") continue;
      const n = p as Record<string, unknown>;
      const notes: PersonAreaNotes = { updatedAt: sanitizeTime(n.updatedAt) };
      for (const { field } of AREA_PROMPTS) {
        const t = text(n[field], CONVERSATION_LIMITS.note);
        if (t) notes[field] = t;
      }
      people[k] = notes;
    }
  }
  return { people, comments: parseComments(v.comments) };
};

const parsePart = (raw: unknown): Part | null => {
  if (!raw || typeof raw !== "object") return null;
  const v = raw as Record<string, unknown>;
  if (!isId(v.id)) return null;
  const keys = Array.isArray(v.topicKeys)
    ? [...new Set(v.topicKeys.filter((k): k is string => typeof k === "string" && k.length <= 400))].slice(
        0,
        CONVERSATION_LIMITS.topicKeys
      )
    : [];
  const when = typeof v.when === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v.when) ? v.when : undefined;
  const note = text(v.note, CONVERSATION_LIMITS.note);
  return {
    id: v.id,
    order: typeof v.order === "number" && Number.isFinite(v.order) ? v.order : 0,
    title: text(v.title, CONVERSATION_LIMITS.partTitle) ?? "Part",
    topicKeys: keys,
    ...(when ? { when } : {}),
    ...(v.done === true ? { done: true } : {}),
    ...(note ? { note } : {}),
    updatedAt: sanitizeTime(v.updatedAt),
  };
};

const BUCKET_IDS = Object.keys(BUCKETS) as Bucket[];

const parseSettings = (raw: unknown): ConversationSettings | undefined => {
  if (!raw || typeof raw !== "object") return undefined;
  const v = raw as Record<string, unknown>;
  const include = { ...DEFAULT_SETTINGS.include };
  if (v.include && typeof v.include === "object") {
    for (const b of BUCKET_IDS) {
      const on = (v.include as Record<string, unknown>)[b];
      if (typeof on === "boolean") include[b] = on;
    }
  }
  const warmUp =
    typeof v.warmUp === "number" && Number.isFinite(v.warmUp)
      ? Math.max(0, Math.min(5, Math.floor(v.warmUp)))
      : DEFAULT_SETTINGS.warmUp;
  return {
    include,
    warmUp,
    order: v.order === "hardest" ? "hardest" : "gentle",
    menuNotes: v.menuNotes === "highlight" || v.menuNotes === "hide" ? v.menuNotes : "show",
    prompts: typeof v.prompts === "boolean" ? v.prompts : true,
    updatedAt: sanitizeTime(v.updatedAt),
  };
};

/** A conversation from storage or a link, cleaned up; null if it isn't one (CV-9). */
export const parseConversation = (raw: unknown): Conversation | null => {
  if (!raw || typeof raw !== "object") return null;
  const v = raw as Record<string, unknown>;
  if (v.kind !== "conversation" || v.version !== 1 || !isId(v.id)) return null;
  const menus = Array.isArray(v.menus)
    ? v.menus
        .filter((m): m is MenuSlot => !!m && typeof m === "object" && typeof (m as MenuSlot).slug === "string")
        .filter((m) => m.slug.length < 200_000 && decodeCompareSlug(m.slug) !== null)
        .slice(0, CONVERSATION_LIMITS.menus)
        .map((m) => ({ slug: m.slug, updatedAt: sanitizeTime(m.updatedAt) }))
    : [];
  if (menus.length < 2) return null;
  const topics = createDict<TopicEntry>();
  for (const [k, t] of Object.entries((v.topics as Record<string, unknown>) ?? {})) {
    const parsed = k.length <= 400 ? parseTopic(t) : null;
    if (parsed) topics[k] = parsed;
  }
  const areas = createDict<AreaEntry>();
  for (const [k, a] of Object.entries((v.areas as Record<string, unknown>) ?? {})) {
    const parsed = k.length <= 400 ? parseArea(a) : null;
    if (parsed) areas[k] = parsed;
  }
  const seenParts = new Set<string>();
  const parts = (Array.isArray(v.parts) ? v.parts : [])
    .map(parsePart)
    .filter((p): p is Part => p !== null && !seenParts.has(p.id) && (seenParts.add(p.id), true))
    .slice(0, CONVERSATION_LIMITS.parts);
  const coach = loadSavedGuide(v.coach);
  const settings = parseSettings(v.settings);
  const createdAt = sanitizeTime(v.createdAt);
  return {
    kind: "conversation",
    version: 1,
    id: v.id,
    title: text(v.title, CONVERSATION_LIMITS.title) ?? "Conversation",
    titleUpdatedAt: sanitizeTime(v.titleUpdatedAt),
    createdAt,
    updatedAt: Math.max(createdAt, sanitizeTime(v.updatedAt)),
    menus,
    parts: sortParts(parts),
    topics,
    areas,
    ...(coach ? { coach } : {}),
    ...(settings ? { settings } : {}),
  };
};

/** JSON with keys sorted, so equal values always compare equal (for tie-breaks). */
export const canonical = canonicalJson;

/** The later of two values by time; on a tie, a fixed choice so both sides agree. */
const later = <T extends { updatedAt: number }>(a: T | undefined, b: T | undefined): T | undefined => {
  if (!a) return b;
  if (!b) return a;
  if (a.updatedAt !== b.updatedAt) return a.updatedAt > b.updatedAt ? a : b;
  return canonical(a) >= canonical(b) ? a : b;
};

/** Every comment from both sides; a deletion on either side wins. */
const mergeComments = (a: Comment[], b: Comment[]): Comment[] => {
  const byId = new Map<string, Comment>();
  for (const c of [...a, ...b]) {
    const prev = byId.get(c.id);
    if (!prev) byId.set(c.id, c);
    else if (c.deleted && !prev.deleted) byId.set(c.id, c);
    else if (!!c.deleted === !!prev.deleted && canonical(c) > canonical(prev)) byId.set(c.id, c);
  }
  return sortComments([...byId.values()]).slice(-CONVERSATION_LIMITS.commentsPerTarget);
};

const mergeMaps = <T>(a: Record<string, T>, b: Record<string, T>, merge: (x?: T, y?: T) => T) => {
  const out = createDict<T>();
  for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) out[k] = merge(a[k], b[k]);
  return out;
};

const fieldsOf = ({ comments: _c, ...rest }: TopicEntry) => rest;

/**
 * Two copies of the same conversation combined: for each menu, part, topic and
 * person's area notes, the most recently changed version wins; comments from both
 * are kept. Commutative and idempotent.
 */
export const mergeConversations = (a: Conversation, b: Conversation): Conversation => {
  if (a.id !== b.id) throw new Error("Not the same conversation");
  const title = later({ updatedAt: a.titleUpdatedAt, t: a.title }, { updatedAt: b.titleUpdatedAt, t: b.title })!;
  const menus = Array.from({ length: Math.max(a.menus.length, b.menus.length) }, (_, i) => later(a.menus[i], b.menus[i])!);
  const parts = mergeMaps(
    Object.fromEntries(a.parts.map((p) => [p.id, p])),
    Object.fromEntries(b.parts.map((p) => [p.id, p])),
    (x, y) => later(x, y)!
  );
  const topics = mergeMaps(a.topics, b.topics, (x, y) => {
    if (!x || !y) return (x ?? y)!;
    const fields = later({ ...fieldsOf(x) }, { ...fieldsOf(y) })!;
    return { ...fields, comments: mergeComments(x.comments, y.comments) };
  });
  const areas = mergeMaps(a.areas, b.areas, (x, y) => {
    if (!x || !y) return (x ?? y)!;
    return { people: mergeMaps(x.people, y.people, (p, q) => later(p, q)!), comments: mergeComments(x.comments, y.comments) };
  });
  const coach =
    a.coach && b.coach
      ? later({ ...a.coach, updatedAt: a.coach.createdAt }, { ...b.coach, updatedAt: b.coach.createdAt })!
      : a.coach ?? b.coach;
  const { updatedAt: _u, ...coachFields } = (coach ?? {}) as SavedCoachGuide & { updatedAt?: number };
  const settings = later(a.settings, b.settings);
  return {
    kind: "conversation",
    version: 1,
    id: a.id,
    title: title.t,
    titleUpdatedAt: title.updatedAt,
    createdAt: Math.min(a.createdAt, b.createdAt),
    updatedAt: Math.max(a.updatedAt, b.updatedAt),
    menus,
    parts: sortParts(Object.values(parts)),
    topics,
    areas,
    ...(coach ? { coach: coachFields as SavedCoachGuide } : {}),
    ...(settings ? { settings } : {}),
  };
};

/** What a merge brought in: comments and notes that weren't in `before`. */
export const mergeNews = (before: Conversation, after: Conversation) => {
  const ids = (c: Conversation) =>
    new Set(
      [...Object.values(c.topics), ...Object.values(c.areas)].flatMap((t) => t.comments.filter((x) => !x.deleted).map((x) => x.id))
    );
  const had = ids(before);
  const comments = [...ids(after)].filter((id) => !had.has(id)).length;
  let notes = 0;
  for (const [k, t] of Object.entries(after.topics)) if (t.updatedAt > (before.topics[k]?.updatedAt ?? 0)) notes++;
  for (const [k, a] of Object.entries(after.areas))
    for (const [p, n] of Object.entries(a.people)) if (n.updatedAt > (before.areas[k]?.people[p]?.updatedAt ?? 0)) notes++;
  const menus = after.menus.filter((m, i) => m.updatedAt > (before.menus[i]?.updatedAt ?? 0)).length;
  return { comments, notes, menus };
};
