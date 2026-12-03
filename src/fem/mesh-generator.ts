import type { CSTElement2D, Node2D, PlaneStressCSTModel, PlaneStressQ4Model, Q4Element2D, Q8Element2D, Q8Model2D } from "../domain/model";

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

/** Uniform rectangular SI geometry split into alternating-diagonal linear CST triangles. */
export function generateStructuredCSTRectangle(options: StructuredRectangleOptions): StructuredCSTMesh {
  const { width, height, divisionsX, divisionsY, materialId } = options;
  if (!Number.isFinite(width) || width <= 0 || !Number.isFinite(height) || height <= 0) {
    throw new Error("Rectangle width and height must be finite positive metre values.");
  }
  if (!Number.isSafeInteger(divisionsX) || divisionsX < 1
    || !Number.isSafeInteger(divisionsY) || divisionsY < 1) {
    throw new Error("Structured mesh divisions must be positive integers.");
  }
  if (!materialId.trim()) throw new Error("A valid material ID is required for structured CST meshing.");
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
      const x = width * (i / divisionsX);
      const y = height * (j / divisionsY);
      if (!Number.isFinite(x) || !Number.isFinite(y)) {
        throw new Error("Generated mesh coordinates exceed the finite numeric range.");
      }
      nodes.push({ id: nodeId(i, j), x, y });
    }
  }
  const elements: CSTElement2D[] = [];
  for (let j = 0; j < divisionsY; j++) {
    for (let i = 0; i < divisionsX; i++) {
      const bl = nodeId(i, j), br = nodeId(i + 1, j);
      const tr = nodeId(i + 1, j + 1), tl = nodeId(i, j + 1);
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

export function createStructuredCSTModel(
  options: StructuredRectangleOptions,
  materials: PlaneStressCSTModel["materials"]
): PlaneStressCSTModel {
  const mesh = generateStructuredCSTRectangle(options);
  const material = materials.find(item => item.id === options.materialId);
  if (!material) throw new Error("The selected mesh material does not exist.");
  if (!Number.isFinite(material.E) || material.E <= 0 || !Number.isFinite(material.nu)
    || material.nu <= -1 || material.nu >= 0.5 || !Number.isFinite(material.thickness)
    || material.thickness <= 0) {
    throw new Error("The selected mesh material has invalid elastic properties or thickness.");
  }
  return { ...mesh, materials: materials.map(item => ({ ...item })), loads: [], supports: [], edgeTractions: [], bodyForces: [] };
}


export type StructuredQ4Mesh = {
  nodes: Node2D[];
  elements: Q4Element2D[];
  width: number;
  height: number;
  divisionsX: number;
  divisionsY: number;
};

/** Uniform rectangular mesh of counter-clockwise bilinear Q4 quadrilaterals. */
export function generateStructuredQ4Rectangle(options: StructuredRectangleOptions): StructuredQ4Mesh {
  const { width, height, divisionsX, divisionsY, materialId } = options;
  if (!Number.isFinite(width) || width <= 0 || !Number.isFinite(height) || height <= 0) {
    throw new Error("Rectangle width and height must be finite positive metre values.");
  }
  if (!Number.isSafeInteger(divisionsX) || divisionsX < 1 || !Number.isSafeInteger(divisionsY) || divisionsY < 1) {
    throw new Error("Structured mesh divisions must be positive integers.");
  }
  if (!materialId.trim()) throw new Error("A valid material ID is required for structured Q4 meshing.");
  const spacingX = width / divisionsX, spacingY = height / divisionsY;
  if (!Number.isFinite(spacingX) || spacingX <= 0 || !Number.isFinite(spacingY) || spacingY <= 0) {
    throw new Error("Rectangle dimensions are too small or large for the requested subdivisions.");
  }
  const nodeCount = (divisionsX + 1) * (divisionsY + 1);
  if (!Number.isSafeInteger(nodeCount) || nodeCount > MAX_STRUCTURED_MESH_NODES) {
    throw new Error(`Structured mesh node limit exceeded: ${nodeCount} requested; maximum is ${MAX_STRUCTURED_MESH_NODES}.`);
  }
  const nodes: Node2D[] = [];
  const nodeId = (i: number, j: number) => `N${j * (divisionsX + 1) + i + 1}`;
  for (let j = 0; j <= divisionsY; j++) for (let i = 0; i <= divisionsX; i++) {
    const x = width * (i / divisionsX), y = height * (j / divisionsY);
    if (!Number.isFinite(x) || !Number.isFinite(y)) throw new Error("Generated mesh coordinates exceed the finite numeric range.");
    nodes.push({ id: nodeId(i, j), x, y });
  }
  const elements: Q4Element2D[] = [];
  for (let j = 0; j < divisionsY; j++) for (let i = 0; i < divisionsX; i++) {
    elements.push({
      id: `Q${j * divisionsX + i + 1}`,
      nodes: [nodeId(i, j), nodeId(i + 1, j), nodeId(i + 1, j + 1), nodeId(i, j + 1)],
      material: materialId
    });
  }
  return { nodes, elements, width, height, divisionsX, divisionsY };
}

export function createStructuredQ4Model(
  options: StructuredRectangleOptions,
  materials: PlaneStressQ4Model["materials"]
): PlaneStressQ4Model {
  const mesh = generateStructuredQ4Rectangle(options);
  const material = materials.find(item => item.id === options.materialId);
  if (!material) throw new Error("The selected Q4 mesh material does not exist.");
  if (!Number.isFinite(material.E) || material.E <= 0 || !Number.isFinite(material.nu)
    || material.nu <= -1 || material.nu >= 0.5 || !Number.isFinite(material.thickness) || material.thickness <= 0) {
    throw new Error("The selected Q4 mesh material has invalid elastic properties or thickness.");
  }
  return {
    nodes: mesh.nodes,
    elements: mesh.elements,
    materials: materials.map(item => ({ ...item })),
    loads: [], supports: [], edgeTractions: [], bodyForces: []
  };
}


export type StructuredQ8Mesh = {
  nodes: Node2D[];
  elements: Q8Element2D[];
  width: number;
  height: number;
  divisionsX: number;
  divisionsY: number;
};

/**
 * Conforming structured Q8 mesh. Corner and midside nodes are globally shared;
 * no element-centre nodes are created. Connectivity is CCW corners followed by
 * midsides [bottom, right, top, left].
 */
export function generateStructuredQ8Rectangle(options: StructuredRectangleOptions): StructuredQ8Mesh {
  const { width, height, divisionsX, divisionsY, materialId } = options;
  if (!Number.isFinite(width) || width <= 0 || !Number.isFinite(height) || height <= 0) {
    throw new Error("Rectangle width and height must be finite positive metre values.");
  }
  if (!Number.isSafeInteger(divisionsX) || divisionsX < 1
    || !Number.isSafeInteger(divisionsY) || divisionsY < 1) {
    throw new Error("Structured Q8 mesh divisions must be positive integers.");
  }
  if (!materialId.trim()) throw new Error("A valid material ID is required for structured Q8 meshing.");
  const spacingX = width / divisionsX, spacingY = height / divisionsY;
  if (!Number.isFinite(spacingX) || spacingX <= 0 || !Number.isFinite(spacingY) || spacingY <= 0) {
    throw new Error("Rectangle dimensions are too small or large for the requested subdivisions.");
  }
  const nodeCount = (divisionsX + 1) * (divisionsY + 1)
    + divisionsX * (divisionsY + 1) + (divisionsX + 1) * divisionsY;
  if (!Number.isSafeInteger(nodeCount) || nodeCount > MAX_STRUCTURED_MESH_NODES) {
    throw new Error(`Structured Q8 mesh node limit exceeded: ${nodeCount} requested; maximum is ${MAX_STRUCTURED_MESH_NODES}.`);
  }
  const nodes: Node2D[] = [];
  const nodeId = (i: number, j: number) => `Q8N_${i}_${j}`;
  for (let j = 0; j <= 2 * divisionsY; j++) {
    for (let i = 0; i <= 2 * divisionsX; i++) {
      if (i % 2 === 1 && j % 2 === 1) continue;
      const x = width * (i / (2 * divisionsX));
      const y = height * (j / (2 * divisionsY));
      if (!Number.isFinite(x) || !Number.isFinite(y)) {
        throw new Error("Generated Q8 mesh coordinates exceed the finite numeric range.");
      }
      nodes.push({ id: nodeId(i, j), x, y });
    }
  }
  const elements: Q8Element2D[] = [];
  for (let j = 0; j < divisionsY; j++) {
    for (let i = 0; i < divisionsX; i++) {
      const x = 2 * i, y = 2 * j;
      elements.push({
        id: `Q8_${j * divisionsX + i + 1}`,
        nodes: [
          nodeId(x, y), nodeId(x + 2, y), nodeId(x + 2, y + 2), nodeId(x, y + 2),
          nodeId(x + 1, y), nodeId(x + 2, y + 1), nodeId(x + 1, y + 2), nodeId(x, y + 1)
        ],
        material: materialId
      });
    }
  }
  return { nodes, elements, width, height, divisionsX, divisionsY };
}

export function createStructuredQ8Model(
  options: StructuredRectangleOptions,
  materials: Q8Model2D["materials"]
): Q8Model2D {
  const mesh = generateStructuredQ8Rectangle(options);
  const material = materials.find(item => item.id === options.materialId);
  if (!material) throw new Error("The selected Q8 mesh material does not exist.");
  if (!Number.isFinite(material.E) || material.E <= 0 || !Number.isFinite(material.nu)
    || material.nu <= -1 || material.nu >= 0.5 || !Number.isFinite(material.thickness) || material.thickness <= 0) {
    throw new Error("The selected Q8 mesh material has invalid elastic properties or thickness.");
  }
  return {
    ...mesh, materials: materials.map(item => ({ ...item })), loads: [], supports: [],
    edgeTractions: [], edgePressures: [], bodyForces: []
  };
}
