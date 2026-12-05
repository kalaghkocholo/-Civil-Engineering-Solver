# FEM verification strategy

## Why verification layers are kept separate

This project distinguishes:
- **Software quality assurance (SQA):** version control, review, unit/component/system tests, regression tests and repeatable CI.
- **Code verification:** evidence that a numerical implementation represents its stated mathematical formulation, using exact/simple-load/patch tests and manufactured solutions.
- **Solution verification:** estimates of numerical error for a particular calculation when an exact solution is unavailable; this includes algebraic, discretization and round-off effects.
- **Validation:** comparison of a verified mathematical model with physical measurements or trusted experiments.

A code-to-code comparison is useful SQA and differential evidence, but it does not independently establish physical correctness. Verification should precede validation.

## Test layers and application to Civil

| Layer | Required evidence | Civil implementation / current boundary |
|---|---|---|
| Input and load mapping | Each load type is checked independently against exact equivalent nodal loads or reactions | Q4 body-force and edge-traction contract tests; an exact single-element reaction test covers one regular geometry and uniform horizontal actions |
| Element formulation | Constant-strain patch and simple-load tests, including non-rectangular patches | Existing Q4/CST/truss patch and manufactured-solution families; distorted multi-element coverage is still limited |
| Linear algebra | Matrix-class assumptions, finite residuals, conditioning and solver failure behavior | Sparse LLT default, explicit experimental LU, residual and condition diagnostics; a successful factorization alone is not a stability certificate |
| Global equilibrium | Force and moment residuals normalized by independent source magnitudes | Scale-aware force and moment diagnostics are reported separately from the reduced-system residual |
| Code verification | Exact/MMS comparisons over multiple mesh levels and observed-order evidence | Q4 and Q8 MMS families; distorted Q4 MMS is being expanded from three to four levels |
| Solution verification | Cell-wise residual contributions, effectivity and refinement studies | Q4 residual-v2 estimator and adaptive-vs-uniform studies; it remains heuristic and is not certified |
| Differential / platform | Same contract and physical cases through independent engines and browser runtimes | TypeScript/Rust comparison and Chromium/Firefox/WebKit Worker smoke; parity is not a substitute for exact references |
| Release assurance | Reproducible CI, production build and explicit supported-scope gate | GitHub Actions validation; unsupported formulations remain rejected rather than silently substituted |

## Load-mapping protocol

For every new load type and element family, prefer a dedicated fixture with:
1. one element or a very small patch;
2. one load type at a time, then a combined-load case;
3. a simple exact resultant and line of action;
4. prescribed displacements sufficient to remove rigid-body modes;
5. reactions compared with analytical equivalent nodal loads;
6. independent checks of total force and moment.

The current Q4 uniform-load test uses a unit square, 0.01 m thickness, 100 Pa top-edge x-traction and 2 N/m³ x-body force. Its expected total force is 1.02 N and its applied moment about the origin is -1.01 N·m. The solver currently rejects zero-free-DOF models, so the test retains one unloaded y DOF while the x-load reactions remain fully determined. See [Q4 distributed-load verification](q4-distributed-load-verification.md).

Future load qualification must add: vertical and oblique tractions, all four edge orientations, pressure-normal loads, nonuniform traction interpolation, multiple elements, distorted elements, and independent body-force/traction superposition.

## MMS and convergence protocol

For each formulation and materially distinct mesh family:
- use a smooth exact or manufactured field and derive source terms analytically;
- measure displacement, strain-energy and stress errors in suitable norms;
- report mesh size, DOFs, algebraic residual, force balance and moment balance separately;
- use at least four mesh levels for an observed-order study;
- fit only within a defensible asymptotic range and report the raw per-level errors;
- keep regular, distorted and random mesh families separate;
- do not impose a theoretical order on a mesh family before its geometry and approximation regime justify it.

A fitted slope or a decreasing error sequence is evidence, not by itself a proof of asymptotic convergence. MMS verifies implementation against a mathematical field; it is not experimental validation.

## Adaptive error estimation protocol

Keep the solve-estimate-mark-refine cycle explicit. For Q4, report volume equilibrium residuals, same-material interior traction jumps, material-interface traction jumps and Neumann-boundary traction residuals separately. Check the estimator against exact energy/stress errors on MMS families and report effectivity indices. Compare adaptive and uniform refinement at equal or transparently reported DOF budgets using the same physical quantity of interest.

Do not require a global estimator to decrease monotonically after every refinement step, and do not call a heuristic estimator reliable or certified solely because one family has a stable effectivity index. Singularities, material interfaces, distorted meshes, boundary conditions and estimator constants require separate evidence.

## Solver and browser differential protocol

Keep these quantities distinct:
- reduced-system relative residual;
- global force imbalance and its load-based reference;
- global moment imbalance and its characteristic-length reference;
- condition estimate;
- discretization error.

For each browser runtime, verify the actual Worker contract, finite outputs, CSP-compatible loading, WASM memory bounds and a representative set of physical load cases. Resource measurements must identify what is measured: browser page heap is not Worker heap, and summed process RSS can double-count shared pages. Record the runtime and browser version with every benchmark artifact.

