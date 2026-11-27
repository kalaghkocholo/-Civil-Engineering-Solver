import type { CSTElement2D, Node2D } from "../domain/model";

export const MAX_STRUCTURED_MESH_NODES = 5_000;

export type StructuredRectangleOptions = {
  width: number;
  height: number;
  divisionsX: number;
  divisionsY: number;
  materialId: string;
};

export type StructuredCSTMesh = {
  nodes: Node2D[];
  elements: CSTElement2D[];
  width: number;
  height: number;
  divisionsX: number;
  divisionsY: number;
};

/**
 * Creates a structured rectangular domain split into linear CST triangles.
 * Cell diagonals alternate to reduce a globally aligned diagonal bias.
 * Coordinates and dimensions are metres; no boundary conditions or loads
 * are inferred or generated.
 */
export function generateStructuredCSTRectangle(options: StructuredRectangleOptions): StructuredCSTMesh {
  const { width, height, divisionsX, divisionsY, materialId } = options;
  if (!Number.isFinite(width) || width <= 0 || !Number.isFinite(height) || height <= 0) {
    throw new Error("Rectangle width and height must be finite positive metre values.");
  }
  if (!Number.isInteger(divisionsX) || divisionsX < 1 || !Number.isInteger(divisionsY) || divisionsY < 1) {
    throw new Error("Structured mesh divisions must be positive integers.");
  }
  if (typeof materialId !== "string" || materialId.trim().length === 0) {
    throw new Error("A valid material ID is required for structured CST meshing.");
  }
  const spacingX = width / divisionsX;
  const spacingY = height / divisionsY;
  if (!Number.isFinite(spacingX) || spacingX <= 0 || !Number.isFinite(spacingY) || spacingY <= 0) {
    throw new Error("Rectangle dimensions are too small or large for the requested subdivisions.");
  }
  const nodeCount = (divisionsX + 1) * (divisionsY + 1);
  if (!Number.isSafeInteger(nodeCount) || nodeCount > MAX_STRUCTURED_MESH_NODES) {
    throw new Error(`Structured mesh node limit exceeded: ${nodeCount} requested; maximum is ${MAX_STRUCTURED_MESH_NODES}.`);
  }
  const nodes: Node2D[] = [];
  const nodeId = (i: number, j: number) => `N${j * (divisionsX + 1) + i + 1}`;
  for (let j = 0; j <= divisionsY; j++) {
    for (let i = 0; i <= divisionsX; i++) {
      nodes.push({ id: nodeId(i, j), x: width * (i / divisionsX), y: height * (j / divisionsY) });
    }
  }
  const elements: CSTElement2D[] = [];
  for (let j = 0; j < divisionsY; j++) {
    for (let i = 0; i < divisionsX; i++) {
      const bl = nodeId(i, j);
      const br = nodeId(i + 1, j);
      const tr = nodeId(i + 1, j + 1);
      const tl = nodeId(i, j + 1);
      const cell = j * divisionsX + i;
      if ((i + j) % 2 === 0) {
        elements.push(
          { id: `T${2 * cell + 1}`, nodes: [bl, br, tr], material: materialId },
          { id: `T${2 * cell + 2}`, nodes: [bl, tr, tl], material: materialId }
        );
      } else {
        elements.push(
          { id: `T${2 * cell + 1}`, nodes: [bl, br, tl], material: materialId },
          { id: `T${2 * cell + 2}`, nodes: [br, tr, tl], material: materialId }
        );
      }
    }
  }
  return { nodes, elements, width, height, divisionsX, divisionsY };
}
