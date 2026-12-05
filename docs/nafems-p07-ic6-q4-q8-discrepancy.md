# NAFEMS P07 IC6 — unresolved source geometry and exploratory reconstruction

## Qualification status

**Exploratory reconstruction closed; original NAFEMS P07 IC6 remains unqualified.** The current evidence closes the provisional Autodesk Robot-style shell reconstruction as an explicitly bounded CalculiX study. It does not qualify or claim exact reproduction of the original NAFEMS/FEBSTA model.

The earlier Civil Q4/Q8 quarter-annulus implementation with B=(0,11) produced approximately -123 MPa and disproved the previous target-agreement assertions. The later independent CalculiX S4 study, using the provisional shell interpretation, returned -53.4215 MPa at the finest 128×16 mesh (0.416% from the vendor-reported -53.2 MPa target). Four-level mesh sensitivity and force balance now pass for this reconstruction. The source geometry, symmetry reduction and local-axis boundary-condition interpretation are still not established from the original P07 drawing/input, so the numerical agreement is comparative evidence only.

The benchmark target and vendor-described 5 MN load remain supported by public documentation. The model geometry and symmetry interpretation do not.

## Source evidence and conflicts

1. **NAFEMS P07 official catalogue.** Test 6 is “Circular Membrane - Point Load”. The public catalogue does not expose the original one-page FEBSTA Rev.1 geometry drawing or input data.  
   Source: https://www.nafems.org/publications/browse_buy/browse_by_topic/linear/p07/

2. **SOLIDWORKS official 2026/2027 tutorial.** The problem has zero hoop displacement on edges AB and CD; Study B applies a point load of 50×10² kN (5,000 kN = 5 MN) radially inward at B. It specifies shell mesh, thickness 1 m, E=210 GPa, nu=0.3, and target SY at D = 53.2 MPa; SOLIDWORKS reports 53.4 MPa. It points to the local sample file `NAFEMS_IC5_6.SLDPRT`, but does not publish its geometry coordinates in the accessible text.  
   Source: https://help.solidworks.com/2026/english/simtutorialonline/r_radial_loaading_circular_membrane.htm

3. **Autodesk Robot verification manual (secondary mirror).** It also specifies 5,000 kN radially at B, zero hoop displacement on edges AB/CD, shell four-node quadrilaterals, E=210 GPa, nu=0.3, thickness 1 m, and target Syy at point 2=(10,0) of -53.2 MPa. Its reported 16×2 result is -61.43 MPa (15.47% difference), so this is not evidence that every shell formulation reproduces the target exactly.  
   Source: https://www.scribd.com/document/859577957/RSA-Verification-Manual-NAFEMS-enu

4. **MIDAS Civil verification example Static-43/44 (secondary vendor verification document mirrored on Scribd).** The searchable text says “one eighth of the ring” is modeled using nodal restraints in a UCS; inner/outer radii are 10/11 m, thickness 1 m, material E=2.1×10² kN/mm² and nu=0.3; edge AB constrains DX, edge CD constrains Dy in the node local axis; a concentrated 5,000 kN load is applied at A. Its comparison table lists theoretical -53.2 MPa and MIDAS Civil -52.3 MPa for one mesh. The accessible text extraction omits the geometry diagram and UCS orientation, so exact coordinates, point A position and local-axis transformation cannot be reconstructed reliably from the text alone.  
   Source: https://www.scribd.com/document/894004193/Static-43

5. **CIMEC / Universidad Nacional del Litoral guide (2011).** It identifies its exercise as NAFEMS IC6 and describes a plane-strain reduced geometry. Its extracted text does not expose the figure coordinates. This is a separate university reconstruction and cannot be equated automatically with the shell formulations in SOLIDWORKS/Robot.  
   Source: https://cimec.org.ar/foswiki/pub/Main/Cimec/MetodosNumericosYSimulacion/Guia_Referencia.pdf