## Sources and standards of practice

- SIMULIA, *Abaqus 2025 FD04 Verification Guide*, especially element simple-load tests, element-loading options and patch tests: https://docs.software.vt.edu/abaqusv2025/English/SIMAPDFResources/VERIFICATION.pdf
- Idaho National Laboratory, BISON, *Verification*: https://mooseframework.inl.gov/bison/assessment/verification.html
- MOOSE, *Code Verification with MOOSE*: https://mooseframework.inl.gov/getting_started/examples_and_tutorials/tutorial03_verification/presentation/index.html
- deal.II, *Step 50* residual-based cell-wise error estimation: https://www.dealii.org/9.7.0/doxygen/deal.II/step_50.html
- deal.II, *Step 6* solve-estimate-mark-refine workflow: https://www.dealii.org/9.4.1/doxygen/deal.II/step_6.html
- ANSYS Mechanical APDL, *Structural Analysis Guide*, convergence criteria for force and moment equilibrium: https://ansyshelp.ansys.com/public/Views/Secured/corp/v252/en/pdf/ANSYS_Mechanical_APDL_Structural_Analysis_Guide.pdf

## Current limitations

This protocol does not certify Civil as a general-purpose structural analysis package. Current qualified scope remains limited to the documented element families and cases. Experimental validation, broader mesh families, additional load interpolation cases, and independent benchmark comparisons remain necessary before widening scope.

## External benchmark qualification

Internal MMS and patch tests are necessary but do not replace independent benchmark cases. NAFEMS maintains standard finite-element benchmarks, and its code-verification page lists major vendors that include NAFEMS benchmarks in their quality-assurance processes. Abaqus likewise separates its implementation-focused Verification Guide from benchmark problems defined by external organizations.

### P07 Volume 1: tapered membrane sequence

The official NAFEMS *Linear Static Benchmarks, Volume 1 (P07)* catalogue lists:
- Test 1: Tapered Membrane - End Load (IC1);
- Test 2: Tapered Membrane - Inertia (IC2);
- Test 3: Tapered Membrane - Edge Shear (IC3);
- Test 4: Tapered Membrane - Gravity (IC4).

**IC1 — implemented and CI-verified.** Civil's Q4 plane-stress reproduction uses the 2x2, 4x4, 8x8 and 16x16 mesh sequence. Recovered `sigma_xx(B)` converges monotonically to the published 61.3 MPa target; the 16x16 result is 61.385576 MPa (0.1396% difference). Model definition, recovery convention, residuals and observed results are recorded in [NAFEMS P07 IC1 Q4 verification](nafems-p07-ic1-q4-verification.md).

**IC2 — implemented and its benchmark test passed in CI.** Independent verification manuals specify a uniform 9.81 m/s² acceleration in global X, density 7000 kg/m³, E=210 GPa, nu=0.3 and thickness 0.1 m, with a 0.247 MPa target for `sigma_xx` at B. The study uses sparse Cholesky through 16x16 and PCG with IC(0) for 32x32 and 64x64. The 64x64 result is 0.244781 MPa (0.898% from the published target); the benchmark test passed in run [47234340533](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/47234340533), although that overall workflow failed on a separate IC3 enhanced-formulation recovery test. Full mesh results and limitations are documented in [NAFEMS P07 IC2 Q4 verification](nafems-p07-ic2-q4-verification.md).

**IC3 — Q4 and Q8 benchmark studies implemented; point-stress reference cross-check passed.** Published verification material specifies a uniform 100 MPa vertical-Y surface shear traction on the outer edge, a fully fixed inner edge, E=210 GPa, nu=0.3 and thickness 0.1 m. The reference quantity is the magnitude of `tau_xy` at B, 26.9 MPa. Civil's model uses negative global Y traction on the right vertical edge and fully prescribes both in-plane translations on the left edge. At 64x64, standard Q4, EAS5 and Pian–Sumihara are respectively 11.38%, 4.88% and 4.95% from the target. The solver equilibrium and reduced-system residuals are small. Because the generic stress-jump recovery partitions the two same-material element contributions at B for enhanced formulations, the benchmark explicitly averages the two raw extrapolated element contributions and reports the partition count and shear spread; this benchmark-only convention is not a certified estimator. The 64x64 extension passed CI run [47297916852](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/47297916852). An independent Q8 isoparametric comparison is complete through 16x16; its 16x16 B-point shear is 26.9899 MPa (0.334% from the 26.9 MPa target), with valid Jacobians and small equilibrium residuals. The Q8 study passed CI run [47298755077](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/47298755077). This provides strong cross-formulation evidence for this benchmark, but does not establish broad solver validation. Full Q4/Q8 results and recovery conventions are in [NAFEMS P07 IC3 verification](nafems-p07-ic3-q4-verification.md). This is a 2D membrane reproduction; it does not qualify tapered-plate bending.

