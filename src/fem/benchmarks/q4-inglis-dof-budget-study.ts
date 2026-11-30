import { generateQ4PlateWithEllipticalHole } from "./q4-inglis-ellipse";
import { runQ4InglisAdaptiveComparison, type Q4InglisAdaptiveRow } from "./q4-inglis-adaptive";

export type Q4InglisDofBudgetStudyOptions = {
  budgetCaps?: number[];
  halfWidth?: number;
  circumferentialDivisions?: number;
  radialDivisions?: number;
  sampleOffsets?: number[];
  maxCycles?: number;
  maxBudgetGapFraction?: number;
  semiMajorAxis?: number;
  semiMinorAxis?: number;
};

export type Q4InglisDofBudgetCandidate = {
  budgetCap: number;
  strategy: Q4InglisAdaptiveRow["strategy"];
  /** Matched quantity: final free reduced-system dimension actually solved. */
  dofs: number;
  nodalDofs: number;
  independentDofs: number;
  mpcDependentDofs: number;
  dirichletConstrainedDofs: number;
  cyclesCompleted: number;
  stopReason: string;
  relativeResidual: number;
  forceBalanceRelative: number;
  iterations: number;
  samples: {
    targetX: number;
    mappingResidual: number;
    finiteElementSigmaY: number;
    analyticalSigmaY: number;
    normalizedAbsoluteError: number;
  }[];
  rmsNormalizedError: number;
  maximumNormalizedError: number;
  apexStressConcentration: number;
  apexNormalizedError: number;
  nearApexGradient: Q4InglisAdaptiveRow["nearApexGradient"];
};

export type Q4InglisDofBudgetPair = {
  globalDorfler: Q4InglisDofBudgetCandidate;
  criticalZoneWeighted: Q4InglisDofBudgetCandidate;
  dofGapFraction: number;
};

export type Q4InglisDofBudgetStudy = {
  configuration: {
    budgetCaps: number[];
    halfWidth: number;
    circumferentialDivisions: number;
    radialDivisions: number;
    sampleOffsets: number[];
    maxCycles: number;
    maxBudgetGapFraction: number;
    solver: "sparse-IC0-PCG";
  };
  globalCandidates: Q4InglisDofBudgetCandidate[];
  criticalZoneCandidates: Q4InglisDofBudgetCandidate[];
  matchedPairs: Q4InglisDofBudgetPair[];
  unmatchedGlobal: Q4InglisDofBudgetCandidate[];
  unmatchedCriticalZone: Q4InglisDofBudgetCandidate[];
  interpretation: string[];
};

function candidateFromRow(budgetCap: number, row: Q4InglisAdaptiveRow): Q4InglisDofBudgetCandidate {
  return {
    budgetCap, strategy: row.strategy, dofs: row.dofs,
    nodalDofs: row.nodalDofs, independentDofs: row.independentDofs,
    mpcDependentDofs: row.mpcDependentDofs,
    dirichletConstrainedDofs: row.dirichletConstrainedDofs,
    cyclesCompleted: row.cyclesCompleted, stopReason: row.stopReason,
    relativeResidual: row.relativeResidual, forceBalanceRelative: row.forceBalanceRelative,
    iterations: row.iterations,
    samples: row.samples.map(sample => ({
      targetX: sample.targetX, mappingResidual: sample.mappingResidual,
      finiteElementSigmaY: sample.finiteElementSigmaY, analyticalSigmaY: sample.analyticalSigmaY,
      normalizedAbsoluteError: sample.normalizedAbsoluteError
    })),
    rmsNormalizedError: row.rmsNormalizedError, maximumNormalizedError: row.maximumNormalizedError,
    apexStressConcentration: row.apexStressConcentration,
    apexNormalizedError: row.apexNormalizedError,
    nearApexGradient: { ...row.nearApexGradient }
  };
}

