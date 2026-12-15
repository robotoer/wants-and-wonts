import fc from "fast-check";
import { canonicalJson, createDict, defineProp, hasOwn } from "./dict";

describe("dict helpers (DM-4, ED-12)", () => {
  it("creates prototype-free records that safely hold __proto__, constructor, and toString", () => {
    const d = createDict<number>();
    expect(Object.getPrototypeOf(d)).toBeNull();
    expect(hasOwn(d, "toString")).toBe(false);
    expect(hasOwn(d, "constructor")).toBe(false);
    expect(hasOwn(d, "__proto__")).toBe(false);

    defineProp(d, "__proto__", 1);
    defineProp(d, "constructor", 2);
    defineProp(d, "toString", 3);
    expect(d["__proto__"]).toBe(1);
    expect(d.constructor).toBe(2);
    expect(d.toString).toBe(3);

    const copy = createDict(d);
    expect(Object.getPrototypeOf(copy)).toBeNull();
    expect(copy["__proto__"]).toBe(1);
    expect(copy.constructor).toBe(2);
    expect(copy.toString).toBe(3);
    expect(Object.keys(copy)).toEqual(["__proto__", "constructor", "toString"]);
  });

  it("canonicalJson produces identical output regardless of object key insertion order", () => {
    expect(canonicalJson({ b: 1, a: { d: 2, c: 3 } })).toBe(canonicalJson({ a: { c: 3, d: 2 }, b: 1 }));
    fc.assert(
      fc.property(
        fc.dictionary(fc.string({ maxLength: 5 }), fc.oneof(fc.integer(), fc.string({ maxLength: 5 }), fc.boolean())),
        (obj) => {
          const reversed = Object.fromEntries(Object.entries(obj).reverse());
          expect(canonicalJson(obj)).toBe(canonicalJson(reversed));
        }
      )
    );
  });
});