**IC4 — in-plane gravity on the tapered membrane; Q4 benchmark test passed.** The official P07 catalogue lists “Tapered Membrane - Gravity.” SOLIDWORKS distinguishes this from the transverse-Z tapered plate: its Study B applies 9.81 m/s² in global Y, identifies the case as a tapered cantilever, and reports `tau_xy(B)=-0.2 MPa`; Autodesk's IC4 comparison gives the same 0.2 MPa magnitude and a Q4 mesh sequence. Civil models this as a 2D plane-stress membrane with density 7000 kg/m³, global negative-Y body force, and the full left edge fixed. The 64x64 Q4 result is 0.201142 MPa (0.571% from the reference), with relative force imbalance 1.99e-13 and reduced-system residual 7.64e-11. The test passed CI run [47299406113](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/47299406113). It must not be confused with P07 IC11, the tapered plate under transverse global-Z gravity, whose target is top-surface `sigma_xx`. Full results are in [NAFEMS P07 IC4 Q4 verification](nafems-p07-ic4-q4-verification.md).


**IC5 — circular membrane outer-edge pressure; Q4 mesh study passed, geometry reconstruction provisional.** The vendor verification materials specify a quarter circular membrane, 100 MPa inward pressure on the outer arc, unloaded inner arc, thickness 1 m, E=210 GPa, nu=0.3, zero hoop displacement on the two radial edges, and `SYY(D)=1150 MPa` at D=(10,0). Civil's current reconstruction uses inner/outer radii 10/11 m; Lamé's thick-annulus solution gives 1152.381 MPa, supporting the 1150 MPa target. Q4 at 16 radial × 128 angular divisions gives 1153.892 MPa (0.338% from the published target), with force imbalance 4.03e-11 and reduced-system residual 7.52e-11. CI run [47300537998](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/47300537998) passed. The accessible source text omits the diagram's dimension callouts, so the 11 m outer radius remains a reconstruction assumption until the original figure is visually checked. Details are in [NAFEMS P07 IC5 Q4 verification](nafems-p07-ic5-q4-verification.md).


**IC6 — provisional CalculiX S4 reconstruction closed; original NAFEMS model remains unqualified.** The earlier Civil Q4/Q8 quarter-annulus reconstruction returned about -123 MPa and invalidated the previous target-agreement assertions. A separate CalculiX 2.21 S4 shell reconstruction was then run on four meshes (16×2, 32×4, 64×8, 128×16); the finest recovered nodal `SYY(D)` was -53.4215 MPa (0.416% from the vendor-reported -53.2 MPa target). The sequence is non-monotonic, with the last change 0.0061 MPa; this is mesh-stabilization evidence for the stated reconstruction, not a GCI claim. Parsed DAT integration-point/section-point stresses and force balance were retained; maximum relative force-balance error was 9.12e-6. CI run [47467886136](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/47467886136), source commit `203aa40b43a736417bc159de6c471b63f040b6b4`, artifact `15909209450`. The original P07/FEBSTA geometry and local coordinate-system interpretation remain unavailable, so this is not qualification of original IC6. The 10 MN case remains sensitivity-only. See [NAFEMS P07 IC6 source discrepancy](nafems-p07-ic6-q4-q8-discrepancy.md).

### P08 Volume 2 remains distinct

The NAFEMS *Linear Static Benchmarks, Volume 2 (P08)* catalogue separately lists a “Tapered Membrane - Edge Load” entry. It must not be conflated with P07 IC1, whose well-documented 61.3 MPa target is for the end-load test. The complete P08 test specification and reference values still need to be obtained before Civil implements that separate case.

For Civil's present 2D linear-elastic continuum scope, IC6 circular membrane point-load studies are exploratory and remain unqualified due to the documented cross-vendor discrepancy; IC7 parabolic temperature distribution remains a future case. IC5 pressure mapping currently uses chord-normal constant edge tractions that reproduce each circular segment's consistent nodal resultant; its polygonal geometry is refined independently.

References:
- NAFEMS, [Linear Static Benchmarks - Volume 1 (P07)](https://www.nafems.org/publications/browse_buy/browse_by_topic/linear/p07/).
- NAFEMS, [Linear Static Benchmarks - Volume 2 (P08)](https://www.nafems.org/publications/resource_center/p08/).
- NAFEMS, [Code Verification](https://www.nafems.org/publications/code-verification/).
- DIANA FEA, [NAFEMS Benchmarks — Tapered Membrane, IC1/IC2](https://manuals.dianafea.com/d103/Verify/Verifyse5.html).
- SOLIDWORKS, [Tapered Geometry - Gravity Loading](https://help.solidworks.com/2027/english/simtutorialonline/r_tapered_geometry_gravity.htm).
- Autodesk Robot, [Verification Manual — NAFEMS P07 IC1–IC4](https://www.scribd.com/document/649668482/RSA-Verification-NAFEMS-Enu).
- SIMULIA, [Abaqus Benchmarks Guide overview](https://docs.software.vt.edu/abaqusv2026/English/SIMACAEBMKRefMap/simabmk-c-ov.htm).
