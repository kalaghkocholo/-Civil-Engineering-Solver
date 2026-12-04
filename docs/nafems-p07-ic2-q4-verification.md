# NAFEMS P07 IC2 — Q4 tapered membrane inertia verification

## Scope and reference problem

This is the P07 Volume 1 IC2 **Tapered Membrane - Inertia** case. It is not the P08 edge-load case and not the P07 IC4 gravity case.

The Q4 model uses the P07 tapered plane-stress membrane geometry:
- vertices (0,0), (0,4), (4,3), (4,1) m;
- thickness 0.1 m;
- isotropic steel: E=210 GPa, nu=0.3;
- density 7000 kg/m³;
- uniform acceleration 9.81 m/s² in global +X, represented as body force 68,670 N/m³;
- left edge constrained in UX, and B=(0,2) m constrained in UX and UY;
- reference `sigma_xx(B)=0.247 MPa`.

Reference cross-checks used during implementation: DIANA FEA NAFEMS verification manual (P07 IC2 target and Q8 refinement results), SOLIDWORKS Simulation verification material (density, acceleration and target), and Autodesk Robot Structural Analysis verification manual (mesh sequence). The reference value is treated as a benchmark comparison target, not an exact analytic solution.

## Civil implementation

- Model generator: `src/fem/benchmarks/q4-nafems-p07-ic2.ts`.
- Shared trapezoid builder: `createNafemsP07TaperedMembraneModel` in `q4-nafems-p07-ic1.ts`.
- Stress recovery: Q4 2x2 Gauss-point extrapolation followed by area-weighted same-material nodal region averaging.
- Sparse direct Cholesky is used through 16x16. The 32x32 and 64x64 models exceed the configured sparse-direct free-DOF envelope, so they use PCG with IC(0), tolerance 1e-10 and maximum 20,000 iterations.
- The test also checks total body-force reference 82,404 N, global force imbalance, moment residual, reduced-system residual, and monotonic reduction in point-stress error.

## CI mesh study

Run: [GitHub Actions 47234340533](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/47234340533). The overall workflow failed only because the then-current IC3 enhanced-formulation recovery test failed; the IC2 test itself passed (3 tests).

| Mesh | Nodes | Elements | Free DOFs | Recovered sigma_xx(B) MPa | Error vs 0.247 MPa | Solver |
|---:|---:|---:|---:|---:|---:|---|
| 2x2 | 9 | 4 | 14 | 0.182415 | 26.148% | sparse Cholesky |
| 4x4 | 25 | 16 | 44 | 0.211919 | 14.203% | sparse Cholesky |
| 8x8 | 81 | 64 | 152 | 0.229147 | 7.228% | sparse Cholesky |
| 16x16 | 289 | 256 | 560 | 0.238137 | 3.588% | sparse Cholesky |
| 32x32 | 1089 | 1024 | 2144 | 0.242590 | 1.785% | PCG + IC(0), 57 iterations |
| 64x64 | 4225 | 4096 | 8384 | 0.244781 | 0.898% | PCG + IC(0), 111 iterations |

At 64x64:
- force reference: 82,404 N;
- relative force imbalance: 2.82e-13;
- moment residual: -4.07e-10 N·m;
- reduced-system relative residual: 6.20e-11.

The observed trend is monotonic toward the reference. The 64x64 result is within 1% of the published target. This is a mesh-convergence and code-verification result for this one benchmark case; it is not broad validation of all Q4 meshes, material models or load configurations.

## Limitations

- This reproduction uses a structured Q4 plane-stress mesh; it does not reproduce the Q8 results in the reference manuals.
- The reference target is a published numerical benchmark value, not a closed-form exact solution.
- The body force is uniform and aligned with global X only.
- Passing this test does not qualify P07 IC1, IC3 or IC4, nor the separate P08 edge-load case.
