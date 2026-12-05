# CalculiX IC6 exploratory run

This is an independent CalculiX run of the **Autodesk Robot IC6 RTD reconstruction**. It is not claimed to be an exact reproduction of the original NAFEMS P07 disk model. The Autodesk/SOLIDWORKS shell interpretation and the distinct SOFiSTiK disk interpretation (different load/stress scale and formulation) must remain separate until the original P07 input is available.

## Model used
- 45-degree sector, radii 10, 10.5 and 11 m.
- 32 four-node elements, 51 active nodes (sparse labels, maximum 68).
- E = 210 GPa, nu = 0.3, thickness = 1 m.
- 5 MN inward radial point load at reconstructed B (node 68).
- Target D = node 1 at (10,0) m; Autodesk shell interpretation reference Syy = -53.2 MPa.
- Supports: nodes 1, 2, 36 on the 0-degree edge and 33, 34, 68 on the 45-degree edge.

The manual describes radial-edge rollers with zero hoop displacement, perpendicular directions fixed and rotations fixed. The deck implements that interpretation, but the low-level RTD support-flag semantics are not fully decoded. This is a stated modelling interpretation, not a byte-for-byte proof of every Robot flag.

## Run
Requires CalculiX ccx and Python 3:
python3 run_calculix_ic6.py

The GitHub Actions `calculix-ic6` job installs `calculix-ccx`, runs both S4 shell and CPS4 plane-stress models, and uploads the decks, solver logs, FRD/DAT/STA outputs and JSON summary as the `calculix-ic6-evidence` artifact. The existing `verify` job continues to run TypeScript validation, tests and the production build independently.

FRD nodal stresses are extrapolated/recovered values; do not silently equate them to integration-point or shell section-point stresses. A successful CalculiX run is independent comparison evidence, not by itself NAFEMS validation. Do not call this an Abaqus or ANSYS run.
