import type { RecognitionHypothesis } from "../input/recognition-schema";
import type { EngineeringEvidenceFact } from "../engineering/classification";
import { prepareCivilText } from "./multilingual-text";

const conflictedIds = (hypotheses: readonly RecognitionHypothesis[]) =>
  new Set(hypotheses.flatMap(item => item.conflictsWith ?? []));

const isUsable = (item: RecognitionHypothesis, conflicted: ReadonlySet<string>) => {
  const assessment = item.semanticAssessment;
  return item.reviewState === "confirmed"
    && assessment?.state === "confirmed"
    && typeof assessment.reviewedAt === "string"
    && Number.isFinite(Date.parse(assessment.reviewedAt))
    && ["user", "deterministic-rule", "expert-review"].includes(String(assessment.reviewedBy))
    && !conflicted.has(item.id)
    && !(item.conflictsWith?.length);
};

const textFacts = (
  hypotheses: readonly RecognitionHypothesis[],
  add: (id: string, kind: string, value: string | number) => void,
) => {
  const conflicted = conflictedIds(hypotheses);
  for (const hypothesis of hypotheses.filter(item => isUsable(item, conflicted))) {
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

    if (/\b(truss|axial\s+members?|connected\s+axial\s+members?)\b|خرپا|اعضای\s*محوری/.test(text)) {
      add(id, "idealization", "connected-axial-members");
    }
    if (/\b(continuum|plane\s+stress|plane\s+strain|cst|q4|q8|finite\s+element\s+mesh)\b|محیط\s*پیوسته|تنش\s*صفحه[‌\s]*ای|کرنش\s*صفحه[‌\s]*ای/.test(text)) {
      add(id, "idealization", "deformable-filled-region");
    }
    if (/\b(2d|2-d|two[ -]dimensional)\b|دوبعدی|دو\s*بعدی/.test(text)) add(id, "dimension", 2);
    if (/\b(3d|3-d|three[ -]dimensional)\b|سه[‌\s]*بعدی/.test(text)) add(id, "dimension", 3);
    if (/\b(cst|three[ -]node(?:d)?\s+triangle)\b|سه\s*گرهی|مثلثی/.test(text)) add(id, "mesh-detail", "three-corner-regions");
    if (/\b(q4|four[ -]node(?:d)?\s+quad(?:rilateral)?)\b|چهار\s*گرهی|چهارضلعی/.test(text)) add(id, "mesh-detail", "four-corner-regions");
    if (/\b(q8|eight[ -]node(?:d)?\s+quad(?:rilateral)?)\b|هشت\s*گرهی/.test(text)) add(id, "mesh-detail", "corner-and-edge-points");
    if (/\b(continuum|plane\s+stress|plane\s+strain)\b|محیط\s*پیوسته|تنش\s*صفحه[‌\s]*ای|کرنش\s*صفحه[‌\s]*ای/.test(text)
      && !hypotheses.some(candidate => candidate.id !== hypothesis.id && candidate.reviewState === "confirmed"
        && candidate.value.kind === "text" && /\b(cst|q4|q8)\b/.test(prepareCivilText(candidate.value.text).normalizedText.toLowerCase()))) {
      if (!/\b(cst|q4|q8)\b/.test(text)) add(id, "mesh-detail", "continuum-discretization-unspecified");
    }
  }
};

type Point = { x: number; y: number };
const finitePoint = (point: Point) => Number.isFinite(point.x) && Number.isFinite(point.y);
const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);

function orientation(a: Point, b: Point, c: Point): number {
  return (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
}

function segmentsIntersect(a: Point, b: Point, c: Point, d: Point, areaTolerance: number, lengthTolerance: number): boolean {
  const o1 = orientation(a, b, c);
  const o2 = orientation(a, b, d);
  const o3 = orientation(c, d, a);
  const o4 = orientation(c, d, b);
  const proper = ((o1 > areaTolerance && o2 < -areaTolerance) || (o1 < -areaTolerance && o2 > areaTolerance))
    && ((o3 > areaTolerance && o4 < -areaTolerance) || (o3 < -areaTolerance && o4 > areaTolerance));
  if (proper) return true;
  const onSegment = (p: Point, q: Point, r: Point) =>
    Math.abs(orientation(p, q, r)) <= areaTolerance
    && r.x >= Math.min(p.x, q.x) - lengthTolerance && r.x <= Math.max(p.x, q.x) + lengthTolerance
    && r.y >= Math.min(p.y, q.y) - lengthTolerance && r.y <= Math.max(p.y, q.y) + lengthTolerance;
  return onSegment(a, b, c) || onSegment(a, b, d) || onSegment(c, d, a) || onSegment(c, d, b);
}

/** Polygon points must be ordered around the boundary, with no crossings or collapsed edges. */
function validPolygon(points: readonly Point[], expectedCount?: number): boolean {
  if (expectedCount !== undefined && points.length !== expectedCount) return false;
  if (points.length < 3 || !points.every(finitePoint)) return false;
  const span = Math.max(
    Math.max(...points.map(point => point.x)) - Math.min(...points.map(point => point.x)),
    Math.max(...points.map(point => point.y)) - Math.min(...points.map(point => point.y)),
  );
  if (span <= 0) return false;
  const lengthTolerance = Math.max(span * 1e-10, 1e-12);
  const areaTolerance = Math.max(span * span * 1e-12, 1e-24);
  for (let i = 0; i < points.length; i++) {
    if (distance(points[i], points[(i + 1) % points.length]) <= lengthTolerance) return false;
    if (points.some((point, j) => i !== j && distance(point, points[i]) <= lengthTolerance)) return false;
  }
  let twiceArea = 0;
  for (let i = 0; i < points.length; i++) {
    const next = points[(i + 1) % points.length];
    twiceArea += points[i].x * next.y - next.x * points[i].y;
  }
  if (Math.abs(twiceArea) <= areaTolerance) return false;

  for (let i = 0; i < points.length; i++) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    for (let j = i + 1; j < points.length; j++) {
      if (j === i || j === (i + 1) % points.length || (j + 1) % points.length === i) continue;
      if (segmentsIntersect(a, b, points[j], points[(j + 1) % points.length], areaTolerance, lengthTolerance)) return false;
    }
  }
  return true;
}

