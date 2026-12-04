# NAFEMS P07 IC5 — Q4 circular membrane edge-pressure verification

## Reference case

P07 IC5 is the circular membrane under uniform inward pressure on the outer arc. The inner arc is unloaded. SOLIDWORKS reports E=210 GPa, nu=0.3, thickness 1 m, outer-edge pressure 100 MPa and reference `SYY(D)=1150 MPa`; Autodesk Robot reports the same 1150 MPa target and a 16x2 Q4 result of 1197.19 MPa (4.10% error).

Sources:
- [NAFEMS P07 Volume 1 catalogue](https://www.nafems.org/publications/browse_buy/browse_by_topic/linear/p07/)
- [SOLIDWORKS 2027 — Radial Loading of Circular Membrane](https://help.solidworks.com/2027/english/simtutorialonline/r_radial_loaading_circular_membrane.htm)
- [Autodesk Robot NAFEMS verification manual (IC5 extract)](https://www.scribd.com/document/859577957/RSA-Verification-Manual-NAFEMS-enu)

## Geometry reconstruction caveat

The accessible text extracts identify point D=(10,0) m, the quarter-annulus boundary conditions and the 1150 MPa target, but omit the dimension callouts in the original diagram. Civil's current reconstruction uses a quarter annulus with inner radius a=10 m and outer radius b=11 m. This is not being presented as a directly transcribed dimension from the text extract.

The reconstruction has an independent mechanics check. For a thick annulus under external pressure p_o and zero internal pressure, Lamé's plane-stress solution gives the inner-edge hoop stress magnitude:

`2 p_o b² / (b²-a²) = 2(100 MPa)(11²)/(11²-10²) = 1152.381 MPa`.

This is within 0.21% of the published 1150 MPa target. The original benchmark drawing should still be visually checked before treating the reconstructed radii as fully source-confirmed.

## Civil model and load mapping

- Quarter annulus: inner radius 10 m, outer radius 11 m, angle 0 to 90 degrees.
- Plane stress; E=210 GPa, nu=0.3, thickness 1 m.
- Inner curved edge unloaded.
- Outer arc inward pressure 100 MPa.
- Radial straight edges use symmetry conditions: zero hoop displacement (uy=0 at theta=0; ux=0 at theta=90 degrees).
- Target point D=(10,0) m; global SYY is the hoop stress there.
- Q4 straight-sided geometry is refined in both radial and angular directions.

Because the Q4 model supports constant edge tractions rather than curved-edge pressure directly, each outer circular segment is assigned a constant inward traction normal to its chord at the segment mid-angle. For a circular segment this reproduces the exact consistent nodal resultant for uniform pressure; the polygonal boundary itself converges under angular refinement.

Implementation: `src/fem/benchmarks/q4-nafems-p07-ic5.ts`.

## CI mesh study

Run [47300537998](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/47300537998) passed TypeScript validation, all unit/integration tests and production bundling (693 passed, 7 skipped).

| Radial × angular | Nodes | Elements | Free DOFs | Recovered \|SYY\| at D (MPa) | Error vs 1150 MPa | Error vs Lamé (1152.381 MPa) |
|---:|---:|---:|---:|---:|---:|---:|
| 2 × 16 | 51 | 32 | 96 | 1162.716 | 1.106% | 0.897% |
| 4 × 32 | 165 | 128 | 320 | 1158.044 | 0.700% | 0.491% |
| 8 × 64 | 585 | 512 | 1152 | 1155.339 | 0.464% | 0.257% |
| 16 × 128 | 2193 | 2048 | 4352 | 1153.892 | 0.338% | 0.131% |

At 16×128:
- relative force imbalance: 4.03e-11;
- moment residual: -1.92e-3 N·m;
- reduced-system relative residual: 7.52e-11;
- PCG with IC(0): 211 iterations.

The 16×128 result is 0.338% from the published target and approximately 0.131% from the reconstructed Lamé solution. The study is strong numerical evidence for the reconstructed quarter-annulus problem, but source confirmation of the outer radius remains open.

## Limitations

- This is a 2D plane-stress membrane model; no shell bending degrees of freedom are included.
- The inner/outer radii are a reconstruction pending direct confirmation from the original benchmark diagram.
- The edge-pressure mapping is exactly resultant-equivalent per circular segment, but the Q4 boundary geometry is polygonal.
- Passing this test does not qualify P07 IC6 point load or other circular/elliptic membrane cases.
