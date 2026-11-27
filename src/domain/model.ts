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
  | { type: "linear-static"; elementFamily: "truss-2d" };