function connectedMemberNetwork(lines: readonly Point[][]): boolean {
  if (lines.length < 2 || lines.some(points => points.length !== 2 || !points.every(finitePoint))) return false;
  const all = lines.flat();
  const span = Math.max(
    Math.max(...all.map(point => point.x)) - Math.min(...all.map(point => point.x)),
    Math.max(...all.map(point => point.y)) - Math.min(...all.map(point => point.y)),
  );
  const tolerance = Math.max(span * 1e-8, 1e-9);
  if (lines.some(([a, b]) => distance(a, b) <= tolerance)) return false;
  const clusters: Point[] = [];
  const clusterOf = (point: Point) => {
    let index = clusters.findIndex(existing => distance(existing, point) <= tolerance);
    if (index < 0) { index = clusters.length; clusters.push(point); }
    return index;
  };
  const endpoints = lines.map(([a, b]) => [clusterOf(a), clusterOf(b)]);
  const uniqueMembers = new Set(endpoints.map(([a, b]) => a < b ? `${a}:${b}` : `${b}:${a}`));
  if (uniqueMembers.size !== endpoints.length) return false;

  const adjacency = new Map<number, Set<number>>();
  for (const [a, b] of endpoints) {
    if (!adjacency.has(a)) adjacency.set(a, new Set());
    if (!adjacency.has(b)) adjacency.set(b, new Set());
    adjacency.get(a)!.add(b);
    adjacency.get(b)!.add(a);
  }
  if (![...adjacency.values()].some(neighbors => neighbors.size >= 2)) return false;

  const visited = new Set<number>();
  const pending = [endpoints[0][0]];
  while (pending.length) {
    const node = pending.pop()!;
    if (visited.has(node)) continue;
    visited.add(node);
    for (const neighbor of adjacency.get(node) ?? []) {
      if (!visited.has(neighbor)) pending.push(neighbor);
    }
  }
  return visited.size === clusters.length;
}

/**
 * Extracts explicit reviewed labels and reviewed semantic geometry relations.
 * Raw strokes/lines/shapes are never classified by appearance alone.
 * Canvas coordinates do not establish physical dimension, units, or loads.
 */
export function deriveEngineeringFactsFromRecognition(
  hypotheses: readonly RecognitionHypothesis[],
): EngineeringEvidenceFact[] {
  const facts: EngineeringEvidenceFact[] = [];
  const add = (id: string, kind: string, value: string | number | boolean) =>
    facts.push({ id, kind, value, confirmed: true });

  const conflicted = conflictedIds(hypotheses);
  const usable = hypotheses.filter(item => isUsable(item, conflicted));
  textFacts(usable, add);
  for (const hypothesis of usable) {
    const assessment = hypothesis.semanticAssessment!;
    if (assessment.engineeringFactKind !== undefined && assessment.engineeringFactValue !== undefined) {
      add(`semantic:${hypothesis.id}`, assessment.engineeringFactKind, assessment.engineeringFactValue);
    }
  }
  const byId = new Map(usable.map(item => [item.id, item]));
  const relations = usable.filter(item => item.value.kind === "relationship");

  for (const relation of relations) {
    if (relation.value.kind !== "relationship") continue;
    const relationName = prepareCivilText(relation.value.relation).normalizedText.trim().toLowerCase();
    const targets = relation.value.targetHypothesisIds.map(id => byId.get(id));
    if (targets.some(target => !target)) continue;
    const resolved = targets.filter((target): target is RecognitionHypothesis => !!target);
    if (!resolved.length) continue;

    if (["structural-member", "truss-member"].includes(relationName)) {
      const lines = resolved.filter(item => item.value.kind === "line").map(item =>
        item.value.kind === "line" ? item.value.points : [],
      );
      if (lines.length !== resolved.length || !connectedMemberNetwork(lines)) continue;
      for (const target of resolved) add(`recognition:${relation.id}:${target.id}`, "idealization", "connected-axial-members");
      add(`recognition:${relation.id}`, "mesh-detail", "member-connectivity");
      continue;
    }

    const regionRelations: Record<string, string | undefined> = {
      "continuum-region": undefined,
      "plane-stress-region": undefined,
      "plane-strain-region": undefined,
      "cst-element": "three-corner-regions",
      "q4-element": "four-corner-regions",
      "q8-element": "corner-and-edge-points",
    };
    if (!(relationName in regionRelations)) continue;
    const expectedCount = relationName === "cst-element" ? 3 : relationName === "q4-element" ? 4 : relationName === "q8-element" ? 8 : undefined;
    const validTargets = resolved.filter(item => item.value.kind === "shape"
      && item.value.shape === "polygon"
      && item.value.coordinateSpace === "logical-canvas"
      && validPolygon(item.value.points, expectedCount));
    if (validTargets.length !== resolved.length) continue;
    for (const target of validTargets) {
      add(`recognition:${relation.id}:${target.id}`, "idealization", "deformable-filled-region");
    }
    if (regionRelations[relationName]) add(`recognition:${relation.id}`, "mesh-detail", regionRelations[relationName]!);
  }

  return facts;
}
