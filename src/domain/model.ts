/**
 * Canonical engineering-domain types.
 * Geometry is expressed in metres, material modulus in pascals,
 * cross-sectional area in square metres and nodal forces in newtons.
 * These are domain definitions only; numerical algorithms belong in solver modules.
 */

export type Node2D = {
  id: string;
  x: number;
  y: number;
};

export type TrussMember2D = {
  id: string;
  a: string;
  b: string;
  E: number;
  A: number;
};

export type NodalLoad2D = {
  node: string;
  fx: number;
  fy: number;
};

export type NodalSupport2D = {
  node: string;
  ux: boolean;
  uy: boolean;
};

export type Truss2DModel = {
  nodes: Node2D[];
  members: TrussMember2D[];
  loads: NodalLoad2D[];
  supports: NodalSupport2D[];
};

/** Backward-compatible model name used by the first truss solver kernel. */
export type Model = Truss2DModel;

export type SIUnitSystem = "SI";

export type AnalysisDefinition =
  | { type: "linear-static"; elementFamily: "truss-2d" }
  | PlaneStressCSTAnalysis
  | PlaneStrainCSTAnalysis
  | PlaneStressQ4Analysis\n  | PlaneStressQ8Analysis;


/** Isotropic, linear-elastic material for 2D plane-stress continuum elements. */
export type PlaneStressMaterial2D = {
  id: string;
  E: number;
  nu: number;
  thickness: number;
};

/** Three-node constant-strain triangle; node order may be clockwise or counter-clockwise. */
export type CSTElement2D = {
  id: string;
  nodes: [string, string, string];
  material: string;
};

/** Constant global traction on a straight CST edge; traction components are N/m². */
export type PlaneStressEdgeTraction2D = {
  id: string;
  element: string;
  /** 0: nodes 1-2, 1: nodes 2-3, 2: nodes 3-1 in the element connectivity order. */
  edge: 0 | 1 | 2;
  tx: number;
  ty: number;
};

/** Constant body-force density over one CST element; components are N/m³. */
export type PlaneStressBodyForce2D = {
  id: string;
  element: string;
  bx: number;
  by: number;
};

/** Prescribed in-plane displacements; null means the corresponding DOF is free. */
export type PlaneStressSupport2D = {
  node: string;
  ux: number | null;
  uy: number | null;
};

export type PlaneStressCSTModel = {
  nodes: Node2D[];
  materials: PlaneStressMaterial2D[];
  elements: CSTElement2D[];
  loads: NodalLoad2D[];
  supports: PlaneStressSupport2D[];
  /** Optional for backward compatibility with earlier CESPROJ v2 files. */
  edgeTractions?: PlaneStressEdgeTraction2D[];
  /** Optional constant element body-force densities in N/m³. */
  bodyForces?: PlaneStressBodyForce2D[];
};

export type PlaneStressCSTAnalysis = {
  type: "linear-static";
  elementFamily: "cst-2d";
  formulation: "plane-stress";
};

export type PlaneStrainCSTAnalysis = {
  type: "linear-static";
  elementFamily: "cst-2d";
  formulation: "plane-strain";
};


/** Four-node bilinear isoparametric quadrilateral for 2D continuum analysis. */
export type Q4Element2D = {
  id: string;
  nodes: [string, string, string, string];
  material: string;
};

export type PlaneStressQ4EdgeTraction2D = {
  id: string;
  element: string;
  /** 0: nodes 1-2, 1: nodes 2-3, 2: nodes 3-4, 3: nodes 4-1. */
  edge: 0 | 1 | 2 | 3;
  tx: number;
  ty: number;
};

export type PlaneStressQ4BodyForce2D = {
  id: string;
  element: string;
  bx: number;
  by: number;
};

export type PlaneStressQ4Model = {
  nodes: Node2D[];
  materials: PlaneStressMaterial2D[];
  elements: Q4Element2D[];
  loads: NodalLoad2D[];
  supports: PlaneStressSupport2D[];
  edgeTractions?: PlaneStressQ4EdgeTraction2D[];
  bodyForces?: PlaneStressQ4BodyForce2D[];
};

export type PlaneStressQ4Analysis = {
  type: "linear-static";
  elementFamily: "q4-2d";
  formulation: "plane-stress" | "plane-strain";
};


/** Eight-node serendipity isoparametric quadrilateral for experimental 2D continuum analysis. */
export type Q8Element2D = {
  id: string;
  /** CCW corners [1,2,3,4], then midsides [12,23,34,41]. */
  nodes: [string, string, string, string, string, string, string, string];
  material: string;
};

export type Q8EdgeTraction2D = {
  id: string;
  element: string;
  /** 0: nodes 1-2, 1: nodes 2-3, 2: nodes 3-4, 3: nodes 4-1. */
  edge: 0 | 1 | 2 | 3;
  tx: number;
  ty: number;
};

export type Q8EdgePressure2D = {
  id: string;
  element: string;
  edge: 0 | 1 | 2 | 3;
  /** Positive pressure is compressive and acts inward. */
  pressure: number;
};

export type Q8BodyForce2D = {
  id: string;
  element: string;
  bx: number;
  by: number;
};

/** Prescribed in-plane displacements; null means the corresponding DOF is free. */
export type Q8Support2D = {
  node: string;
  ux: number | null;
  uy: number | null;
};

export type Q8Model2D = {
  nodes: Node2D[];
  materials: PlaneStressMaterial2D[];
  elements: Q8Element2D[];
  loads: NodalLoad2D[];
  supports: Q8Support2D[];
  edgeTractions?: Q8EdgeTraction2D[];
  edgePressures?: Q8EdgePressure2D[];
  bodyForces?: Q8BodyForce2D[];
};

export type PlaneStressQ8Analysis = {
  type: "linear-static";
  elementFamily: "q8-2d";
  formulation: "plane-stress" | "plane-strain";
};
