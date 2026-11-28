# Multi-cycle adaptive Q4 solve

The executable orchestration API is `solveQ4Adaptive` in `src/fem/q4-adaptive-solve.ts`. It performs an initial linear-static Q4 solve and SPR-plus-interior-edge-traction-jump estimate (cycle 0), then repeats the existing mark → 2:1 closure → red refinement → load/support transfer → hanging-node MPC → solve → re-estimate workflow.

## Stopping policy

- `targetGlobalRelativeIndicator`: stops when the heuristic global relative indicator is at or below the requested value (default 0.05).
- `maxCycles`: maximum number of completed refinement cycles (default 5); the initial solution is cycle 0.
- `maxDegreesOfFreedom`: user DOF ceiling (default 300). The next mesh size is estimated from the unique planned refinement nodes before mutation. A lower user cap reports `max-dofs`; the hard dense-solver ceiling reports `solver-limit`.
- `minRelativeIndicatorReduction` and `stagnationWindow`: stop after the configured number of consecutive cycles whose relative indicator reduction is below the threshold (defaults 0.01 and 2).
- `markingFraction`: Dörfler fraction used in each cycle (default 0.5).

Stop reasons are `target-indicator`, `max-cycles`, `max-dofs`, `solver-limit`, `stagnation`, and `no-refinement`. A stop reason is a workflow control decision, not a statement that the FE solution is converged.

## Cycle history

The result includes one record for the initial mesh and one for each solved refined mesh: node/element/DOF counts, total and global relative indicator, maximum element indicator, force-balance resultant, free-DOF residual, and number of refined parents. Indicator values may rise or fall between cycles; no monotonicity is assumed. Force balance and residuals are numerical diagnostics and should be interpreted with model units and scale.

## Limits and engineering interpretation

The adaptive Q4 solver remains dense and capped at 300 total DOFs. MPC-aware sparse assembly/solution is not yet available, so the multi-cycle workflow stops before exceeding the effective DOF cap. The SPR-plus-traction-jump estimator is heuristic, not a guaranteed upper bound; target attainment and stagnation are not certified convergence criteria. Independent reference solutions, effectivity studies, mesh-quality checks, and multiple benchmark geometries remain necessary before engineering qualification. This API does not imply equivalence to ANSYS/Abaqus or design-code certification.
