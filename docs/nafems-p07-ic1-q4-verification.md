# NAFEMS P07 IC1 — Q4 tapered-membrane verification

## Scope and provenance

This is an independent Q4 reproduction of **NAFEMS Linear Static Benchmarks, Volume 1 (P07), Test IC1 — Tapered Membrane, End Load**. It is not P08, and it is not the separate modal tapered-membrane benchmark FV32.

The NAFEMS catalogue identifies P07 Volume 1 and lists “Tapered Membrane - End Load” as its first test. The COMSOL Multiphysics Modeling Guide describes a 2D plane-stress tapered membrane example taken from the NAFEMS benchmark collection, including its material, thickness, horizontal end load and support conditions. DIANA's verification manual independently identifies the tapered membrane IC1 case and gives the target `sigma_xx` at B as `6.13e+07 Pa`. The SOFiSTiK verification manual also identifies IC1 as NAFEMS P07 and reports a mesh-refinement table at point B.

Sources:
- NAFEMS, [Linear Static Benchmarks — Volume 1 (P07)](https://www.nafems.org/publications/browse_buy/browse_by_topic/linear/p07/).
- COMSOL, [Modeling Guide 3.4 — Tapered Membrane End Load](https://extras.csc.fi/math/comsol/3.4/doc/multiphysics/modeling.pdf#page=240).
- DIANA FEA, [NAFEMS Benchmarks — Tapered Membrane (tm12q1)](https://manuals.dianafea.com/d103/Verify/Verifyse5.html).
- SOFiSTiK, [Verification Manual — Test IC1](https://www.yumpu.com/en/document/view/21618566/verification-manual-sofistik/4).
- Autodesk Robot, [Verification Manual — NAFEMS IC1 comparison](https://www.scribd.com/document/859577957/RSA-Verification-Manual-NAFEMS-enu).

## Reproduced model

- Analysis: linear-static, 2D plane stress.
- Geometry: trapezoid with vertices `(0,0)`, `(0,4)`, `(4,3)`, `(4,1)` metres.
- Thickness: `0.1 m`.
- Material: isotropic, `E = 210 GPa`, `nu = 0.3`.
- End load: uniform horizontal traction `100 MPa` on the right vertical edge. With 0.1 m thickness this is the published line load `10 MN/m`; the 2 m loaded edge gives a total resultant of `20 MN`.
- Supports: `ux = 0` on the complete left edge; `uy = 0` at `B = (0,2) m`. The point is fully fixed because its x displacement is already fixed by the left-edge condition.
- Quantity of interest: `sigma_xx` at B.
- Published target: `61.3 MPa`.

The structured Q4 mesh uses equal divisions along the trapezoid's horizontal and vertical parametric directions. Even division counts ensure B is a mesh node.

## Civil numerical and post-processing method

- Solver: TypeScript Q4 sparse direct Cholesky, RCM ordering.
- Mesh sequence: `2x2`, `4x4`, `8x8`, `16x16` Q4 elements.
- Stress sampling: four 2x2 Gauss-point stresses are extrapolated to element corners; contributions at B are then area-weighted and averaged within the connected same-material recovery region.
- The reported stress-recovery convention is included in every result row. It is not claimed to be identical to all commercial packages' nodal stress recovery or shell formulations.
- Each mesh reports the recovered stress, absolute and relative difference from 61.3 MPa, reduced-system residual, relative global force imbalance, moment residual, factor nonzeros and the stress recovery method.
- Comparison bands are descriptive only: within 1%, within 5%, or outside 5%. A band is not a certification or a substitute for checking convergence and formulation equivalence.

## Interpretation limits

P07 IC1 is a linear-static plane-stress membrane test. This reproduction qualifies only the implemented Q4 path for this specific model and mesh family. It does not qualify Q4 for arbitrary geometries, shell behavior, bending-dominated structures, nonlinear analyses, or other P07/P08 cases.

The benchmark target is a point stress and is sensitive to element interpolation, mesh density and stress recovery. The NAFEMS target and vendor results are references, not a proof that a Q4 result with a different recovery convention must match at every mesh level. The mesh sequence and numerical residuals must be considered alongside the target difference.

P07 IC1 must not be conflated with P08 Volume 2's separate “Tapered Membrane - Edge Load” catalogue entry, nor with modal tapered-membrane examples.
