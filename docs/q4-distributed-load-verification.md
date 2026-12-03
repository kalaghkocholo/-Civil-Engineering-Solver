# Q4 distributed-load verification

## Purpose

This is a focused code-verification test for the conversion of uniform Q4 body forces and edge tractions into equivalent nodal loads, and for the resulting global force and moment diagnostics. It follows the load-verification pattern described in the Abaqus Verification Guide: apply a distributed load, then compare the reactions with the exact result implied by the element interpolation. It is not experimental validation.

## Model

- One unit-square Q4 element with nodes ordered counter-clockwise.
- Thickness: 0.01 m.
- Material: the single-element fixture material (linear elastic).
- Uniform traction on the top edge (edge 2): `tx = 100 Pa`, `ty = 0 Pa`.
- Uniform body-force density: `bx = 2 N/m^3`, `by = 0 N/m^3`.
- All displacement components are prescribed to zero except the y displacement at the lower-left node. That remaining DOF has zero applied y load, keeping the reduced system non-empty while the x-load resultants are carried by the supports.

The test runs for both plane-stress and plane-strain B-bar formulations.

## Exact load resultants

For the edge traction:

`F_edge = traction × edge_length × thickness = 100 × 1 × 0.01 = 1.00 N`

It acts at the top-edge midpoint `(0.5, 1.0)`, so its moment about the origin is:

`M_edge = x Fy - y Fx = -1.00 N·m`

For the body force:

`F_body = body_force_density × area × thickness = 2 × 1 × 0.01 = 0.02 N`

It acts at the element centroid `(0.5, 0.5)`, so:

`M_body = -0.01 N·m`

Therefore the exact combined resultants are:

- Applied force: `(1.02, 0.00) N`
- Applied moment about the origin: `-1.01 N·m`
- Sum of support reactions: `(-1.02, 0.00) N`
- Sum of reaction moments: `+1.01 N·m`
- Independent-load force reference: `1.02 N`

## Equivalent nodal reactions

The consistent Q4 edge interpolation distributes the 1.00 N top-edge traction equally to its two end nodes. The constant body force distributes 0.02 N equally to the four element nodes. Thus the expected x reactions are:

| Node | Expected reaction |
|---|---:|
| Lower-left | -0.005 N |
| Lower-right | -0.005 N |
| Upper-right | -0.505 N |
| Upper-left | -0.505 N |

The y reactions are zero. The test checks individual nodal reactions, total force, applied and reaction moments, force-reference magnitude, and the solver's convergence flag.

## Acceptance checks

The test requires:
- force reference within `1e-12 N` of 1.02 N;
- applied moment within `1e-12 N·m` of -1.01 N·m;
- total force residual below `1e-10 N`;
- total moment residual below `1e-10 N·m`;
- each listed nodal reaction within `1e-10 N`;
- a converged solve for both supported formulations.

These are deterministic fixture tolerances, not universal engineering acceptance criteria.

## Limitations

- This test uses one regular element and uniform horizontal actions. It does not establish correctness for arbitrary distorted meshes, variable traction fields, pressure-normal loads, multiple adjacent materials, or every edge orientation.
- One zero-loaded free DOF is retained because the current global solver rejects a model with no free DOFs. The test therefore checks the constrained reactions in a nearly fully prescribed patch, rather than a literally zero-DOF solve.
- Passing this test verifies this particular load-integration path; it does not certify the Q4 formulation or the full Civil application.

## Reference methodology

- SIMULIA, *Abaqus 2025 FD04 Verification Guide*, “Element loading options” and “Patch tests”: https://docs.software.vt.edu/abaqusv2025/English/SIMAPDFResources/VERIFICATION.pdf
- Idaho National Laboratory, BISON, *Verification*: https://mooseframework.inl.gov/bison/assessment/verification.html
