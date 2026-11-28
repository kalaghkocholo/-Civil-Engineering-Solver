export type PathProbeCsvSample = {
  distance: number;
  x: number;
  y: number;
  elementId: string | null;
  value: number | null;
  regionIds?: string[];
};

export type PathProbeCsvOptions = {
  analysis: "CST" | "Q4";
  field: string;
  recovery: string;
  displayUnit: string;
  displayScale: number;
  start: { x: number; y: number };
  end: { x: number; y: number };
  vertices?: { x: number; y: number }[];
  geometry?: { type: "polyline" | "circular-arc" | "cubic-bezier"; definition: string };
};

/** Serialize path-probe samples without changing their SI values. */
export function createPathProbeCsv(options: PathProbeCsvOptions, samples: PathProbeCsvSample[]): string {
  if (!options.field.trim() || !options.recovery.trim() || !options.displayUnit.trim()) {
    throw new Error("Path-probe CSV metadata must not be empty.");
  }
  if (!Number.isFinite(options.displayScale) || options.displayScale === 0) {
    throw new Error("Path-probe CSV display scale must be finite and non-zero.");
  }
  const vertices = options.vertices ?? [options.start, options.end];
  if (vertices.length < 2 || vertices.length > 1001
    || vertices.some(point => !Number.isFinite(point.x) || !Number.isFinite(point.y))) {
    throw new Error("Path-probe CSV path vertices must contain 2–1001 finite points.");
  }
  if (options.geometry) {
    try { JSON.parse(options.geometry.definition); }
    catch { throw new Error("Path-probe CSV geometry definition must be valid JSON."); }
  }
  if (samples.length === 0) throw new Error("Path-probe CSV requires at least one sample.");

  const textCell = (value: string) => {
    // Prevent spreadsheet formula execution in user-controlled labels and element IDs.
    const safe = /^[\u0000-\u0020]*[=+@-]/.test(value) ? "'" + value : value;
    return '"' + safe.replace(/"/g, '""') + '"';
  };
  const numberCell = (value: number | null) => {
    if (value === null) return "";
    if (!Number.isFinite(value)) throw new Error("Path-probe CSV cannot contain non-finite numeric values.");
    return String(value);
  };
  const headers = [
    "analysis", "field", "recovery_method", "sample_index",
    "path_start_x_m", "path_start_y_m", "path_end_x_m", "path_end_y_m", "path_vertices_json",
    "distance_m", "x_m", "y_m", "element_id",
    "value_si", "value_display", "display_unit", "inside_mesh", "path_geometry_type", "path_geometry_json", "recovery_region_ids_json"
  ];
  const rows = samples.map((sample, index) => {
    if (![sample.distance, sample.x, sample.y].every(Number.isFinite)) {
      throw new Error("Path-probe CSV sample coordinates and distance must be finite.");
    }
    const siValue = numberCell(sample.value);
    const displayValue = sample.value === null ? null : sample.value * options.displayScale;
    if (displayValue !== null && !Number.isFinite(displayValue)) {
      throw new Error("Path-probe CSV display value overflowed.");
    }
    return [
      textCell(options.analysis), textCell(options.field), textCell(options.recovery),
      String(index + 1),
      numberCell(options.start.x), numberCell(options.start.y),
      numberCell(options.end.x), numberCell(options.end.y), textCell(JSON.stringify(vertices)),
      numberCell(sample.distance), numberCell(sample.x), numberCell(sample.y),
      sample.elementId === null ? "" : textCell(sample.elementId),
      siValue, numberCell(displayValue), textCell(options.displayUnit),
      sample.value === null ? "false" : "true",
      textCell(options.geometry?.type ?? "polyline"),
      textCell(options.geometry?.definition ?? JSON.stringify(vertices)),
      textCell(JSON.stringify(sample.regionIds ?? []))
    ].join(",");
  });
  return "\uFEFF" + headers.join(",") + "\r\n" + rows.join("\r\n") + "\r\n";
}
