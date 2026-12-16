/**
 * Browser storage for conversations and legacy discussions, plus a reactive
 * subscription hook (`useConversations`) that stays in sync across components
 * and browser tabs.
 */

import { useEffect, useState } from "react";
import { createDict } from "../lib/dict";
import { DecodedCompareSlug } from "../links/compare-slug";
import { OUTCOMES, TopicRecord, discussionKey } from "./agenda";
import { SavedCoachGuide, loadSavedGuide } from "./coach-guide";
import { parseConversation, parseTopic, sanitizeTime } from "./merge";
import { Conversation, decodedMenus, matchKey, matchKeyFor, updateTopic } from "./model";

// ---- Legacy discussions (DS-5, DS-6) ----

/** A discussion's notes, saved in this browser. */
export type DiscussionRecord = {
  version: 1;
  startedAt: number;
  updatedAt: number;
  topics: Record<string, TopicRecord>;
  /** Questions prepared by the AI coach, if anyone asked for them (CO-10). */
  coach?: SavedCoachGuide;
};

export const emptyRecord = (now: number): DiscussionRecord => ({
  version: 1,
  startedAt: now,
  updatedAt: now,
  topics: createDict(),
});

export const loadDiscussion = (key: string): DiscussionRecord | null => {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed?.version !== 1 || typeof parsed.topics !== "object" || !parsed.topics) return null;
    const topics: Record<string, TopicRecord> = createDict();
    for (const [k, v] of Object.entries(parsed.topics as Record<string, TopicRecord>)) {
      if (!v || typeof v !== "object") continue;
      const outcome = OUTCOMES.some((o) => o.id === v.outcome) ? v.outcome : undefined;
      topics[k] = {
        ...(typeof v.note === "string" ? { note: v.note } : {}),
        ...(outcome ? { outcome } : {}),
        ...(typeof v.followUp === "string" ? { followUp: v.followUp } : {}),
      };
    }
    const coach = loadSavedGuide(parsed.coach);
    return {
      version: 1,
      startedAt: Number(parsed.startedAt) || Date.now(),
      updatedAt: Number(parsed.updatedAt) || Date.now(),
      topics,
      ...(coach ? { coach } : {}),
    };
  } catch {
    return null;
  }
};

export const saveDiscussion = (key: string, record: DiscussionRecord) => {
  try {
    localStorage.setItem(key, JSON.stringify(record));
  } catch (e) {
    console.error("Couldn't save discussion notes:", e);
  }
};

// ---- Conversations (this browser) ----

export const CONVERSATION_PREFIX = "conversation:";
export const conversationKey = (id: string) => `${CONVERSATION_PREFIX}${id}`;

const ME_PREFIX = "conversation-me:";
const SEEN_PREFIX = "conversation-seen:";

const listeners = new Set<() => void>();
const notify = () => {
  for (const listener of listeners) listener();
};

const isConversationStorageKey = (key: string | null) =>
  key === null || key.startsWith(CONVERSATION_PREFIX) || key.startsWith(ME_PREFIX) || key.startsWith(SEEN_PREFIX);

/** Subscribes to in-tab and cross-tab conversation storage changes. */
export const subscribeConversations = (listener: () => void): (() => void) => {
  listeners.add(listener);
  const onStorage = (event: StorageEvent) => {
    if (isConversationStorageKey(event.key)) listener();
  };
  if (typeof window !== "undefined") window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    if (typeof window !== "undefined") window.removeEventListener("storage", onStorage);
  };
};

export const loadConversation = (id: string): Conversation | null => {
  try {
    const raw = localStorage.getItem(conversationKey(id));
    return raw ? parseConversation(JSON.parse(raw)) : null;
  } catch {
    return null;
  }
};

/** Saves a conversation; false if storage refused. */
export const saveConversation = (c: Conversation): boolean => {
  try {
    localStorage.setItem(conversationKey(c.id), JSON.stringify(c));
    notify();
    return true;
  } catch (e) {
    console.error("Couldn't save the conversation:", e);
    return false;
  }
};

export const deleteConversation = (id: string) => {
  try {
    localStorage.removeItem(conversationKey(id));
    localStorage.removeItem(`${ME_PREFIX}${id}`);
    localStorage.removeItem(`${SEEN_PREFIX}${id}`);
    notify();
  } catch {
    // Nothing to do.
  }
};

