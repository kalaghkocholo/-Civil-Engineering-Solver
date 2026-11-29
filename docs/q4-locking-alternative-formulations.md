# Q4 locking alternatives: formulation qualification

**Status:** research and implementation design; no alternative formulation is implemented yet.  
**Scope:** small-strain, isotropic 2D linear elasticity; four-node quadrilateral geometry.

## 1. Baseline evidence

The standard fully integrated displacement Q4 now has:
- Cook membrane midpoint convergence from 2×2 to 30×30;
- cantilever slenderness ratios \(L/H=4,10,20,40\), three mesh levels each;
- force/moment equilibrium, solver residual and mesh-quality diagnostics.

The finest \(L/H=40\) cantilever remains about 2.56% away from the 1D Timoshenko reference. This is a useful baseline but does not identify a corrected formulation.

## 2. Candidate A — Pian–Sumihara assumed-stress Q1/PS

For a linear-elastic Q4, use the standard compatible displacement interpolation and a five-parameter assumed stress field. The local stress parameters are eliminated at element level, leaving an 8×8 nodal stiffness matrix.

A commonly used stress interpolation is:

\[
N_\sigma^*(\xi,\eta)=
\begin{bmatrix}
1&0&0&a_1^2\eta&a_3^2\xi\\
0&1&0&b_1^2\eta&b_3^2\xi\\
0&0&1&a_1b_1\eta&a_3b_3\xi
\end{bmatrix}
\]

with geometry coefficients:

\[
a_1=\frac14\sum_i x_i\xi_i,\quad
a_3=\frac14\sum_i x_i\eta_i,\quad
b_1=\frac14\sum_i y_i\xi_i,\quad
b_3=\frac14\sum_i y_i\eta_i.
\]

**Source caution:** one digitized thesis copy duplicates the expression for \(b_1\) when printing \(b_3\); do not copy that apparent typo. Derive and independently verify the coefficient definitions against Pian–Sumihara's original formulation before coding.

Define:

\[
H_\sigma=\int_{\Omega_e}(N_\sigma^*)^T D^{-1}N_\sigma^*\,d\Omega,
\qquad
G=\int_{\Omega_e}(N_\sigma^*)^T B\,d\Omega.
\]

The condensed displacement stiffness is:

\[
K_e^{PS}=G^T H_\sigma^{-1}G.
\]

Use pivoted small-matrix factorization for the 5×5 local matrix; do not form an explicit inverse in production. Reject singular/ill-conditioned local stress systems with element ID and diagnostic. The local condensation must preserve symmetry and return an 8×8 matrix compatible with the existing global assembler.

**Why this is the first linear prototype candidate:** it has an explicit small local condensation, retains the same global displacement DOFs, and is a well-established hybrid-stress alternative. It is a separate formulation, not a patch to the standard Q4 B-matrix.

## 3. Candidate B — Enhanced Assumed Strain Q1/E4 and Q1/E4T

EAS decomposes the strain into compatible and element-local enhanced parts:

\[
\varepsilon = B u + \widetilde{\varepsilon}.
\]

The four-mode Q1/E4 reference enhancement is commonly expressed in parent coordinates as:

\[
\widetilde E^{ref}=
\begin{bmatrix}
\xi\alpha_1 & \xi\alpha_3+\eta\alpha_4\\
\xi\alpha_3+\eta\alpha_4 & \eta\alpha_2
\end{bmatrix}.
\]

The element-local enhanced parameters are condensed. The physical-space transformation, orthogonality to constant stress, and distortion treatment must be implemented exactly as specified by the selected reference; simply adding the parent-coordinate matrix to the Cartesian engineering strain vector is not acceptable.

Literature reports that Q1/E4 can remove shear and volumetric locking for undistorted elements, but also documents instability of Q1/E4 under compression in nonlinear settings. Q1/E4T uses transposed Wilson modes to address that instability. Therefore, if EAS is implemented, qualify E4T alongside E4 rather than promoting E4 alone.

## 4. Recommended implementation order

1. Implement Q1/PS as a separate q4-assumed-stress element formulation, leaving the existing Q4 untouched.
2. Validate local \(H_\sigma\) symmetry, positive definiteness/conditioning, rank and static-condensation equivalence.
3. Pass constant-stress patch, rigid-body, affine displacement patch and distorted two-element tests.
4. Compare Q1/PS and standard Q4 on the same Cook and slender-cantilever matrices; include near-incompressible plane-strain cases separately.
5. Prototype Q1/E4T only after the Q1/PS path provides a stable independent comparison.
6. Keep the formulation selector explicit. Do not auto-select Q1/PS/EAS until benchmark coverage and failure diagnostics are sufficient.

## 5. Acceptance gates

- Local condensed stiffness is symmetric within scaled tolerance and positive semidefinite with exactly the expected rigid-body modes before assembly.
- Constant-stress and affine patch tests pass on regular and distorted quadrilaterals.
- No spurious zero-energy/hourglass modes.
- Cook midpoint and cantilever QoI improve or converge robustly relative to the standard Q4 baseline.
- Near-incompressible plane-strain tests retain the expected response without loss of rank.
- Equilibrium and solver residual criteria remain unchanged.
- Results are compared at identical geometry, material, mesh, boundary conditions and loading; no cross-model comparison is accepted.

## Sources

- Sineri, *Finite Element Formulations for Isotropic and Anisotropic Materials* (2015), Q1/PS and Q1-E4 derivation and numerical tests: https://compmech.unipv.it/wp-content/uploads/2020/10/sineri-lm.pdf
- Simo & Rifai, enhanced assumed strain formulation (Hu–Washizu basis), cited in the thesis and subsequent EAS literature.
- *Artificial instabilities of finite elements for nonlinear elasticity: Analysis and remedies* (2023), Q1/E4, Q1/E4T and locking/hourglass discussion: https://doi.org/10.1002/nme.7224
- *Extension of the enhanced assumed strain method based on the structure of polyconvex strain-energy functions* (2019), Q1/E4T and alternative EAS formulations: https://doi.org/10.1002/nme.6284
