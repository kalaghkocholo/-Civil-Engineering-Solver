/**
 * Conservative, deterministic extraction of explicitly unit-bearing quantities.
 * Candidates are evidence only; no physical meaning or solver data is inferred.
 */
export type EngineeringQuantityCandidate = Readonly<{
  value: number; unit: string; raw: string; normalized: string;
}>;
const DIGITS = "۰۱۲۳۴۵۶۷۸۹٠١٢٣٤٥٦٧٨٩";
const ASCII_DIGITS = "01234567890123456789";
const UNIT_ALIASES = new Map<string, string>([
  ["KN", "kN"], ["N", "N"], ["MN", "MN"], ["PA", "Pa"], ["KPA", "kPa"],
  ["MPA", "MPa"], ["GPA", "GPa"], ["MM", "mm"], ["CM", "cm"], ["M", "m"], ["KM", "km"],
  ["MM2", "mm²"], ["CM2", "cm²"], ["M2", "m²"], ["MM²", "mm²"], ["CM²", "cm²"], ["M²", "m²"],
  ["MM³", "mm³"], ["CM³", "cm³"], ["M³", "m³"],
  ["KN/M", "kN/m"], ["N/M", "N/m"], ["KN/M2", "kN/m²"], ["N/M2", "N/m²"],
  ["KN.M", "kN·m"], ["N.M", "N·m"], ["KN·M", "kN·m"], ["N·M", "N·m"],
  ["N/MM2", "N/mm²"], ["KN/MM2", "kN/mm²"],
  ["KG", "kg"], ["G", "g"], ["T", "t"], ["S", "s"], ["SEC", "s"],
  ["HZ", "Hz"], ["KHZ", "kHz"], ["RAD", "rad"], ["DEG", "°"], ["°", "°"],
]);
const UNIT_PATTERNS = [
  "kN/mm²", "N/mm²", "kN/m²", "N/m²", "kN/m", "N/m", "kN·m", "N·m", "kN.m", "N.m",
  "mm³", "cm³", "m³", "mm²", "cm²", "m²", "mm2", "cm2", "m2",
  "MPa", "GPa", "kPa", "Pa", "MN", "kN", "N", "km", "mm", "cm", "m", "kg",
  "sec", "kHz", "Hz", "rad", "deg", "°", "g", "t", "s",
].sort((a, b) => b.length - a.length);
const escapeRegex = (value: string) => value.replace(/[.*+?^$()|[\]\\]/g, "\\$&");
const patternSource = "(?<![\\p{L}\\p{N}_])([+-]?(?:\\d{1,3}(?:[ ,٬]\\d{3})+|\\d+)(?:[٫.,]\\d+)?)\\s*("
  + UNIT_PATTERNS.map(escapeRegex).join("|") + ")(?![\\p{L}/])";
const quantityPattern = new RegExp(patternSource, "giu");
function toAsciiDigits(value: string): string {
  return Array.from(value, char => {
    const index = DIGITS.indexOf(char);
    return index >= 0 ? ASCII_DIGITS[index] : char;
  }).join("");
}
function parseNumber(raw: string): number | null {
  let normalized = toAsciiDigits(raw).replace(/[٬\s]/g, "").replace(/−/g, "-");
  if (normalized.includes("٫")) normalized = normalized.replace(/٫/g, ".").replace(/,/g, "");
  else if (normalized.includes(",") && normalized.includes(".")) {
    normalized = normalized.lastIndexOf(".") > normalized.lastIndexOf(",")
      ? normalized.replace(/,/g, "")
      : normalized.replace(/\./g, "").replace(/,/g, ".");
  } else if (normalized.includes(",")) {
    normalized = /^[-+]?\d{1,3}(?:,\d{3})+$/.test(normalized)
      ? normalized.replace(/,/g, "") : normalized.replace(/,/g, ".");
  }
  const value = Number(normalized);
  return Number.isFinite(value) ? value : null;
}
function canonicalUnit(unit: string): string {
  return UNIT_ALIASES.get(unit.replace(/\s+/g, "").toUpperCase()) ?? unit;
}
/** Bare numbers are ignored; original OCR text is never modified. */
export function extractEngineeringQuantityCandidates(text: string): EngineeringQuantityCandidate[] {
  if (typeof text !== "string" || text.length === 0 || text.length > 20_000) return [];
  const normalizedForMatching = toAsciiDigits(text);
  const candidates: EngineeringQuantityCandidate[] = [];
  quantityPattern.lastIndex = 0;
  for (const match of normalizedForMatching.matchAll(quantityPattern)) {
    const rawNumber = match[1], rawUnit = match[2];
    if (!rawNumber || !rawUnit) continue;
    const value = parseNumber(rawNumber);
    if (value === null) continue;
    const unit = canonicalUnit(rawUnit), raw = text.slice(match.index, match.index + match[0].length).trim();
    candidates.push({ value, unit, raw, normalized: String(value) + " " + unit });
    if (candidates.length >= 32) break;
  }
  return candidates;
}
