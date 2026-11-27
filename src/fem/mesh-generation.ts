import type { PlaneStressCSTModel, PlaneStressMaterial2D } from "../domain/model";

export const MAX_STRUCTURED_CST_NODES = 5000;

export type StructuredRectangleMeshOptions = {
  width: number;
  height: number;
  divisionsX: number;
  divisionsY: number;
  materials: PlaneStressMaterial2D[];
  materialId?: string;
};

/**
 * Generate a uniform, axis-aligned rectangular mesh split into two linear CST
 * triangles per cell. The result deliberately contains no loads or supports:
 * callers must define analysis boundary conditions for the generated geometry.
 */
export function generateStructuredRectangleCST(
  options: StructuredRectangleMeshOptions
): PlaneStressCSTModel {
  const { width, height, divisionsX, divisionsY, materials } = options;
  if (!Number.isFinite(width) || width <= 0 || !Number.isFinite(height) || height <= 0) {
    throw new Error("Rectangle width and height must be finite positive lengths in metres.");
  }
  if (!Number.isSafeInteger(divisionsX) || divisionsX < 1
    || !Number.isSafeInteger(divisionsY) || divisionsY < 1) {
    throw new Error("Rectangle mesh divisions must be positive integers.");
  }
  const spacingX = width / divisionsX;
  const spacingY = height / divisionsY;
  if (!Number.isFinite(spacingX) || spacingX <= 0 || !Number.isFinite(spacingY) || spacingY <= 0) {
    throw new Error("Rectangle dimensions are too small or large for the requested mesh subdivisions.");
  }
  const nodeCount = (divisionsX + 1) * (divisionsY + 1);
  if (!Number.isSafeInteger(nodeCount) || nodeCount > MAX_STRUCTURED_CST_NODES) {
    throw new Error(`Structured CST mesh would contain ${nodeCount} nodes; the current generator limit is ${MAX_STRUCTURED_CST_NODES}.`);
  }
  if (!Array.isArray(materials) || materials.length === 0) {
    throw new Error("Define at least one material before generating a continuum mesh.");
  }
  const material = materials.find(item => item.id === (options.materialId ?? materials[0].id));
  if (!material) throw new Error("The selected mesh material does not exist.");
  if (!material.id.trim() || !Number.isFinite(material.E) || material.E <= 0
    || !Number.isFinite(material.nu) || material.nu <= -1 || material.nu >= 0.5
    || !Number.isFinite(material.thickness) || material.thickness <= 0) {
    throw new Error("The selected mesh material has invalid elastic properties or thickness.");
  }

  const nodes = Array.from({ length: nodeCount }, (_, index) => {
    const column = index % (divisionsX + 1);
    const row = Math.floor(index / (divisionsX + 1));
    return {
      id: `N${index + 1}`,
      x: width * (column / divisionsX),
      y: height * (row / divisionsY)
    };
  });
  const nodeId = (column: number, row: number) => `N${row * (divisionsX + 1) + column + 1}`;
  const elements: PlaneStressCSTModel["elements"] = [];
  for (let row = 0; row < divisionsY; row++) {
    for (let column = 0; column < divisionsX; column++) {
      const bottomLeft = nodeId(column, row);
      const bottomRight = nodeId(column + 1, row);
      const topRight = nodeId(column + 1, row + 1);
      const topLeft = nodeId(column, row + 1);
      const firstId = elements.length + 1;
      if ((column + row) % 2 === 0) {
        elements.push(
          { id: `T${firstId}`, nodes: [bottomLeft, bottomRight, topRight], material: material.id },
          { id: `T${firstId + 1}`, nodes: [bottomLeft, topRight, topLeft], material: material.id }
        );
      } else {
        elements.push(
          { id: `T${firstId}`, nodes: [bottomLeft, bottomRight, topLeft], material: material.id },
          { id: `T${firstId + 1}`, nodes: [bottomRight, topRight, topLeft], material: material.id }
        );
      }
    }
  }

  return {
    nodes,
    materials: materials.map(item => ({ ...item })),
    elements,
    loads: [],
    supports: [],
    edgeTractions: [],
    bodyForces: []
  };
}