6. **Independent 10 MN quarter-sector deck text.** A separate secondary source describes a quarter-annulus and a 10 MN resultant. It conflicts with two vendor verification descriptions and the MIDAS 5 MN example. It is not authoritative evidence for changing the official load to 10 MN. The 10 MN case is now retained only as a linear scaling sensitivity, not as a benchmark input.

## Engineering decision

- The vendor-described point-load magnitude is 5 MN. Two vendor verification descriptions independently report it; MIDAS also reports a 5,000 kN load.
- The current Civil quarter-annulus geometry with B=(0,11), plane-stress/plane-strain variants, and six/ten support constraints is not proven to be the original NAFEMS model. The MIDAS source instead says one-eighth of the ring and local UCS restraints.
- Shell, plane-stress and plane-strain formulations are not interchangeable without establishing the model kinematics and stress measure.
- The 10 MN input must not be used to force agreement with the -53.2 MPa target.
- The original P07/FEBSTA drawing, the SOLIDWORKS sample `NAFEMS_IC5_6.SLDPRT`, or a fully dimensioned/axis-defined input deck is required before changing the geometry or qualifying IC6.

## Current Civil test meaning

The Q4/Q8 tests now exercise only the *existing provisional reconstruction*:
- finite, stable computed stress at D for each documented mesh;
- applied point-load resultant and global force/moment balance;
- reduced-system residual and Q8 Jacobian validity;
- four mesh levels, with the last observed change smaller than the coarse change;
- linear stress scaling when the applied load is doubled from 5 MN to 10 MN.

These are implementation and solution-behaviour checks for the provisional model. They do **not** assert that the stress matches -53.2 MPa, and they do not qualify the original benchmark. The 10 MN case is named load-scaling sensitivity only.

Latest observed CI values before the test correction:
- Q4, 5 MN, 16×128: -123.600611 MPa;
- Q8, 5 MN, 8×64: -123.256343 MPa;
- Q4/Q8 force imbalance and algebraic residuals were small, so the discrepancy is not explained by solver non-convergence.

## Acceptance criteria to qualify IC6

1. Obtain the original NAFEMS figure/specification or original model file.
2. Extract and independently review exact ring sector, points A/B/C/D, coordinate systems, radial directions and all boundary constraints.
3. Reconcile whether the physical model is a shell/membrane or a 2D plane-stress/plane-strain reduction; establish thickness and reported stress component.
4. Reproduce the 5 MN load resultant and its line of action in the full model and symmetry-reduced model, including any symmetry scaling.
5. Check applied force, moment, reaction balance, local coordinate restraints and the exact stress quantity at D.
6. Run at least four mesh levels and compare Q4/Q8 with the same geometry, formulation and quantity of interest. Do not infer GCI/Richardson bounds unless the refinement ratios and asymptotic assumptions are justified.
7. Update this document and `docs/fem-verification-strategy.md`; record raw outputs and CI commit.
8. Keep IC6 marked exploratory/unqualified until all criteria pass.

## References

- NAFEMS P07: https://www.nafems.org/publications/browse_buy/browse_by_topic/linear/p07/
- SOLIDWORKS 2026: https://help.solidworks.com/2026/english/simtutorialonline/r_radial_loaading_circular_membrane.htm
- Autodesk Robot verification manual: https://www.scribd.com/document/859577957/RSA-Verification-Manual-NAFEMS-enu
- MIDAS Civil Static-43/44: https://www.scribd.com/document/894004193/Static-43
- CIMEC guide: https://cimec.org.ar/foswiki/pub/Main/Cimec/MetodosNumericosYSimulacion/Guia_Referencia.pdf
- NAFEMS mesh convergence: https://www.nafems.org/publications/knowledge-base/the-importance-of-mesh-convergence-part-1/
- ASME V&V 10-2019: https://iecdown.world/asme/ASME%20V%26V%2010%202019.pdf
- Abaqus linear elasticity: https://docs.software.vt.edu/abaqusv2025/English/SIMACAEMATRefMap/simamat-c-linearelastic.htm
