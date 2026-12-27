/**
 * Canonical JSON and SHA-256 fingerprints for immutable engineering records.
 * Hashing is local-only; unavailable Web Crypto fails closed.
 */
function canonicalValue(value: unknown, ancestors: WeakSet<object>): string {
  if (value === null) return "null";
  if (typeof value === "string" || typeof value === "boolean") return JSON.stringify(value);
  if (typeof value === "number") {
    if (!Number.isFinite(value)) throw new Error("Canonical JSON rejects non-finite numbers.");
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    if (ancestors.has(value)) throw new Error("Canonical JSON rejects cyclic data.");
    ancestors.add(value);
    const result = "[" + value.map(item => canonicalValue(item, ancestors)).join(",") + "]";
    ancestors.delete(value);
    return result;
  }
  if (typeof value === "object" && value !== null) {
    const object = value as Record<string, unknown>;
    const prototype = Object.getPrototypeOf(value);
    if (prototype !== Object.prototype && prototype !== null) {
      throw new Error("Canonical JSON accepts only plain objects and arrays.");
    }
    if (ancestors.has(value)) throw new Error("Canonical JSON rejects cyclic data.");
    ancestors.add(value);
    const result = "{" + Object.keys(object).sort().map(key =>
      JSON.stringify(key) + ":" + canonicalValue(object[key], ancestors),
    ).join(",") + "}";
    ancestors.delete(value);
    return result;
  }
  throw new Error("Canonical JSON rejects undefined and non-JSON values.");
}

export function canonicalJson(value: unknown): string {
  return canonicalValue(value, new WeakSet<object>());
}

export async function sha256CanonicalJson(value: unknown): Promise<string> {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle || typeof subtle.digest !== "function") {
    throw new Error("Local SHA-256 is unavailable; immutable engineering records cannot be fingerprinted.");
  }
  const bytes = new TextEncoder().encode(canonicalJson(value));
  const digest = await subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, "0")).join("");
}
