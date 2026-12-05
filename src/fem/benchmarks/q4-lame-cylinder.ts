import type { Node2D, PlaneStressQ4Model, PlaneStressMaterial2D } from "../../domain/model";
import { q4ShapeFunctions } from "../q4-element";
import { solveQ4_2DSparse } from "../plane-stress-q4-sparse";
import type { Q4ElementFormulation } from "../plane-stress-q4";

export type Q4LameCylinderRow = {
  radialDivisions: number;
  angularDivisions: number;
  poissonRatio: number;
  totalDofs: number;
  maximumElementEdgeLength: number;
  innerRadialDisplacement: number;
  outerRadialDisplacement: number;
  exactInnerRadialDisplacement: number;
  exactOuterRadialDisplacement: number;
  innerRelativeError: number;
  outerRelativeError: number;
  relativeResidual: number;
  freeDofResidual: number;
  forceBalance: number;
  momentBalanceResidual: number;
  solverIterations: number;
  solverMethod: string;
  requestedPreconditioner: "auto" | "ichol0" | "jacobi";
  fallbackReason: string | null;
  elementFormulation: Q4ElementFormulation;
  stressSamples: Q4LameStressSample[];
};

export type Q4LameStressSample = {
  targetRadius: number;
  targetX: number;
  targetY: number;
  gaussRadius: number;
  gaussAngleRadians: number;
  samplingDistance: number;
  elementId: string;
  gaussPoint: number;
  finiteElementRadialStress: number;
  analyticalRadialStress: number;
  normalizedRadialError: number;
  finiteElementHoopStress: number;
  analyticalHoopStress: number;
  normalizedHoopError: number;
};

export type Q4LameCylinderOptions = {
  innerRadius?: number;
  outerRadius?: number;
  pressure?: number;
  youngsModulus?: number;
  poissonRatio?: number;
  thickness?: number;
  radialDivisions?: number[];
  angularDivisions?: number[];
  elementFormulation?: Q4ElementFormulation;
};

export function createQuarterLameCylinderModel(options: Required<Pick<Q4LameCylinderOptions,
  "innerRadius" | "outerRadius" | "pressure" | "youngsModulus" | "poissonRatio" | "thickness">> &
  { radialDivisions: number; angularDivisions: number }): {
    model: PlaneStressQ4Model;
    innerXNodeId: string;
    innerYNodeId: string;
    outerXNodeId: string;
    outerYNodeId: string;
  } {
  const { innerRadius: a, outerRadius: b, pressure, youngsModulus, poissonRatio, thickness,
    radialDivisions: nr, angularDivisions: nt } = options;
  if (!(a > 0 && b > a && pressure > 0 && youngsModulus > 0 && thickness > 0
    && poissonRatio > 0 && poissonRatio < 0.5 && Number.isInteger(nr) && nr >= 2
    && Number.isInteger(nt) && nt >= 4 && nt % 2 === 0)) {
    throw new Error("Invalid quarter-cylinder benchmark parameters.");
  }
  const material: PlaneStressMaterial2D = {
    id: "LAME-M", E: youngsModulus, nu: poissonRatio, thickness
  };
  const id = (i: number, j: number) => "N" + i + "_" + j;
  const nodes = [];
  for (let i = 0; i <= nr; i++) {
    const radius = a + (b - a) * i / nr;
    for (let j = 0; j <= nt; j++) {
      const theta = Math.PI / 2 * j / nt;
      nodes.push({ id: id(i, j), x: radius * Math.cos(theta), y: radius * Math.sin(theta) });
    }
  }
  const elements = [];
  const edgeTractions = [];
  for (let i = 0; i < nr; i++) for (let j = 0; j < nt; j++) {
    const elementId = "Q" + (i * nt + j + 1);
    elements.push({
      id: elementId,
      nodes: [id(i, j), id(i + 1, j), id(i + 1, j + 1), id(i, j + 1)] as [string, string, string, string],
      material: material.id
    });
    if (i === 0) {
      const thetaMid = Math.PI / 2 * (j + 0.5) / nt;
      edgeTractions.push({
        id: "INNER-P-" + j, element: elementId, edge: 3 as const,
        tx: pressure * Math.cos(thetaMid), ty: pressure * Math.sin(thetaMid)
      });
    }
  }
  const supports = [];
  for (let i = 0; i <= nr; i++) {
    supports.push({ node: id(i, 0), ux: null, uy: 0 });
    supports.push({ node: id(i, nt), ux: 0, uy: null });
  }
  const model: PlaneStressQ4Model = {
    nodes, materials: [material], elements, loads: [], supports,
    edgeTractions, bodyForces: []
  };
  return {
    model,
    innerXNodeId: id(0, 0),
    innerYNodeId: id(0, nt),
    outerXNodeId: id(nr, 0),
    outerYNodeId: id(nr, nt)
  };
}

