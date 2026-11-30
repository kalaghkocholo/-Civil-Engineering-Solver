import type { PlaneStressMaterial2D, Q8Model2D } from "../domain/model";

/**
 * Builds a conforming structured Q8 mesh over an axis-aligned rectangle.
 *
 * Connectivity follows the canonical Q8 order:
 * four counter-clockwise corners, then bottom/right/top/left midside nodes.
 * Midside nodes are globally shared, so adjacent elements have identical
 * edge topology and no duplicate interface DOFs.
 *
 * Geometry/material units follow the Q8 domain contract (SI).
 */
export function generateStructuredQ8Rectangle(
  width: number,
  height: number,
  divisionsX: number,
  divisionsY: number,
  material: PlaneStressMaterial2D
): Q8Model2D {
  if (!Number.isFinite(width) || width <= 0 || !Number.isFinite(height) || height <= 0) {
    throw new Error("Q8 rectangle width and height must be finite and positive.");
  }
  if (!Number.isInteger(divisionsX) || divisionsX < 1
    || !Number.isInteger(divisionsY) || divisionsY < 1) {
    throw new Error("Q8 rectangle divisions must be positive integers.");
  }
  if (!material.id.trim() || !Number.isFinite(material.E) || material.E <= 0
    || !Number.isFinite(material.nu) || material.nu <= -1 || material.nu >= 0.5
    || !Number.isFinite(material.thickness) || material.thickness <= 0) {
    throw new Error("Q8 rectangle requires a valid isotropic material.");
  }

  const nodes = new Map<string, { id: string; x: number; y: number }>();
  const nodeId = (ix: number, iy: number): string => {
    const key = `${ix},${iy}`;
    if (!nodes.has(key)) {
      nodes.set(key, {
        id: `q8-n-${ix}-${iy}`,
        x: width * ix / (2 * divisionsX),
        y: height * iy / (2 * divisionsY)
      });
    }
    return nodes.get(key)!.id;
  };

  const elements: Q8Model2D["elements"] = [];
  for (let j = 0; j < divisionsY; j++) {
    for (let i = 0; i < divisionsX; i++) {
      const x = 2 * i, y = 2 * j;
      elements.push({
        id: `q8-e-${i}-${j}`,
        nodes: [
          nodeId(x, y),
          nodeId(x + 2, y),
          nodeId(x + 2, y + 2),
          nodeId(x, y + 2),
          nodeId(x + 1, y),
          nodeId(x + 2, y + 1),
          nodeId(x + 1, y + 2),
          nodeId(x, y + 1)
        ],
        material: material.id
      });
    }
  }

  return {
    nodes: [...nodes.values()],
    materials: [{ ...material }],
    elements,
    loads: [],
    supports: []
  };
}
