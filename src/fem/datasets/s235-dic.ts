import type {
  PlaneStressMaterial2D,
  Q8EdgeTraction2D,
  Q8Model2D,
  Q8Support2D,
  Node2D,
  Q8Element2D
} from "../../domain/model";

/**
 * Import adapter for the public S235 DIC dataset (Zenodo 10.5281/zenodo.11257192).
 *
 * Source coordinates/displacements are in mm. Civil's Q8 model uses SI units.
 * This module deliberately does not infer supports or loaded boundary edges.
 */
export type S235DisplacementPoint = {
  x: number;
  y: number;
  ux: number;
  uy: number;
  nodeId?: string;
};

export type S235DICImport = {
  nodes: Node2D[];
  elements: Q8Element2D[];
  interpolated: S235DisplacementPoint[];
  rawMeasuredRegion: S235DisplacementPoint[];
  sourceCounts: {
    meshNodes: number;
    q8Elements: number;
    interpolatedPoints: number;
    rawPoints: number;
    rawPointsInMeasuredRegion: number;
    interpolatedPointsMatchedToMesh: number;
  };
  sourceUnits: "mm";
  modelUnits: "SI";
};

type CsvRow = Record<string, string>;

function parseCsv(text: string, label: string): CsvRow[] {
  const lines = text.replace(/^\uFEFF/, "").split(/\r?\n/).filter(line => line.trim().length > 0);
  if (lines.length < 2) throw new Error(`${label}: CSV must contain a header and at least one data row.`);
  const split = (line: string): string[] => {
    const cells: string[] = [];
    let cell = "";
    let quoted = false;
    for (let i = 0; i < line.length; i++) {
      const char = line[i];
      if (char === '"') {
        if (quoted && line[i + 1] === '"') { cell += '"'; i++; }
        else quoted = !quoted;
      } else if (char === "," && !quoted) {
        cells.push(cell.trim());
        cell = "";
      } else cell += char;
    }
    if (quoted) throw new Error(`${label}: unterminated quoted CSV field.`);
    cells.push(cell.trim());
    return cells;
  };
  const headers = split(lines[0]);
  if (new Set(headers).size !== headers.length || headers.some(header => !header)) {
    throw new Error(`${label}: CSV headers must be non-empty and unique.`);
  }
  return lines.slice(1).map((line, index) => {
    const cells = split(line);
    if (cells.length !== headers.length) {
      throw new Error(`${label}: row ${index + 2} has ${cells.length} cells; expected ${headers.length}.`);
    }
    return Object.fromEntries(headers.map((header, i) => [header, cells[i]]));
  });
}

function numberCell(row: CsvRow, key: string, label: string, rowNumber: number): number {
  const value = Number(row[key]);
  if (!(key in row) || row[key] === "" || !Number.isFinite(value)) {
    throw new Error(`${label}: invalid numeric value in "${key}" at data row ${rowNumber}.`);
  }
  return value;
}

function requiredHeaders(rows: CsvRow[], headers: string[], label: string): void {
  if (!rows.length) throw new Error(`${label}: no data rows found.`);
  for (const header of headers) {
    if (!(header in rows[0])) throw new Error(`${label}: missing required column "${header}".`);
  }
}

function coordinateKey(xMm: number, yMm: number): string {
  // The published interpolated coordinates are mesh-node coordinates.
  // Rounding at 1e-8 mm tolerates CSV decimal serialization, not geometric remeshing.
  return `${xMm.toFixed(8)}|${yMm.toFixed(8)}`;
}

function readDisplacements(csv: string, label: string): S235DisplacementPoint[] {
  const rows = parseCsv(csv, label);
  const headers = [
    "x-coordinate [mm]", "y-coordinate [mm]",
    "x-displacement [mm]", "y-displacement [mm]"
  ];
  requiredHeaders(rows, headers, label);
  return rows.map((row, index) => ({
    x: numberCell(row, headers[0], label, index + 2),
    y: numberCell(row, headers[1], label, index + 2),
    ux: numberCell(row, headers[2], label, index + 2),
    uy: numberCell(row, headers[3], label, index + 2)
  }));
}

