# NAFEMS P07 IC6 — circular membrane point-load reconstruction study

## Status

**Strong numerical reproduction achieved with the independent 10 MN input-deck variant; benchmark load specification remains unresolved.**

The geometry is reconstructed as a 90-degree annular sector with the point load at the midpoint of the outer arc. Q4 and Q8 both reproduce the published `SYY(D)=-53.2 MPa` target to within 0.5% when the point-load resultant is 10 MN. When the same model uses the 5 MN magnitude stated by vendor verification pages, the stress is almost exactly half. The remaining issue is therefore not solver convergence: it is a factor-of-two inconsistency in the published input description.

## Reference information

NAFEMS P07 Volume 1 identifies Test 6 as “Circular Membrane - Point Load”. Vendor descriptions state:

- circular membrane, thickness 1 m;
- isotropic material, E=210 GPa and nu=0.3;
- zero hoop displacement on the two straight radial edges;
- a 5000 kN (5 MN) radially inward point load at B;
- requested stress component `SYY` at D=(10,0) m;
- reference value `SYY(D)=-53.2 MPa`.

SOLIDWORKS reports 53.4 MPa against the 53.2 MPa reference. Autodesk Robot reports -61.43 MPa for its 16x2 shell quadrilateral mesh, a 15.47% difference from the same reference.

An independent academic exercise from CIMEC/Universidad Nacional del Litoral reproduces the IC6 case and provides a reduced-sector input deck. Its coordinates define a 90-degree annular sector with inner radius 10 m, outer radius 11 m, radial edges at 0 and 90 degrees, and B at the outer-arc midpoint (radius 11 m, angle 45 degrees). The deck applies `Fx=Fy≈-7.071 MN`, a 10 MN radial resultant, and reports Q4 mesh convergence to approximately 53.056 MPa. This is useful independent evidence, but it is not the original NAFEMS specification and its 10 MN load conflicts with the 5 MN vendor descriptions.

Sources:
- [NAFEMS P07 Volume 1 catalogue](https://www.nafems.org/publications/browse_buy/browse_by_topic/linear/p07/) — identifies Test 6 as circular membrane point load.
- [SOLIDWORKS 2026 — Radial Loading of Circular Membrane](https://help.solidworks.com/2026/english/simtutorialonline/r_radial_loaading_circular_membrane.htm) — 5000 kN point-load description and 53.2/53.4 MPa reference/result.
- [Autodesk Robot NAFEMS verification manual, Test IC6](https://www.scribd.com/document/859577957/RSA-Verification-Manual-NAFEMS-enu) — 5000 kN load and -61.43 MPa Robot result against -53.2 MPa target.
- [CIMEC/Universidad Nacional del Litoral exercise guide, page 4](https://cimec.org.ar/foswiki/pub/Main/Cimec/MetodosNumericosYSimulacion/Guia_Referencia.pdf) — identifies the exercise as NAFEMS IC6 and describes the symmetry-reduced geometry.
- [CIMEC IC6 input-deck text extraction](https://www.scribd.com/document/798474536/wuolah-free-MAT-femCastellano-gulag-free) — provides explicit quarter-annulus coordinates, supports, 10 MN point-load components, and Q4 convergence values.

## Current geometry and load variants

Civil uses the quarter-annulus geometry:

- inner radius 10 m, outer radius 11 m;
- sector angle 90 degrees;
- radial symmetry edges at 0 and 90 degrees;
- `E=210 GPa`, `nu=0.3`, thickness 1 m;
- point B at the midpoint of the outer arc, `B=(11/sqrt(2),11/sqrt(2))`;
- target D at `(10,0)`;
- the inward radial point load at B is resolved into equal negative x and y components.

The two load cases are explicit:
- vendor-described case: 5 MN resultant;
- independent academic input-deck case: 10 MN resultant.

The earlier reconstruction with B at (0,11) and a 2.5 MN symmetry share was the wrong point location. A full-ring model with eight loads at sector midpoints was also rejected because it represented a different load pattern. Neither is part of the current implementation.

Implementation:
- Q4: `src/fem/benchmarks/q4-nafems-p07-ic6.ts`
- Q8: `src/fem/benchmarks/q8-nafems-p07-ic6.ts`

## Current Civil mesh-study results

CI run [47306864602](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/47306864602) passed TypeScript validation, all unit/integration tests and production bundling: 699 passed, 7 skipped.

### Q4 plane-stress

| Radial × angular | 5 MN: SYY(D) MPa | 5 MN error | 10 MN: SYY(D) MPa | 10 MN error |
|---:|---:|---:|---:|---:|
| 2 × 16 | -20.6535 | 61.18% | -41.3070 | 22.36% |
| 4 × 32 | -25.0549 | 52.90% | -50.1098 | 5.81% |
| 8 × 64 | -26.4256 | 50.33% | -52.8513 | 0.66% |
| 16 × 128 | -26.7137 | 49.79% | -53.4274 | 0.43% |

The 10 MN, 16×128 solve used PCG with incomplete-Cholesky zero-fill preconditioning (219 iterations). Relative force imbalance was 1.50e-10, moment residual was 2.76e-7 N·m, and reduced-system relative residual was 9.10e-11.

### Q8 plane-stress

| Radial × angular | 5 MN: SYY(D) MPa | 5 MN error | 10 MN: SYY(D) MPa | 10 MN error |
|---:|---:|---:|---:|---:|
| 1 × 16 | -26.1373 | 50.87% | -52.2746 | 1.74% |
| 2 × 32 | -26.5879 | 50.02% | -53.1758 | 0.046% |
| 4 × 64 | -26.6694 | 49.87% | -53.3388 | 0.26% |

At 10 MN and 4×64, relative force imbalance was 5.66e-13, moment residual was 3.43e-5 N·m, and reduced-system relative residual was 7.11e-13. All Q8 mesh Jacobians were valid.

Both formulations independently reproduce the 53.2 MPa target with the 10 MN input-deck variant to within 0.5%. The 5 MN case gives approximately half the stress, as expected for this linear-elastic model. This strongly isolates the remaining issue to the load magnitude/specification, rather than solver convergence or Q4/Q8 formulation.

## Qualification decision and next evidence needed

1. Keep both 5 MN and 10 MN cases in the regression study; do not silently select one.
2. Obtain the original NAFEMS P07 IC6 figure/specification or original input deck and resolve why vendor manuals say 5 MN while the independent convergent input deck uses a 10 MN resultant.
3. Compare the original stress component, sign convention, and exact point B/D definitions against the current model.
4. Only qualify IC6 after the authoritative load magnitude and symmetry interpretation are resolved.

The 10 MN variant is a strong candidate reconstruction because both Q4 and Q8 match the reference, but agreement with a target does not override the conflicting 5 MN descriptions.