/** Every saved conversation, most recently changed first. */
export const listConversations = (): Conversation[] => {
  const out: Conversation[] = [];
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (!key?.startsWith(CONVERSATION_PREFIX)) continue;
      const c = loadConversation(key.slice(CONVERSATION_PREFIX.length));
      if (c) out.push(c);
    }
  } catch {
    // Storage unavailable: no conversations.
  }
  return out.sort((a, b) => b.updatedAt - a.updatedAt);
};

/** Reactive list of saved conversations, updated on local mutations and cross-tab storage events. */
export const useConversations = (): Conversation[] => {
  const [conversations, setConversations] = useState<Conversation[]>(listConversations);
  useEffect(() => {
    const unsubscribe = subscribeConversations(() => setConversations(listConversations()));
    setConversations(listConversations());
    return unsubscribe;
  }, []);
  return conversations;
};

/** The saved conversation about these menus' people and titles, if any (CV-2). */
export const findConversation = (
  menus: DecodedCompareSlug[],
  conversations: readonly Conversation[] = listConversations()
): Conversation | null => {
  const key = matchKeyFor(menus);
  return conversations.find((c) => matchKey(c) === key) ?? null;
};

/**
 * Pure read of legacy `discussion:<hash>` notes into `c` without mutating storage.
 * Returns `{ conversation, oldKey }` when legacy notes were found, else null.
 */
export const readOldDiscussionInto = (
  c: Conversation,
  now = Date.now()
): { conversation: Conversation; oldKey: string } | null => {
  const menus = decodedMenus(c);
  const oldKey = discussionKey(menus);
  let raw: string | null = null;
  try {
    raw = localStorage.getItem(oldKey);
  } catch {
    return null;
  }
  if (!raw) return null;
  try {
    const old = JSON.parse(raw);
    if (old?.version !== 1 || typeof old.topics !== "object") return null;
    let next = c;
    for (const [key, t] of Object.entries(old.topics as Record<string, Record<string, unknown>>)) {
      const entry = parseTopic({ ...t, updatedAt: old.updatedAt ?? now });
      if (!entry) continue;
      const { comments: _c, updatedAt: _u, ...fields } = entry;
      if (Object.keys(fields).length > 0) next = updateTopic(next, key, fields, sanitizeTime(old.updatedAt) || now);
    }
    const coach = loadSavedGuide(old.coach);
    if (coach && !next.coach) next = { ...next, coach };
    return { conversation: next, oldKey };
  } catch {
    return null;
  }
};

/**
 * Notes from before conversations existed (`discussion:<hash>`, spec DS-5), moved
 * into a conversation for the same menus. The old entry is removed only after the
 * conversation is saved (CV-10).
 */
export const adoptOldDiscussion = (c: Conversation, now = Date.now()): Conversation => {
  const adopted = readOldDiscussionInto(c, now);
  if (!adopted) return c;
  if (saveConversation(adopted.conversation)) {
    try {
      localStorage.removeItem(adopted.oldKey);
    } catch {
      // Harmless: the new conversation is already saved.
    }
  }
  return adopted.conversation;
};

// ---- Who's using this device, and what they've seen (never shared) ----

export const loadMe = (id: string): number | null => {
  try {
    const raw = localStorage.getItem(`${ME_PREFIX}${id}`);
    const v = Number(raw);
    return raw !== null && Number.isInteger(v) && v >= 0 ? v : null;
  } catch {
    return null;
  }
};

export const saveMe = (id: string, person: number | null) => {
  try {
    if (person === null) localStorage.removeItem(`${ME_PREFIX}${id}`);
    else localStorage.setItem(`${ME_PREFIX}${id}`, String(person));
    notify();
  } catch {
    // Not remembered; they'll be asked again.
  }
};

/** When this device last looked at the conversation (for "new" marks, CV-11). */
export const loadSeen = (id: string): number => {
  try {
    return Number(localStorage.getItem(`${SEEN_PREFIX}${id}`)) || 0;
  } catch {
    return 0;
  }
};

export const saveSeen = (id: string, at: number) => {
  try {
    localStorage.setItem(`${SEEN_PREFIX}${id}`, String(at));
    notify();
  } catch {
    // Fine: things just stay marked new.
  }
};

/** Comments someone else left since this device last looked. */
export const unreadComments = (c: Conversation, me: number | null, seen: number) =>
  [...Object.values(c.topics), ...Object.values(c.areas)]
    .flatMap((t) => t.comments)
    .filter((x) => !x.deleted && x.at > seen && (me === null || x.by !== me)).length;
