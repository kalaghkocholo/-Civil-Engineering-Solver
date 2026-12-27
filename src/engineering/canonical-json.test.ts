import { describe, expect, it } from "vitest";
import { canonicalJson, sha256CanonicalJson } from "./canonical-json";

describe("canonical engineering record fingerprints", () => {
  it("serializes object keys deterministically without changing array order", () => {
    expect(canonicalJson({ b: 2, a: 1, nested: { z: true, x: null } }))
      .toBe(canonicalJson({ nested: { x: null, z: true }, a: 1, b: 2 }));
    expect(canonicalJson([2, 1])).not.toBe(canonicalJson([1, 2]));
  });

  it("produces stable 64-character SHA-256 fingerprints", async () => {
    const first = await sha256CanonicalJson({ model: "r1", points: [{ id: "A", x: 0 }] });
    const reordered = await sha256CanonicalJson({ points: [{ x: 0, id: "A" }], model: "r1" });
    const changed = await sha256CanonicalJson({ model: "r1", points: [{ id: "A", x: 1 }] });
    expect(first).toMatch(/^[a-f0-9]{64}$/);
    expect(reordered).toBe(first);
    expect(changed).not.toBe(first);
  });

  it("rejects non-finite, undefined, cyclic and non-plain values", () => {
    expect(() => canonicalJson({ value: Number.NaN })).toThrow(/non-finite/);
    expect(() => canonicalJson({ value: undefined })).toThrow(/non-JSON/);
    const cyclic: { self?: unknown } = {};
    cyclic.self = cyclic;
    expect(() => canonicalJson(cyclic)).toThrow(/cyclic/);
    expect(() => canonicalJson(new Date())).toThrow(/plain objects/);
  });
});
