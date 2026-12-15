/**
 * Prototype-free dictionary helpers and canonical JSON serialization.
 *
 * Group names and menu titles are user-controlled text and can be "__proto__",
 * "constructor", "toString", etc. (spec DM-4, ED-12). Using prototype-free
 * objects with own-property checks prevents prototype collisions everywhere.
 *
 * Kept dependency-free so standalone bundles (like handoff/) can import it.
 */

/** Own-property check that works on both plain and prototype-free objects. */
export const hasOwn = (obj: object, key: string): boolean =>
  Object.prototype.hasOwnProperty.call(obj, key);

/** Defines an enumerable, writable, configurable own property safely (even for "__proto__"). */
export const defineProp = <T>(target: Record<string, T>, key: string, value: T): void => {
  Object.defineProperty(target, key, {
    value,
    enumerable: true,
    writable: true,
    configurable: true,
  });
};

/** Creates a prototype-free dictionary, optionally shallow-copying own enumerable entries from `from`. */
export const createDict = <T>(from?: Record<string, T>): Record<string, T> => {
  const out: Record<string, T> = Object.create(null);
  if (from) {
    for (const key of Object.keys(from)) {
      defineProp(out, key, from[key]);
    }
  }
  return out;
};

/** JSON with object keys sorted, so semantically equal data in any key order compares equal. */
export const canonicalJson = (value: unknown): string =>
  JSON.stringify(value, (_key, v) =>
    v && typeof v === "object" && !Array.isArray(v)
      ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, (v as Record<string, unknown>)[k]]))
      : v
  );
