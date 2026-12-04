# NAFEMS P07 IC6 — circular membrane point-load discrepancy study

## Status

**Exploratory implementation only — not qualified against the NAFEMS target.**

Civil's Q4 and Q8 quarter-annulus models produce mutually consistent stress responses near 61.7–61.8 MPa at D. This differs materially from the published `SYY(D)=-53.2 MPa` reference. Regression tests now characterize and preserve this discrepancy; they do not label IC6 as a passed benchmark.

## Reference information

NAFEMS lists P07 Test 6 as “Circular Membrane - Point Load”. Accessible vendor descriptions state:

- circular membrane, thickness 1 m;
- isotropic material, E=210 GPa and nu=0.3;
- zero hoop displacement on the two straight radial edges;
- a 5000 kN radially inward point load at B;
- requested stress component `SYY` at D=(10,0) m;
- NAFEMS reference value `SYY(D)=-53.2 MPa`.

SOLIDWORKS' published verification page reports 53.4 MPa for Study B against the 53.2 MPa reference. Autodesk Robot's verification manual reports -61.43 MPa for its 16x2 shell quadrilateral mesh, a 15.47% difference from the same reference. This is a material cross-vendor discrepancy; the reference must not be relaxed merely to match one vendor result.

Sources:
- [NAFEMS P07 Volume 1 catalogue](https://www.nafems.org/publications/browse_buy/browse_by_topic/linear/p07/) — identifies Test 6 as circular membrane point load.
- [SOLIDWORKS 2027 — Radial Loading of Circular Membrane](https://help.solidworks.com/2027/english/simtutorialonline/r_radial_loaading_circular_membrane.htm) — load description and 53.2/53.4 MPa reference/result.
- [Autodesk Robot NAFEMS verification manual, Test IC6](https://www.scribd.com/document/859577957/RSA-Verification-Manual-NAFEMS-enu) — 5000 kN load and -61.43 MPa Robot result against -53.2 MPa target.
- [NAFEMS Elastic Stress Analysis benchmark overview](https://www.nafems.org/publications/pubguide/benchmarks/page1/) — identifies circular membrane point-load cases among the P07/P08 benchmark family.

## Civil reconstruction and load mapping

Civil uses a quarter-annulus reconstruction shared with IC5:

- inner radius 10 m and outer radius 11 m;
- 90-degree annular sector;
- plane-stress continuum model, E=210 GPa, nu=0.3, thickness 1 m;
- roller/symmetry conditions on both radial straight edges, constraining hoop displacement;
- point B=(0,11) m at the outer-arc end;
- target D=(10,0) m on the inner arc.

The accessible text extracts do not include the original IC6 drawing's full dimension callouts. The 10/11 m radii are therefore a reconstruction assumption, cross-checked against the related IC5 model, rather than a fully transcribed dimension specification.

The source describes a 5000 kN full-model radial point load. In the quarter-sector reconstruction B lies on a symmetry cut, so Civil applies the 2500 kN share to this sector. The model contains one point load, not a periodic array of eight loads.

An attempted full-ring model with eight equally spaced 5000 kN point loads was rejected: it represents a different physical load case and produced only about 17.7 MPa at D. It is not part of the current IC6 implementation.

Implementation:
- Q4: `src/fem/benchmarks/q4-nafems-p07-ic6.ts`
- Q8: `src/fem/benchmarks/q8-nafems-p07-ic6.ts`

## Quarter-annulus mesh-study results

The Q4 and Q8 quarter-sector calculations were run in CI run [47303211068](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/47303211068), which passed TypeScript validation, all unit/integration tests and production bundling (699 passed, 7 skipped). The raw diagnostic results are:

### Q4 plane-stress

| Radial × angular | Nodes | Elements | Recovered SYY(D) (MPa) | Difference from -53.2 MPa |
|---:|---:|---:|---:|---:|
| 2 × 16 | 51 | 32 | -46.7517 | 12.12% |
| 4 × 32 | 165 | 128 | -57.7054 | 8.47% |
| 8 × 64 | 585 | 512 | -61.0931 | 14.84% |
| 16 × 128 | 2193 | 2048 | -61.8003 | 16.17% |

The 16×128 solve used PCG with incomplete-Cholesky zero-fill preconditioning (229 iterations). Its relative force imbalance was 1.38e-10, moment residual was 1.29e-4 N·m, and reduced-system relative residual was 9.67e-11.

### Q8 plane-stress

| Radial × angular | Nodes | Elements | Recovered SYY(D) (MPa) | Difference from -53.2 MPa |
|---:|---:|---:|---:|---:|
| 1 × 16 | 83 | 16 | -60.2005 | 13.16% |
| 2 × 32 | 261 | 64 | -61.3828 | 15.38% |
| 4 × 64 | 905 | 256 | -61.6544 | 15.89% |

At 4×64, relative force imbalance was 1.76e-11, moment residual was 1.79e-4 N·m, and reduced-system relative residual was 1.97e-11. All Q8 mesh Jacobians were reported valid.

The two formulations produce similar results at their finest tested levels, around -61.7 to -61.8 MPa, while remaining about 16% from the NAFEMS target. The Autodesk Robot result (-61.43 MPa) is in the same range; SOLIDWORKS reports 53.4 MPa. This is cross-formulation evidence for Civil's current reconstruction, not proof that the reconstruction or the reference stress interpretation is correct.

## Required investigation before qualification

1. Obtain and inspect the original P07 IC6 drawing/specification, especially the exact inner/outer radii, sector angle, point B position, and boundary labels.
2. Confirm the point-load partition implied by the original symmetry model and whether B is exactly on the quarter-sector cut.
3. Compare the exact element stress definition and recovery location used by the benchmark: membrane stress versus shell direct stress, local versus global axes, and nodal extrapolation/averaging.
4. Reproduce the same geometry, mesh topology and boundary-condition interpretation in an independent reference model before changing any physics or expected value.
5. Keep IC6 outside the “qualified benchmark” list until Civil's stress result is reconciled with the 53.2 MPa target or the authoritative specification is shown to differ.

Do not tune the load or alter the reference target merely to make the test green. The current regression tests are diagnostic characterization tests, not benchmark acceptance tests.