export function importS235DICDataset(input: {
  nodeCoordinatesCsv: string;
  elementIncidencesCsv: string;
  interpolatedDisplacementsCsv: string;
  rawDisplacementsCsv: string;
}): S235DICImport {
  const nodeRows = parseCsv(input.nodeCoordinatesCsv, "S235 node coordinates");
  requiredHeaders(nodeRows, ["node ID", "x-coordinate [mm]", "y-coordinate [mm]"], "S235 node coordinates");
  const sourceNodes = nodeRows.map((row, index) => ({
    sourceId: numberCell(row, "node ID", "S235 node coordinates", index + 2),
    xMm: numberCell(row, "x-coordinate [mm]", "S235 node coordinates", index + 2),
    yMm: numberCell(row, "y-coordinate [mm]", "S235 node coordinates", index + 2)
  }));
  const nodeIds = new Set<number>();
  for (const node of sourceNodes) {
    if (!Number.isInteger(node.sourceId) || nodeIds.has(node.sourceId)) {
      throw new Error("S235 mesh node IDs must be unique integers.");
    }
    nodeIds.add(node.sourceId);
  }
  const nodes: Node2D[] = sourceNodes.map(node => ({
    id: String(node.sourceId), x: node.xMm / 1000, y: node.yMm / 1000
  }));
  const nodeByCoordinate = new Map<string, string>();
  for (const node of sourceNodes) {
    const key = coordinateKey(node.xMm, node.yMm);
    if (nodeByCoordinate.has(key)) throw new Error("S235 mesh contains duplicate node coordinates.");
    nodeByCoordinate.set(key, String(node.sourceId));
  }

  const elementRows = parseCsv(input.elementIncidencesCsv, "S235 Q8 incidences");
  const incidenceHeaders = ["element ID", ...Array.from({ length: 8 }, (_, i) => `node ${i + 1}`)];
  requiredHeaders(elementRows, incidenceHeaders, "S235 Q8 incidences");
  const elementIds = new Set<number>();
  const elements: Q8Element2D[] = elementRows.map((row, index) => {
    const rowNumber = index + 2;
    const elementId = numberCell(row, "element ID", "S235 Q8 incidences", rowNumber);
    if (!Number.isInteger(elementId) || elementIds.has(elementId)) {
      throw new Error("S235 Q8 element IDs must be unique integers.");
    }
    elementIds.add(elementId);
    const connectivity = incidenceHeaders.slice(1).map(header =>
      String(numberCell(row, header, "S235 Q8 incidences", rowNumber))
    );
    if (new Set(connectivity).size !== 8 || connectivity.some(id => !nodeIds.has(Number(id)))) {
      throw new Error(`S235 Q8 element ${elementId} has repeated or unknown node IDs.`);
    }
    return {
      id: String(elementId),
      nodes: connectivity as [string, string, string, string, string, string, string, string],
      material: "s235-dataset-material"
    };
  });

  const interpolated = readDisplacements(input.interpolatedDisplacementsCsv, "S235 interpolated DIC");
  for (const point of interpolated) {
    const nodeId = nodeByCoordinate.get(coordinateKey(point.x, point.y));
    if (!nodeId) throw new Error(`S235 interpolated point (${point.x}, ${point.y}) mm does not match a Q8 mesh node.`);
    point.nodeId = nodeId;
  }
  const raw = readDisplacements(input.rawDisplacementsCsv, "S235 raw DIC");
  const rawMeasuredRegion = raw.filter(point =>
    point.x >= -1e-8 && point.x <= 80 + 1e-8
    && point.y >= -1e-8 && point.y <= 20 + 1e-8
  );

  return {
    nodes,
    elements,
    interpolated: interpolated.map(point => ({
      ...point, x: point.x / 1000, y: point.y / 1000,
      ux: point.ux / 1000, uy: point.uy / 1000
    })),
    rawMeasuredRegion: rawMeasuredRegion.map(point => ({
      ...point, x: point.x / 1000, y: point.y / 1000,
      ux: point.ux / 1000, uy: point.uy / 1000
    })),
    sourceCounts: {
      meshNodes: nodes.length,
      q8Elements: elements.length,
      interpolatedPoints: interpolated.length,
      rawPoints: raw.length,
      rawPointsInMeasuredRegion: rawMeasuredRegion.length,
      interpolatedPointsMatchedToMesh: interpolated.filter(point => Boolean(point.nodeId)).length
    },
    sourceUnits: "mm",
    modelUnits: "SI"
  };
}

/**
 * Construct a Civil Q8 model only after the caller supplies explicit BCs.
 * No default material values or inferred supports/tractions are introduced.
 */
export function createS235Q8Model(
  data: S235DICImport,
  material: Omit<PlaneStressMaterial2D, "id">,
  boundary: { supports: Q8Support2D[]; edgeTractions: Q8EdgeTraction2D[] }
): Q8Model2D {
  if (![material.E, material.nu, material.thickness].every(Number.isFinite)
    || material.E <= 0 || material.nu <= -1 || material.nu >= 0.5 || material.thickness <= 0) {
    throw new Error("S235 material properties must be finite and physically admissible.");
  }
  if (!boundary.supports.length || !boundary.edgeTractions.length) {
    throw new Error("S235 model construction requires explicit supports and edge tractions; boundary conditions are not inferred.");
  }
  return {
    nodes: data.nodes,
    elements: data.elements,
    materials: [{ id: "s235-dataset-material", ...material }],
    loads: [],
    supports: boundary.supports,
    edgeTractions: boundary.edgeTractions
  };
}
