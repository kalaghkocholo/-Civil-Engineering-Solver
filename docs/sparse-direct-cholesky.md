# Sparse direct Cholesky kernel (prototype)

## Implemented scope

The FEM core now includes a natural-order sparse Cholesky factorization for symmetric positive-definite matrices. It accepts lower-triangular row-map storage, performs a sparse Schur-complement elimination, creates fill entries when required, solves by forward/back substitution and reports factor nonzeros, fill-in and the true relative residual.

The implementation deliberately has no numerical pivoting, no graph reordering (AMD/ND), no out-of-core factorization and no indefinite-system support. It rejects non-positive or numerically singular pivots instead of silently adding diagonal regularization. Its default dimension guard is 2,000.

## Engineering interpretation

For a stable, restrained, linear-elastic displacement FEM model, the reduced stiffness matrix is expected to be symmetric positive definite when the constitutive law and constraints are valid. Sparse Cholesky is therefore an appropriate direct-method candidate for that restricted class. This does not make it suitable for contact saddle-point systems, Lagrange-multiplier systems, buckling eigenproblems or other indefinite formulations.

Natural ordering can generate substantial fill-in. A production solver should add and benchmark symmetric graph orderings such as AMD or nested dissection, memory/fill estimates, robust pivot diagnostics and independent benchmark comparisons before the method is exposed as a default FEM backend.

## Verification

Unit tests cover a tridiagonal SPD solve, fill creation, residual calculation, invalid storage, non-finite coefficients and rejection of indefinite/near-singular pivots. At this stage this is a reusable matrix kernel; it is not yet wired into the CST/Q4 assembly or the automatic solver manager. No industrial-scale performance or ANSYS/Abaqus equivalence is claimed.
