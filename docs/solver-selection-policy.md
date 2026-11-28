# Linear solver selection policy

## Scope

This policy covers the existing 2D, small-strain, linear-elastic CST and Q4 continuum kernels only. It does not select solvers for nonlinear material/geometric analysis, contact, modal/dynamic analysis, buckling, mixed formulations or 3D elements.

## Current deterministic policy

The solver manager counts global translational degrees of freedom as twice the number of mesh nodes:

- At or below the configured threshold (default 300 DOFs), use the dense direct kernel.
- Above the threshold, use the experimental sparse iterative kernel.
- The threshold is configurable but cannot exceed the existing 300-DOF dense-kernel limit.
- Explicit dense and sparse requests are honored; the selected kernel enforces its own hard size limit.
- The Q4 sparse backend defaults to IC(0)-PCG and supports explicit Jacobi comparison. The CST sparse backend currently uses Jacobi-PCG.
- Sparse backends currently have a 10,000-DOF guard.

The manager reports the requested backend, selected backend, DOF count, threshold and reason. It does not silently retry a failed iterative solve with a different method. A failure remains visible to the caller.

## Numerical limitations

The current sparse methods are PCG variants and require a suitable symmetric positive-definite reduced stiffness system. They are not general solvers for indefinite or nonsymmetric systems. The policy is based on size, not a condition-number estimate or a proof of PCG suitability. Mesh quality, material contrast, constraints and conditioning still affect convergence.

Dense direct solving is retained as a small-model reference path, not as a claim that it is the best-performing direct method for medium or large systems. A production-scale implementation should evaluate sparse Cholesky/LDLᵀ, GMRES/MINRES and robust AMG/domain-decomposition preconditioners.

## Verification requirements

Backend selection is tested independently from numerical solving. Small Q4 and CST patch problems verify the dense path; a Q4 patch above 300 DOFs verifies automatic sparse routing, reported PCG residual, free-DOF residual and global force balance. Explicit backend requests and invalid policy values are tested. These tests establish policy behavior and selected benchmark checks, not general solver reliability or industrial equivalence.