export function lamePlaneStrainRadialDisplacement(
  radius: number,
  options: { innerRadius: number; outerRadius: number; pressure: number; youngsModulus: number; poissonRatio: number }
): number {
  const { innerRadius: a, outerRadius: b, pressure: p, youngsModulus: E, poissonRatio: nu } = options;
  const A = p * a * a / (b * b - a * a);
  const B = p * a * a * b * b / (b * b - a * a);
  return (1 + nu) / E * ((1 - 2 * nu) * A * radius + B / radius);
}

/** Exact Lamé stresses for an internally pressurized, externally traction-free thick cylinder. */
export function lamePlaneStrainStresses(
  radius: number,
  options: { innerRadius: number; outerRadius: number; pressure: number; poissonRatio: number }
): { radialStress: number; hoopStress: number; axialStress: number } {
  const { innerRadius: a, outerRadius: b, pressure: p, poissonRatio: nu } = options;
  if (![radius, a, b, p, nu].every(Number.isFinite)
    || a <= 0 || b <= a || radius < a || radius > b || p <= 0 || nu <= -1 || nu >= 0.5) {
    throw new Error("Lamé stress evaluation requires innerRadius <= radius <= outerRadius, positive pressure and valid finite parameters.");
  }
  const A = p * a * a / (b * b - a * a);
  const B = p * a * a * b * b / (b * b - a * a);
  return {
    radialStress: A - B / (radius * radius),
    hoopStress: A + B / (radius * radius),
    axialStress: 2 * nu * A
  };
}

