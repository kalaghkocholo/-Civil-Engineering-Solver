# Sparse direct Cholesky kernel and Q4 integration

## Implemented scope

The FEM core includes a natural-order sparse Cholesky factorization for symmetric positive-definite matrices. It accepts lower-triangular row-map storage, performs sparse Schur-complement elimination, creates fill entries, solves by forward/back substitution and reports factor nonzeros, fill-in and the true relative residual.

The Q4 sparse FEM backend exposes this solver through the explicit option `linearSolver: "sparse-direct"`. The direct solve is applied to the free-DOF stiffness matrix after prescribed-displacement elimination and hanging-node MPC reduction. The existing IC(0)-preconditioned PCG path remains the default and is not silently replaced. Solver diagnostics identify the selected method and report factor/fill counts; direct factorization reports zero iterations.

## Verification evidence

Automated tests compare sparse direct Cholesky with IC(0)-PCG on structured affine plane-stress Q4 patches at 12, 16 and 20 divisions per side. The 12-division case has 338 total model DOFs and 242 free DOFs after boundary prescriptions; the larger verification cases exercise 450 and 722 free DOFs. Tests compare every nodal displacement and reaction and check the direct residual, free-DOF equilibrium residual and global force balance.

These are deterministic regression/consistency tests on an affine patch, not independent physical validation, broad conditioning studies or performance benchmarks. No wall-clock speed claim is made. The test sizes do not establish a production-scale capacity limit.

## Engineering limitations

The implementation deliberately has no numerical pivoting, no graph reordering (AMD/ND), no out-of-core factorization and no indefinite-system support. It rejects non-positive or numerically singular pivots instead of silently adding diagonal regularization. Its default dimension guard is 2,000.

Natural ordering can generate substantial fill-in and can be inefficient for large 2D/3D meshes. A production solver should add and benchmark symmetric graph orderings such as AMD or nested dissection, memory/fill estimates, robust pivot diagnostics and independent benchmark comparisons before the method is exposed as a default FEM backend.

For a stable, restrained, linear-elastic displacement FEM model, the reduced stiffness matrix is expected to be symmetric positive definite when the constitutive law and constraints are valid. This restricted mathematical property makes sparse Cholesky a candidate for that class only. It is not suitable as-is for contact saddle-point systems, Lagrange-multiplier systems, buckling eigenproblems or other indefinite formulations. No industrial-scale performance or ANSYS/Abaqus equivalence is claimed.
