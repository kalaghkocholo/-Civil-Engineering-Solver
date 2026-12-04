# NAFEMS P07 IC6 — circular membrane point-load reconstruction study

## Status

**Diagnostic implementation — benchmark qualification remains open because the documented load magnitude is inconsistent across sources.**

The key geometry is now reconstructed as a 90-degree annular sector with the point load at the midpoint of the outer arc, not at an endpoint of a radial edge. Two published input descriptions disagree on the load magnitude:

- vendor verification pages state 5000 kN (5 MN) radially inward at B;
- an independent university input deck applies components of approximately -7.071 MN in both global directions at B, i.e. a 10 MN resultant, and reports mesh convergence toward the 53.2 MPa reference.

The current Q4/Q8 tests run both 5 MN and 10 MN variants explicitly. Matching the reference with the 10 MN variant is not by itself proof that 10 MN is the intended NAFEMS load.

## Reference information

NAFEMS P07 Volume 1 identifies Test 6 as “Circular Membrane - Point Load”. Vendor descriptions state:

- circular membrane, thickness 1 m;
- isotropic material, E=210 GPa and nu=0.3;
- zero hoop displacement on the two straight radial edges;
- a 5000 kN radially inward point load at B;
- requested stress component `SYY` at D=(10,0) m;
- reference value `SYY(D)=-53.2 MPa`.

SOLIDWORKS reports 53.4 MPa against the 53.2 MPa reference. Autodesk Robot reports -61.43 MPa for its 16x2 shell quadrilateral mesh, a 15.47% difference from the same reference.

An independent academic exercise from CIMEC/Universidad Nacional del Litoral reproduces the IC6 case and provides a reduced-sector input deck. Its coordinates define a 90-degree annular sector with inner radius 10 m, outer radius 11 m, radial edges at 0 and 90 degrees, and B at the outer-arc midpoint (radius 11 m, angle 45 degrees). The deck applies `Fx=Fy≈-7.071 MN`, a 10 MN radial resultant. Its Q4 convergence table reaches approximately 53.056 MPa on the finest listed mesh. This is useful independent evidence, but it is not the original NAFEMS specification and its 10 MN load conflicts with the 5 MN vendor descriptions.

Sources:
- [NAFEMS P07 Volume 1 catalogue](https://www.nafems.org/publications/browse_buy/browse_by_topic/linear/p07/) — identifies Test 6 as circular membrane point load.
- [SOLIDWORKS 2026 — Radial Loading of Circular Membrane](https://help.solidworks.com/2026/english/simtutorialonline/r_radial_loaading_circular_membrane.htm) — 5000 kN point-load description and 53.2/53.4 MPa reference/result.
- [Autodesk Robot NAFEMS verification manual, Test IC6](https://www.scribd.com/document/859577957/RSA-Verification-Manual-NAFEMS-enu) — 5000 kN load and -61.43 MPa Robot result against -53.2 MPa target.
- [CIMEC/Universidad Nacional del Litoral exercise guide, page 4](https://cimec.org.ar/foswiki/pub/Main/Cimec/MetodosNumericosYSimulacion/Guia_Referencia.pdf) — states that the exercise is NAFEMS IC6 and describes use of the symmetry-reduced geometry.
- [CIMEC IC6 input-deck text extraction](https://www.scribd.com/document/798474536/wuolah-free-MAT-femCastellano-gulag-free) — provides the explicit quarter-annulus coordinates, supports, 10 MN point-load components, and Q4 convergence values.

## Current geometry and load variants

Civil now uses the quarter-annulus geometry:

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

The earlier reconstruction with B at (0,11) and a 2.5 MN symmetry share was the wrong point location. A full-ring model with eight loads at sector midpoints was also rejected because it represented a different load pattern. Neither is the current implementation.

Implementation:
- Q4: `src/fem/benchmarks/q4-nafems-p07-ic6.ts`
- Q8: `src/fem/benchmarks/q8-nafems-p07-ic6.ts`

## Qualification criteria

The current regression studies record both load cases and their recovered `SYY(D)` values. They check force and moment balance, reduced-system residual, mesh validity, and Q4/Q8 response. The 10 MN case is expected to be near the 53.2 MPa reference based on the independent academic input deck. The 5 MN case should scale approximately linearly and is not expected to match the same target under the present model.

Do not silently replace the vendor-described 5 MN load with 10 MN, or alter the reference target to force agreement. Before qualification, obtain the original NAFEMS P07 IC6 figure/specification or original input deck and reconcile the load magnitude, symmetry convention, and stress recovery definition.
