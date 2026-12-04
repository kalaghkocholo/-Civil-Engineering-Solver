# NAFEMS P07 IC4 — Q4 tapered membrane in-plane gravity verification

## Reference case identification

The official NAFEMS P07 Volume 1 catalogue lists Test 4 as **Tapered Membrane - Gravity**. The vendor verification materials clarify the load direction and the distinction from the separate transverse-plate gravity case:

- SOLIDWORKS 2027 describes Study B as a uniform 9.81 m/s² acceleration in global Y, calls it a tapered cantilever, and gives the reference `tau_xy(B)=-0.2 MPa`.
- Autodesk Robot's P07 IC4 comparison gives a 0.2 MPa magnitude target and Q4 mesh-refinement results.
- This is an in-plane gravity load on the tapered membrane. It is not the transverse-Z tapered plate gravity test (P07 IC11).

Sources:
- [NAFEMS P07 Volume 1 catalogue](https://www.nafems.org/publications/browse_buy/browse_by_topic/linear/p07/)
- [SOLIDWORKS 2027 — Tapered Geometry, Gravity Loading](https://help.solidworks.com/2027/english/simtutorialonline/r_tapered_geometry_gravity.htm)
- [Autodesk Robot NAFEMS verification manual (IC4 extract)](https://www.scribd.com/document/859577957/RSA-Verification-Manual-NAFEMS-enu)

## Civil model

- Geometry: trapezoid vertices (0,0), (0,4), (4,3), (4,1) m.
- Plane stress; E=210 GPa, nu=0.3, thickness 0.1 m.
- Density 7000 kg/m³; gravity acceleration 9.81 m/s² in global negative Y.
- Equivalent uniform body force: `by=-68,670 N/m³`.
- The complete left edge is fixed in UX and UY.
- Target: magnitude of `tau_xy(B)` at B=(0,2) m is 0.2 MPa; Civil also reports the signed value.
- Total body-force reference: 82,404 N.
- Q4 stress recovery averages the two raw extrapolated element contributions at B and reports their spread.

Implementation: `src/fem/benchmarks/q4-nafems-p07-ic4.ts`.

## CI mesh study

Run [47299406113](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/47299406113) passed TypeScript validation, all unit/integration tests and production bundling (690 passed, 7 skipped).

| Mesh | Recovered \|tau_xy\| at B (MPa) | Error vs 0.2 MPa | Solver |
|---:|---:|---:|---:|---|
| 2x2 | 0.228941 | 14.471% | sparse Cholesky |
| 4x4 | 0.221981 | 10.990% | sparse Cholesky |
| 8x8 | 0.212921 | 6.460% | sparse Cholesky |
| 16x16 | 0.206651 | 3.325% | sparse Cholesky |
| 32x32 | 0.203056 | 1.528% | PCG + IC(0), 52 iterations |
| 64x64 | 0.201142 | 0.571% | PCG + IC(0), 104 iterations |

At 64x64:
- relative force imbalance: 1.99e-13;
- moment residual: 2.49e-8 N·m;
- reduced-system relative residual: 7.64e-11;
- force reference: 82,404 N.

The result converges monotonically toward the 0.2 MPa target and is within 1% at 64x64. This is strong code-verification evidence for this single in-plane gravity case; it is not validation of the transverse-Z plate benchmark or arbitrary gravity orientations.

## Scope limits

- No plate bending or shell transverse displacement is modelled here.
- The P07 IC11 tapered plate gravity case remains out of scope for the 2D plane-stress formulation.
- The point-stress reference is a published numerical target, not a closed-form exact solution.
- Passing this test does not qualify IC1, IC2, IC3 or other element families automatically.
