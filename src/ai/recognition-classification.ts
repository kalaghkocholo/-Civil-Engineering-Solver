import type { RecognitionHypothesis } from "../input/recognition-schema";
import type { EngineeringEvidenceFact } from "../engineering/classification";
import { prepareCivilText } from "./multilingual-text";

/**
 * Extracts only explicit, user-confirmed labels. It does not infer structural
 * idealization or element topology from pixels, strokes, or visual similarity.
 */
export function deriveEngineeringFactsFromRecognition(
  hypotheses: readonly RecognitionHypothesis[],
): EngineeringEvidenceFact[] {
  const conflicted = new Set(hypotheses.flatMap(item => item.conflictsWith ?? []));
  const usable = hypotheses.filter(item =>
    item.reviewState === "confirmed" && !conflicted.has(item.id)
      && !(item.conflictsWith?.length),
  );
  const facts: EngineeringEvidenceFact[] = [];
  for (const hypothesis of usable) {
    const source = hypothesis.value.kind === "text"
      ? hypothesis.value.text
      : hypothesis.value.kind === "table"
        ? hypothesis.value.rows.flat().join(" ")
        : hypothesis.value.kind === "symbol"
          ? [hypothesis.value.symbol, ...Object.entries(hypothesis.value.parameters ?? {}).map(([key, value]) => `${key} ${String(value)}`)].join(" ")
          : "";
    if (!source.trim()) continue;
    const text = prepareCivilText(source).normalizedText.toLowerCase();
    const id = `recognition:${hypothesis.id}`;
    const add = (kind: string, value: string | number) => facts.push({ id, kind, value, confirmed: true });

    if (/\b(truss|axial\s+members?|connected\s+axial\s+members?)\b|خرپا|اعضای\s*محوری/.test(text)) {
      add("idealization", "connected-axial-members");
    }
    if (/\b(continuum|plane\s+stress|plane\s+strain|cst|q4|q8|finite\s+element\s+mesh)\b|محیط\s*پیوسته|تنش\s*صفحه[‌\s]*ای|کرنش\s*صفحه[‌\s]*ای/.test(text)) {
      add("idealization", "deformable-filled-region");
    }
    if (/\b(2d|2-d|two[ -]dimensional)\b|دوبعدی|دو\s*بعدی/.test(text)) add("dimension", 2);
    if (/\b(3d|3-d|three[ -]dimensional)\b|سه[‌\s]*بعدی/.test(text)) add("dimension", 3);
    if (/\b(cst|three[ -]node(?:d)?\s+triangle)\b|سه\s*گرهی|مثلثی/.test(text)) add("mesh-detail", "three-corner-regions");
    if (/\b(q4|four[ -]node(?:d)?\s+quad(?:rilateral)?)\b|چهار\s*گرهی|چهارضلعی/.test(text)) add("mesh-detail", "four-corner-regions");
    if (/\b(q8|eight[ -]node(?:d)?\s+quad(?:rilateral)?)\b|هشت\s*گرهی/.test(text)) add("mesh-detail", "corner-and-edge-points");
    if (/\\b(continuum|plane\\s+stress|plane\\s+strain)\\b|محیط\\s*پیوسته|تنش\\s*صفحه[‌\\s]*ای|کرنش\\s*صفحه[‌\\s]*ای/.test(text)
      && !facts.some(fact => fact.id === id && fact.kind === "mesh-detail")) {
      add("mesh-detail", "continuum-discretization-unspecified");
    }
  }
  return facts;
}
