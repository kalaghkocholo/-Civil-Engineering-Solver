import { describe, expect, it } from "vitest";
import { simplifyStrokeForRendering } from "./stroke-render";
import type { InputStrokePoint } from "./schema";

function points(
  coordinates: Array<[number, number]>,
  pressures?: number[],
): InputStrokePoint[] {
  return coordinates.map(([x, y], index) => ({
    x,
    y,
    t: index * 10,
    ...(pressures?.[index] === undefined ? {} : { pressure: pressures[index] }),
  }));
}

describe("render-only freehand stroke simplification", () => {
  it("reduces dense straight paths while retaining the original endpoints", () => {
    const source = points(Array.from({ length: 101 }, (_, index): [number, number] => [index, 0]));
    const simplified = simplifyStrokeForRendering(source);

    expect(simplified).toHaveLength(2);
    expect(simplified[0]).toBe(source[0]);
    expect(simplified[1]).toBe(source[source.length - 1]);
    expect(source).toHaveLength(101);
  });

  it("preserves sharp engineering-style corners even with a large tolerance", () => {
    const source = points([[0, 0], [10, 0], [10, 10]]);
    const simplified = simplifyStrokeForRendering(source, 100);

    expect(simplified).toEqual(source);
    expect(simplified[1]).toBe(source[1]);
  });

  it("preserves a meaningful turn distributed across dense pointer samples", () => {
    // Each adjacent direction changes by only 12 degrees, but the tangent
    // over a three-sample neighborhood changes by 36 degrees. A local-only
    // corner detector would flatten this engineering-relevant bend.
    const source = points(Array.from({ length: 13 }, (_, index): [number, number] => {
      const angle = (index - 6) * 12 * Math.PI / 180;
      return [100 * Math.cos(angle), 100 * Math.sin(angle)];
    }));
    const simplified = simplifyStrokeForRendering(source, 100);

    expect(simplified.length).toBeGreaterThan(2);
    expect(simplified).toContain(source[6]);
    expect(simplified[0]).toBe(source[0]);
    expect(simplified[simplified.length - 1]).toBe(source[source.length - 1]);
    expect(source).toHaveLength(13);
  });

  it("preserves points around meaningful pen-pressure transitions", () => {
    const source = points(
      [[0, 0], [10, 0], [20, 0], [30, 0], [40, 0]],
      [0.1, 0.1, 0.8, 0.8, 0.8],
    );
    const simplified = simplifyStrokeForRendering(source, 100);

    expect(simplified).toContain(source[1]);
    expect(simplified).toContain(source[2]);
    expect(simplified[0]).toBe(source[0]);
    expect(simplified[simplified.length - 1]).toBe(source[4]);
  });

  it("reduces small sampling jitter within the visual tolerance", () => {
    const source = points([[0, 0], [5, 0.1], [10, -0.1], [15, 0.15], [20, 0]]);
    const simplified = simplifyStrokeForRendering(source, 0.7);

    expect(simplified).toHaveLength(2);
    expect(simplified[0]).toBe(source[0]);
    expect(simplified[1]).toBe(source[4]);
  });

  it("returns a safe copy for short strokes and invalid tolerances", () => {
    const source = points([[0, 0], [1, 1]]);
    expect(simplifyStrokeForRendering(source)).not.toBe(source);
    expect(simplifyStrokeForRendering(source, Number.NaN)).toEqual(source);
    expect(simplifyStrokeForRendering(source, -1)).toEqual(source);
  });

  it("does not mutate the source point array or point records", () => {
    const source = points([[0, 0], [5, 0.2], [10, 0], [15, 0.1], [20, 0]]);
    const snapshot = source.map(point => ({ ...point }));

    simplifyStrokeForRendering(source);

    expect(source).toEqual(snapshot);
  });
});