function uniqueByDofs(candidates: Q4InglisDofBudgetCandidate[]): Q4InglisDofBudgetCandidate[] {
  const byDofs = new Map<number, Q4InglisDofBudgetCandidate>();
  for (const candidate of candidates) {
    const current = byDofs.get(candidate.dofs);
    if (!current || candidate.budgetCap < current.budgetCap) byDofs.set(candidate.dofs, candidate);
  }
  return [...byDofs.values()].sort((a, b) => a.dofs - b.dofs);
}

type MatchState = { count: number; totalGap: number; pairs: [number, number][] };
function better(left: MatchState, right: MatchState): MatchState {
  if (left.count !== right.count) return left.count > right.count ? left : right;
  if (Math.abs(left.totalGap - right.totalGap) > 1e-12) return left.totalGap < right.totalGap ? left : right;
  return left;
}

/** Maximize one-to-one monotone pairs within tolerance, then minimize total gap. */
export function matchQ4InglisCandidatesByDof(
  globalCandidates: Q4InglisDofBudgetCandidate[],
  criticalCandidates: Q4InglisDofBudgetCandidate[],
  maxBudgetGapFraction = 0.03
): {
  matchedPairs: Q4InglisDofBudgetPair[];
  unmatchedGlobal: Q4InglisDofBudgetCandidate[];
  unmatchedCriticalZone: Q4InglisDofBudgetCandidate[];
} {
  if (!Number.isFinite(maxBudgetGapFraction) || maxBudgetGapFraction < 0 || maxBudgetGapFraction > 0.25) {
    throw new Error("Maximum Inglis DOF budget gap fraction must be in [0, 0.25].");
  }
  const global = uniqueByDofs(globalCandidates);
  const critical = uniqueByDofs(criticalCandidates);
  const dp: MatchState[][] = Array.from({ length: global.length + 1 }, () =>
    Array.from({ length: critical.length + 1 }, () => ({ count: 0, totalGap: 0, pairs: [] }))
  );
  for (let i = 1; i <= global.length; i++) {
    for (let j = 1; j <= critical.length; j++) {
      let best = better(dp[i - 1][j], dp[i][j - 1]);
      const gap = Math.abs(global[i - 1].dofs - critical[j - 1].dofs)
        / Math.max(global[i - 1].dofs, critical[j - 1].dofs);
      if (gap <= maxBudgetGapFraction) {
        const previous = dp[i - 1][j - 1];
        best = better(best, {
          count: previous.count + 1,
          totalGap: previous.totalGap + gap,
          pairs: [...previous.pairs, [i - 1, j - 1]]
        });
      }
      dp[i][j] = best;
    }
  }
  const pairs = dp[global.length][critical.length].pairs;
  const usedGlobal = new Set(pairs.map(pair => pair[0]));
  const usedCritical = new Set(pairs.map(pair => pair[1]));
  return {
    matchedPairs: pairs.map(([i, j]) => ({
      globalDorfler: global[i], criticalZoneWeighted: critical[j],
      dofGapFraction: Math.abs(global[i].dofs - critical[j].dofs)
        / Math.max(global[i].dofs, critical[j].dofs)
    })),
    unmatchedGlobal: global.filter((_, index) => !usedGlobal.has(index)),
    unmatchedCriticalZone: critical.filter((_, index) => !usedCritical.has(index))
  };
}

