/**
 * Persisted AI coach guide schema and sanitizer (docs/spec/coach.md, CO-10).
 *
 * Kept at the bottom of the `src/conversation/` dependency graph so `model`,
 * `merge`, `store`, and `coach` can all share it without circular imports.
 */

import { createDict, hasOwn } from "../lib/dict";

/** Must match server/src/coach.ts. */
export const COACH_MAX_TOPICS = 15;
/** Longest saved area insight (the server caps at 300). */
export const MAX_AREA_INSIGHT_CHARS = 300;

/** What's kept with the discussion/conversation: the guide, keyed by topic key. */
export type SavedCoachGuide = {
  createdAt: number;
  opening: string;
  closing: string;
  topics: Record<string, { about: string; questions: string[] }>;
  /** Insight per area, keyed by the exact group text of the comparison. Absent in older saves. */
  areas?: Record<string, string>;
};

/**
 * Area insights as a prototype-free map from group text, keeping the first
 * insight per group (at most `COACH_MAX_TOPICS`); anything invalid is dropped.
 */
export const toAreaMap = (entries: [unknown, unknown][]): Record<string, string> | undefined => {
  const areas: Record<string, string> = createDict();
  let count = 0;
  for (const [group, insight] of entries) {
    if (count >= COACH_MAX_TOPICS) break;
    if (typeof group !== "string" || typeof insight !== "string" || hasOwn(areas, group)) continue;
    const text = insight.trim().slice(0, MAX_AREA_INSIGHT_CHARS);
    if (!text) continue;
    areas[group] = text;
    count++;
  }
  return count ? areas : undefined;
};

/** Reads a saved guide back from storage or a link, dropping anything malformed. */
export const loadSavedGuide = (raw: unknown): SavedCoachGuide | undefined => {
  const v = raw as Partial<SavedCoachGuide> | null;
  if (!v || typeof v !== "object" || typeof v.opening !== "string" || typeof v.closing !== "string") return undefined;
  const topics: SavedCoachGuide["topics"] = createDict();
  for (const [key, t] of Object.entries(v.topics ?? {})) {
    if (!t || typeof t.about !== "string" || !Array.isArray(t.questions)) continue;
    const questions = t.questions.filter((q): q is string => typeof q === "string").slice(0, 3);
    if (questions.length) topics[key] = { about: t.about, questions };
  }
  const rawAreas: unknown = v.areas;
  const areas =
    rawAreas && typeof rawAreas === "object" && !Array.isArray(rawAreas)
      ? toAreaMap(Object.entries(rawAreas))
      : undefined;
  return { createdAt: Number(v.createdAt) || 0, opening: v.opening, closing: v.closing, topics, ...(areas ? { areas } : {}) };
};
