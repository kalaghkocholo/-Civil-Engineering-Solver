# Q4 Rust/WASM and TypeScript browser benchmark evidence

## Qualification status

The matched sparse-direct comparison and production-preview Worker smoke completed successfully on 2026-12-04 for commit `195326387dff5324bb45d3ef689dfa4d036822c6` on `main`.

- CI: [run 47349955260](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/47349955260) — success.
- Rust/WASM verification and browser Worker workflow: [run 47349955219](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/47349955219) — success. Native Rust/WASM verification and production-preview browser Worker jobs both passed.
- Browser UI end-to-end: [run 47349955229](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/47349955229) — success. This is a separate UI test, not the matched resource benchmark.

The browser Worker workflow executed the Rust Q4 Worker contract and cross-engine differential cases in Chromium, Firefox and WebKit. It used a production build served under a non-root base path and the configured Vercel-style Content Security Policy. The seven-sample resource benchmark ran in Chromium only; Firefox and WebKit ran the contract/differential smoke with the resource benchmark explicitly skipped.

## Matched sparse-direct benchmark

The comparison uses the same standard Q4 plane-stress model, mesh, material, supports and loads in both engines:

- Rust backend: faer sparse LLT in the browser Worker.
- TypeScript backend: sparse Cholesky with reverse Cuthill–McKee ordering.
- One warm-up followed by seven timed samples per mesh.
- Numerical comparison covers nodal displacements, support reactions, element geometry/Jacobians, all four Gauss-point stress and strain states, von Mises stress, strain energy, force balance and moment balance.
- The TypeScript residual and all parity checks passed.

| Mesh | Total DOFs | Rust solve median | Rust solve P95* | Rust Worker round-trip median | Rust round-trip P95* | TypeScript solve median | TypeScript solve P95* | Compared quantities | Maximum normalized parity difference |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 8×8 | 162 | 5 ms | 15 ms | 25.8 ms | 37.7 ms | 27.8 ms | 37.6 ms | 2,553 | 0.00273 |
| 16×16 | 578 | 27 ms | 34 ms | 70.5 ms | 91.7 ms | 65.3 ms | 111 ms | 10,089 | 0.00398 |
| 24×24 | 1,250 | 99 ms | 116 ms | 191.8 ms | 216.3 ms | 314.3 ms | 354.9 ms | 22,617 | 0.01108 |

* P95 is the nearest-rank statistic from only seven samples; with this sample count it is the maximum observed sample, not a robust tail-latency estimate.

The Rust solve-runtime measurement excludes Worker messaging/round-trip overhead. TypeScript timing includes synchronous assembly, factorization, solve and result recovery. The Rust Worker round-trip is reported separately. These scopes are not identical, so this study does not claim a single end-to-end speedup ratio.

The maximum normalized parity difference is the observed absolute difference divided by the applicable mixed absolute/relative tolerance. Values below 1 passed the stated tolerance; they are not percentages of engineering error.

## Additional Rust-only resource point

A 48×48 Q4 mesh was solved in Rust only because the matched TypeScript sparse-direct path is limited to 2,000 free reduced DOFs. The Rust case completed with:

| Metric | Observed |
|---|---:|
| Nodes | 2,401 |
| Elements | 2,304 |
| Total DOFs | 4,802 |
| Rust solve median | 1,782 ms |
| Rust solve P95* | 2,346 ms |
| Worker round-trip median | 2,301.1 ms |
| Worker round-trip P95* | 3,102 ms |
| Preflight working-set estimate | 384,327,776 bytes (366.52 MiB) |
| Measured WASM linear-memory high-water | 74,448,896 bytes (71 MiB) |
| Configured working-set budget | 384 MiB |
| Compiled WASM linear-memory ceiling | 512 MiB |
| Maximum relative residual | 1.21e-13 |
| Maximum relative force imbalance | 6.60e-14 |

The estimate and WASM high-water are different measurements with different scopes. This single observation is not sufficient to recalibrate the preflight estimator. The estimate remained within the configured budget, and the measured WASM high-water remained below both the effective 384 MiB budget and the compiled 512 MiB ceiling.

## Browser memory observations

For Chromium, the benchmark sampled the process-tree RSS and PSS every 25 ms during each mesh solve. The largest observed process-tree sums were:

| Mesh | Chromium process-tree RSS sum peak | Chromium process-tree PSS sum peak |
|---|---:|---:|
| 8×8 | 559.1 MB | 244.3 MB |
| 16×16 | 638.9 MB | 325.8 MB |
| 24×24 | 708.7 MB | 395.7 MB |
| 48×48 | 793.5 MB | 477.2 MB |

RSS sums may double-count shared pages. These are whole Chromium process-tree measurements, not isolated solver memory. The reported `performance.memory` values describe the main-page isolate when exposed and do not measure the Worker heap. They must not be used as per-solver memory claims.

## Cross-browser differential cases

The Rust Worker contract and TypeScript differential suite passed in all three browser engines. The six cases were: single-element nodal-load baseline, edge traction, body force, combined edge traction and body force, regular 2×2 mesh, and distorted 2×2 mesh.

The largest normalized difference in the single-element cases was 0.01455; the regular and distorted 2×2 mesh cases were 0.00005684 and 0.00011369 respectively. All remained below 1.0, the test's normalized tolerance limit. The benchmark's 8×8–24×24 matched sparse-direct comparisons were performed in Chromium only.

## Interpretation and limitations

1. This is an initial controlled browser benchmark for standard Q4 plane stress, not a broad qualification across all formulations, mesh topologies, materials, constraints or loading types.
2. Seven samples are enough for a repeatable smoke gate, not a robust statistical characterization of P95 or platform variability.
3. Results are specific to the GitHub-hosted CI browser/runtime environment and should not be presented as universal desktop or production-user performance.
4. The comparison does not qualify Q4 B-bar, EAS5, Pian–Sumihara, Q8, nonlinear analysis, or any currently unsupported analysis scope.
5. The 48×48 Rust-only result does not establish a TypeScript-vs-Rust performance comparison at that size.
6. No DOF, memory, or runtime admission ceiling was increased by this study. Existing preflight and WASM memory limits remain unchanged.
7. These tests run a local production preview in CI. They do not prove that the deployed public website is currently serving the Rust/WASM engine or that a user-facing production session selected it.

## Next qualification work

- Repeat the matched study across independent CI runs and, later, representative user hardware before making performance claims.
- Add matched sparse-direct cases with more varied boundary conditions, distorted meshes, material contrasts and load combinations while retaining identical model data across engines.
- Expand comparisons only where both solvers support the same mathematical formulation and resource envelope.
- Calibrate memory estimates only from measurements that isolate the relevant solver/Worker allocations; do not infer solver memory from whole-browser RSS.
- Keep Rust/WASM opt-in until production deployment and real user-facing engine selection are independently verified.
