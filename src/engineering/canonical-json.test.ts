import { describe, expect, it } from "vitest";
import { canonicalJson, sha256CanonicalJson, sha256Hex } from "./canonical-json";

describe("canonical engineering record fingerprints", () => {
  it("serializes object keys deterministically without changing array order", () => {
    expect(canonicalJson({ b: 2, a: 1, nested: { z: true, x: null } }))
      .toBe(canonicalJson({ nested: { x: null, z: true }, a: 1, b: 2 }));
    expect(canonicalJson([2, 1])).not.toBe(canonicalJson([1, 2]));
  });

  it("uses ECMAScript/JCS number formatting and normalizes negative zero", () => {
    expect(canonicalJson({ z: -0, a: 1e30, b: 2e-3 }))
      .toBe('{"a":1e+30,"b":0.002,"z":0}');
    expect(canonicalJson({ numbers: [333333333.33333329, 1e30, 4.5, 2e-3, 1e-27] }))
      .toBe('{"numbers":[333333333.3333333,1e+30,4.5,0.002,1e-27]}');
  });

  it("produces standard SHA-256 known vectors in the pure-JS implementation", () => {
    expect(sha256Hex("")).toBe("e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855");
    expect(sha256Hex("abc")).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
    expect(sha256Hex("The quick brown fox jumps over the lazy dog"))
      .toBe("d7a8fbb307d7809469ca9abcb0082e4f8d5651e46d3cdb762d02d0bf37c9e592");
    expect(sha256Hex("abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq"))
      .toBe("248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1");
  });

  it("produces stable 64-character fingerprints independent of key insertion order", async () => {
    const first = await sha256CanonicalJson({ model: "r1", points: [{ id: "A", x: 0 }] });
    const reordered = await sha256CanonicalJson({ points: [{ x: 0, id: "A" }], model: "r1" });
    const changed = await sha256CanonicalJson({ model: "r1", points: [{ id: "A", x: 1 }] });
    expect(first).toMatch(/^[a-f0-9]{64}$/);
    expect(reordered).toBe(first);
    expect(changed).not.toBe(first);
  });

  it("rejects non-finite, undefined, cyclic and non-plain values", () => {
    expect(() => canonicalJson({ value: Number.NaN })).toThrow(/non-finite/);
    expect(() => canonicalJson({ value: Number.POSITIVE_INFINITY })).toThrow(/non-finite/);
    expect(() => canonicalJson({ value: undefined })).toThrow(/non-JSON/);
    const cyclic: { self?: unknown } = {};
    cyclic.self = cyclic;
    expect(() => canonicalJson(cyclic)).toThrow(/cyclic/);
    expect(() => canonicalJson(new Date())).toThrow(/plain objects/);
    const sparse = new Array(2);
    expect(() => canonicalJson(sparse)).toThrow(/non-JSON/);
    expect(() => canonicalJson("\uD800")).toThrow(/unpaired Unicode surrogates/);
  });
});