/** Sweep DOF ceilings on one fixed Inglis model; only solved meshes are matched. */
export function runQ4InglisDofBudgetStudy(
  options: Q4InglisDofBudgetStudyOptions = {}
): Q4InglisDofBudgetStudy {
  const budgetCaps = [...(options.budgetCaps ?? [1500, 2000, 2500, 3000, 3500])];
  const halfWidth = options.halfWidth ?? 6;
  const circumferentialDivisions = options.circumferentialDivisions ?? 32;
  const radialDivisions = options.radialDivisions ?? 8;
  const maxCycles = options.maxCycles ?? 2;
  const maxBudgetGapFraction = options.maxBudgetGapFraction ?? 0.03;
  const semiMajorAxis = options.semiMajorAxis ?? 1;
  const semiMinorAxis = options.semiMinorAxis ?? 0.5;
  const sampleOffsets = [...(options.sampleOffsets ?? [0.1, 0.25, 0.5])];
  if (budgetCaps.length < 2 || budgetCaps.some((cap, index) =>
    !Number.isSafeInteger(cap) || cap < 2 || cap % 2 !== 0
    || (index > 0 && cap <= budgetCaps[index - 1]))) {
    throw new Error("Inglis DOF budget study requires at least two strictly increasing positive even DOF ceilings.");
  }
  if (!Number.isFinite(semiMajorAxis) || !Number.isFinite(semiMinorAxis)
    || semiMajorAxis <= 0 || semiMinorAxis <= 0 || semiMinorAxis >= semiMajorAxis
    || !Number.isFinite(halfWidth) || halfWidth <= semiMajorAxis
    || !Number.isSafeInteger(circumferentialDivisions) || circumferentialDivisions < 8
    || circumferentialDivisions % 8 !== 0
    || !Number.isSafeInteger(radialDivisions) || radialDivisions < 2
    || sampleOffsets.length === 0 || sampleOffsets.some(value => !Number.isFinite(value) || value <= 0)) {
    throw new Error("Inglis DOF budget study has invalid geometry, mesh resolution or physical sample offsets.");
  }
  if (!Number.isFinite(maxBudgetGapFraction) || maxBudgetGapFraction < 0 || maxBudgetGapFraction > 0.25) {
    throw new Error("Maximum Inglis DOF budget gap fraction must be in [0, 0.25].");
  }
  const { model } = generateQ4PlateWithEllipticalHole({
    semiMajorAxis, semiMinorAxis, halfWidth, circumferentialDivisions, radialDivisions
  });
  const initialDofs = 2 * model.nodes.length;
  if (budgetCaps[0] < initialDofs) {
    throw new Error(`Smallest DOF budget ${budgetCaps[0]} is below the initial mesh size of ${initialDofs} DOFs.`);
  }
  const globalCandidates: Q4InglisDofBudgetCandidate[] = [];
  const criticalCandidates: Q4InglisDofBudgetCandidate[] = [];
  for (const budgetCap of budgetCaps) {
    const comparison = runQ4InglisAdaptiveComparison({
      semiMajorAxis, semiMinorAxis, halfWidth, circumferentialDivisions, radialDivisions,
      sampleOffsets, maxCycles, maxDegreesOfFreedom: budgetCap
    });
    globalCandidates.push(candidateFromRow(budgetCap, comparison.rows[0]));
    criticalCandidates.push(candidateFromRow(budgetCap, comparison.rows[1]));
  }
  const matched = matchQ4InglisCandidatesByDof(
    uniqueByDofs(globalCandidates), uniqueByDofs(criticalCandidates), maxBudgetGapFraction
  );
  return {
    configuration: {
      budgetCaps, halfWidth, circumferentialDivisions, radialDivisions,
      sampleOffsets, maxCycles, maxBudgetGapFraction, solver: "sparse-IC0-PCG"
    },
    globalCandidates: uniqueByDofs(globalCandidates),
    criticalZoneCandidates: uniqueByDofs(criticalCandidates),
    ...matched,
    interpretation: [
      "All candidates use the same physical Inglis model, material, loading, supports and exact physical major-axis QoI coordinates; only the maximum allowed DOF ceiling changes.",
      "A budget cap is an upper bound, not a prescribed achieved DOF count. Red refinement and 2:1 closure produce discrete mesh sizes.",
      "Matching is one-to-one and monotone: it maximizes pairs within the declared achieved-DOF gap tolerance, then minimizes their total fractional gap.",
      "Unmatched candidates are retained; no interpolation between meshes is used to manufacture equal budgets.",
      "Read solver DOFs, nodal DOFs, cycles, stop reason, PCG residual, force balance and QoI errors together. Different stop reasons or cycle counts remain visible.",
      "This is a budget-matching diagnostic for one mesh/domain family, not an equal-runtime comparison, certified error bound, independent-software validation or universal strategy ranking."
    ]
  };
}
