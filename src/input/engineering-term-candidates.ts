/**
 * Conservative lexical spotting of civil/structural engineering terms in OCR text.
 * A match means only that a word/phrase was printed; it does not identify a
 * physical object, boundary condition, load, or model entity.
 */
export type EngineeringTermCandidate = Readonly<{
  concept: string;
  raw: string;
  start: number;
  end: number;
}>;

const TERMS: ReadonlyArray<Readonly<{ concept: string; pattern: string }>> = [
  { concept: "beam-mention", pattern: "تیر|beam" },
  { concept: "column-mention", pattern: "ستون|column" },
  { concept: "node-mention", pattern: "گره|node" },
  { concept: "support-mention", pattern: "تکیه[\\s\\u200c]*گاه|support" },
  { concept: "pinned-support-mention", pattern: "مفصلی|pinned" },
  { concept: "fixed-support-mention", pattern: "گیردار|fixed" },
  { concept: "roller-support-mention", pattern: "غلتکی|roller" },
  { concept: "distributed-load-mention", pattern: "بار[\\s\\u200c]+گسترده|distributed[\\s-]+load" },
  { concept: "point-load-mention", pattern: "نیروی[\\s\\u200c]+متمرکز|point[\\s-]+load" },
  { concept: "moment-mention", pattern: "گشتاور|لنگر|moment|torque" },
  { concept: "stress-mention", pattern: "تنش|stress" },
  { concept: "strain-mention", pattern: "کرنش|strain" },
  { concept: "displacement-mention", pattern: "جابجایی|جابه[\\s\\u200c]+جایی|displacement" },
  { concept: "thickness-mention", pattern: "ضخامت|thickness" },
  { concept: "elastic-modulus-mention", pattern: "مدول[\\s\\u200c]+الاستیسیته|مدول[\\s\\u200c]+یانگ|young(?:'s)?[\\s-]+modulus|elastic[\\s-]+modulus" },
  { concept: "poisson-ratio-mention", pattern: "ضریب[\\s\\u200c]+پواسون|poisson(?:'s)?[\\s-]+ratio" },
  { concept: "mesh-mention", pattern: "مش|mesh" },
  { concept: "element-mention", pattern: "المان|المنت|element" },
  { concept: "truss-mention", pattern: "خرپا|truss" },
  { concept: "frame-mention", pattern: "قاب|frame" },
  { concept: "plate-mention", pattern: "صفحه|plate" },
  { concept: "shell-mention", pattern: "پوسته|shell" },
  { concept: "cross-section-mention", pattern: "سطح[\\s\\u200c]+مقطع|مقطع|cross[\\s-]+section" },
  { concept: "length-mention", pattern: "طول|length" },
  { concept: "diameter-mention", pattern: "قطر|diameter" },
  { concept: "radius-mention", pattern: "شعاع|radius" },
];

function normalizeForMatch(text: string): string {
  return text.replace(/ي/g, "ی").replace(/ك/g, "ک");
}

/** Returns bounded source spans; all matches remain unreviewed candidate mentions. */
export function extractEngineeringTermCandidates(text: string): EngineeringTermCandidate[] {
  if (typeof text !== "string" || text.length === 0 || text.length > 20_000) return [];
  const normalized = normalizeForMatch(text);
  const candidates: EngineeringTermCandidate[] = [];
  const seen = new Set<string>();
  for (const term of TERMS) {
    const pattern = new RegExp("(?<![\\p{L}\\p{N}])(?:" + term.pattern + ")(?![\\p{L}\\p{N}])", "giu");
    for (const match of normalized.matchAll(pattern)) {
      if (match.index === undefined || !match[0]) continue;
      const start = match.index, end = start + match[0].length;
      const key = term.concept + ":" + start + ":" + end;
      if (seen.has(key)) continue;
      seen.add(key);
      candidates.push({ concept: term.concept, raw: text.slice(start, end), start, end });
      if (candidates.length >= 16) return candidates;
    }
  }
  return candidates.sort((a, b) => a.start - b.start || a.end - b.end);
}
