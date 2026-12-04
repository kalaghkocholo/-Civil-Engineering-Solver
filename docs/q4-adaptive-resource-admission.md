# Q4 adaptive resource admission

## Purpose

Q4 resource admission is now algorithm-aware. It evaluates a model's total and free-DOF upper bounds (counting unique prescribed node components rather than duplicate support records), element count, sparse-pattern upper bound, algorithm-specific factor allowance, and configured working-set budget **before** the numerical kernel starts assembling its global system.

This is admission control, not a promise that a browser or host machine has that amount of physical RAM free. Browser JavaScript heap use and native process RSS are not directly measurable through the current TypeScript solver interface.

## Current ceilings — unchanged

| Resource | Current policy |
|---|---:|
| TypeScript Q4 dense direct | 300 total DOFs |
| TypeScript Q4 sparse PCG | 10,000 total DOFs |
| TypeScript Q4 sparse-direct Cholesky | 2,000 free reduced DOFs |
| Rust Q4 sparse direct (LLT/LU) | 10,000 total DOFs |
| Configured Q4 working-set budget | 384 MiB |
| Rust/WASM linear-memory maximum | 512 MiB |

No DOF ceiling was increased by this change. A request may lower its own `maxMemoryBytes`; it cannot override an engine's configured ceiling upward.

## Algorithm-aware estimates

### TypeScript sparse PCG

The preflight uses an upper bound of 64 local stiffness contributions per Q4 element, capped by the square of the free-DOF upper bound. Its working-set estimate includes allowances for:

- sparse assembly and transformed/reduced matrix maps;
- PCG vectors and node/element state;
- IC(0) factor and column traversal structures;
- element recovery and result storage.

The per-contribution allowance is 320 bytes to account conservatively for simultaneous representations. Shared-node duplicates mean the upper-bound nonzero count exceeds the unique global pattern for ordinary meshes. The preflight expands hanging-node MPC master relationships iteratively (without recursion-depth dependence) and increases the transformed-stiffness contribution bound and transformation-storage allowance accordingly. Deep acyclic chains are covered by a 6,000-constraint regression test; cyclic or malformed MPC graphs are rejected before assembly. Method identifier:

`typescript-q4-sparse-pcg-conservative-pattern-upper-bound-v1`

### Rust/WASM sparse direct

The existing algorithm-aware v2 estimate is shared by the JavaScript adapter and Rust contract:
- LLT: upper-triangular factor allowance;
- LU: full-matrix factor allowance;
- both include assembly, DOF, node and element storage.

Method identifier: `conservative-q4-preflight-estimate-v2`.

This is intentionally conservative and is not faer's measured factor storage. The graph-based fill estimate remains structural diagnostic evidence. After a Rust solve, the measured WASM linear-memory high-water is also checked against the effective memory budget (the request budget, or 384 MiB by default) and against the compiled 512 MiB maximum. A Worker whose previous high-water exceeds the next request budget is recycled before reuse. These checks cover WASM linear memory, not total browser or process memory.

## Example admission results

For a regular structured mesh, before accounting for any problem-specific extra data:

| Mesh | Nodes | Elements | Total DOFs | TypeScript PCG estimate | Decision under current policy |
|---|---:|---:|---:|---:|---|
| 64×64 | 4,225 | 4,096 | 8,450 | 115,947,104 bytes (110.58 MiB) | within configured DOF and memory ceilings |
| 128×128 | 16,641 | 16,384 | 33,282 | 438,199,904 bytes (417.90 MiB) | rejected: exceeds both current 10,000-DOF and 384-MiB ceilings |

The 48×48 Rust LLT formula evaluates to 384,327,776 bytes (366.52 MiB), matching the existing benchmark's recorded v2 estimate. A 64×64 Rust LLT estimate is above the 384-MiB policy budget.

These values are preflight estimates, not measured memory consumption.

## Dispatch and diagnostics

- The TypeScript Q4 solver manager assesses the selected dense, PCG or sparse-direct algorithm before matrix assembly.
- The TypeScript adapter returns status `resource-limit` with code `q4-resource-limit` when preflight rejects the request.
- The Rust Q4 adapter performs the same algorithm-specific preflight before transferring the request to its Worker. The Rust contract repeats the preflight before assembling the native sparse system; the response is accepted only if measured WASM linear-memory high-water also stays within the effective budget.
- Accepted TypeScript results expose the estimate and method through `solverSelection.resourceBudget` and `solverDiagnostics.estimatedMemoryBytes`.
- Accepted Rust results expose the same budget summary, plus the WASM linear-memory high-water measurement after solve. This measurement is specifically WASM linear memory; it is not total browser or process memory.
- A preflight rejection does not trigger a fallback to a different formulation or a less accurate solver.

## Limits and next qualification work

The current policy intentionally keeps the 10,000 total-DOF cap. The 128×128 mesh is not admitted. Raising the cap requires additional qualification, not simply changing a constant:

1. measure peak memory for TypeScript PCG on regular and distorted meshes at increasing sizes;
2. measure actual Rust LLT/LU factor and scratch memory against preflight predictions;
3. measure runtime and convergence behaviour, not only memory;
4. validate that memory admission remains safe for material interfaces, hanging-node constraints and high-fill topologies;
5. only then consider a new engine-specific DOF ceiling.

Until those measurements exist, the preflight is a conservative guardrail and the current limits remain in force.