export function runQ4LameCylinderStudy(
  suppliedOptions: Q4LameCylinderOptions = {}
): Q4LameCylinderRow[] {
  const options = {
    innerRadius: suppliedOptions.innerRadius ?? 1,
    outerRadius: suppliedOptions.outerRadius ?? 2,
    pressure: suppliedOptions.pressure ?? 1,
    youngsModulus: suppliedOptions.youngsModulus ?? 1000,
    poissonRatio: suppliedOptions.poissonRatio ?? 0.499,
    thickness: suppliedOptions.thickness ?? 1,
    radialDivisions: suppliedOptions.radialDivisions ?? [4, 8, 16, 24],
    angularDivisions: suppliedOptions.angularDivisions ?? [8, 16, 32, 48],
    elementFormulation: suppliedOptions.elementFormulation ?? "standard"
  };
  if (options.radialDivisions.length !== options.angularDivisions.length || options.radialDivisions.length < 2) {
    throw new Error("Lamé cylinder study requires matching radial/angular mesh sequences with at least two levels.");
  }
  const exactInner = lamePlaneStrainRadialDisplacement(options.innerRadius, options);
  const exactOuter = lamePlaneStrainRadialDisplacement(options.outerRadius, options);
  return options.radialDivisions.map((radialDivisions, index) => {
    const angularDivisions = options.angularDivisions[index];
    const { model, innerXNodeId, innerYNodeId, outerXNodeId, outerYNodeId } = createQuarterLameCylinderModel({
      ...options, radialDivisions, angularDivisions
    });
    const solved = solveQ4_2DSparse(model, "plane-strain", {
      linearSolver: "pcg",
      preconditioner: "auto",
      tolerance: 1e-10,
      maxIterations: 100000,
      elementFormulation: options.elementFormulation
    });
    const nodeById = new Map(model.nodes.map(node => [node.id, node]));
    let maximumElementEdgeLength = 0;
    for (const element of model.elements) {
      const vertices = element.nodes.map(id => nodeById.get(id));
      if (vertices.some(node => !node)) throw new Error("Lamé Q4 mesh references a missing node.");
      const corners = vertices as [{x:number;y:number},{x:number;y:number},{x:number;y:number},{x:number;y:number}];
      for (const [a, b] of [[0, 1], [1, 2], [2, 3], [3, 0]] as const) {
        maximumElementEdgeLength = Math.max(maximumElementEdgeLength,
          Math.hypot(corners[a].x - corners[b].x, corners[a].y - corners[b].y));
      }
    }
    const innerRadialDisplacement = 0.5 * (
      solved.displacement[innerXNodeId].ux + solved.displacement[innerYNodeId].uy
    );
    const outerRadialDisplacement = 0.5 * (
      solved.displacement[outerXNodeId].ux + solved.displacement[outerYNodeId].uy
    );

    // Compare radial and hoop stresses at fixed physical radii on the 45-degree ray.
    // The nearest integration-point offset is retained explicitly; no nodal smoothing is applied.
    const nodeById = new Map(model.nodes.map(node => [node.id, node]));
    const gaussPoints: {
      elementId: string; gaussPoint: number; x: number; y: number;
      radialStress: number; hoopStress: number;
    }[] = [];
    for (const element of model.elements) {
      const vertices = element.nodes.map(id => nodeById.get(id));
      if (vertices.some(node => !node)) throw new Error("Lamé Q4 element references a missing node.");
      const corners = vertices as [Node2D, Node2D, Node2D, Node2D];
      for (const [index, point] of solved.elements[element.id].integrationPoints.entries()) {
        const shape = q4ShapeFunctions(point.xi, point.eta);
        const x = shape.reduce((sum, value, corner) => sum + value * corners[corner].x, 0);
        const y = shape.reduce((sum, value, corner) => sum + value * corners[corner].y, 0);
        const theta = Math.atan2(y, x);
        const cosine = Math.cos(theta), sine = Math.sin(theta);
        gaussPoints.push({
          elementId: element.id, gaussPoint: index + 1, x, y,
          radialStress: point.stress.sx * cosine * cosine
            + point.stress.sy * sine * sine + 2 * point.stress.txy * sine * cosine,
          hoopStress: point.stress.sx * sine * sine
            + point.stress.sy * cosine * cosine - 2 * point.stress.txy * sine * cosine
        });
      }
    }
    const stressSamples: Q4LameStressSample[] = [0.25, 0.5, 0.75].map(fraction => {
      const targetRadius = options.innerRadius + fraction * (options.outerRadius - options.innerRadius);
      const targetX = targetRadius / Math.sqrt(2), targetY = targetX;
      let nearest = gaussPoints[0];
      let samplingDistance = Number.POSITIVE_INFINITY;
      for (const point of gaussPoints) {
        const distance = Math.hypot(point.x - targetX, point.y - targetY);
        if (distance < samplingDistance) {
          nearest = point;
          samplingDistance = distance;
        }
      }
      if (!nearest) throw new Error("Lamé Q4 benchmark has no integration-point stress samples.");
      const gaussRadius = Math.hypot(
        targetX + (nearest.x - targetX), targetY + (nearest.y - targetY)
      );
      const exact = lamePlaneStrainStresses(gaussRadius, options);
      return {
        targetRadius, targetX, targetY, gaussRadius,
        gaussAngleRadians: Math.atan2(nearest.y, nearest.x),
        samplingDistance, elementId: nearest.elementId, gaussPoint: nearest.gaussPoint,
        finiteElementRadialStress: nearest.radialStress,
        analyticalRadialStress: exact.radialStress,
        normalizedRadialError: Math.abs(nearest.radialStress - exact.radialStress) / options.pressure,
        finiteElementHoopStress: nearest.hoopStress,
        analyticalHoopStress: exact.hoopStress,
        normalizedHoopError: Math.abs(nearest.hoopStress - exact.hoopStress) / options.pressure
      };
    });
    return {
      radialDivisions, angularDivisions, poissonRatio: options.poissonRatio, totalDofs: model.nodes.length * 2,
      maximumElementEdgeLength,
      innerRadialDisplacement, outerRadialDisplacement,
      exactInnerRadialDisplacement: exactInner, exactOuterRadialDisplacement: exactOuter,
      innerRelativeError: Math.abs(innerRadialDisplacement - exactInner) / Math.abs(exactInner),
      outerRelativeError: Math.abs(outerRadialDisplacement - exactOuter) / Math.abs(exactOuter),
      relativeResidual: solved.solver.relativeResidual,
      freeDofResidual: solved.freeDofResidual,
      forceBalance: solved.forceBalance.resultant,
      momentBalanceResidual: solved.momentBalance.residual,
      solverIterations: solved.solver.iterations,
      solverMethod: solved.solver.method,
      requestedPreconditioner: solved.solver.requestedPreconditioner,
      fallbackReason: solved.solver.fallbackReason,
      elementFormulation: options.elementFormulation,
      stressSamples
    };
  });
}
