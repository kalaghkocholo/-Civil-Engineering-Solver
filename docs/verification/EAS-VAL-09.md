# EAS-VAL-09 — Cancellation-Aware Re-analysis of EAS5 Field Evidence

**Status:** CLOSED — artifact-first numerical re-analysis and independent internal output consistency check completed. EAS-VAL-07 remains CLOSED — NOT PASSED.  
**Scope:** EAS5 numerical evidence only; verification and reporting, not Production changes  
**Branch:** `main` only  
**Inputs:** immutable EAS-VAL-07 artifact `16394286489` and EAS-VAL-08 audit  
**Historical decision:** EAS-VAL-07 remains `CLOSED — NOT PASSED`.

## 1. Decision and purpose

The best next step is **not** to rerun the EAS5 solver, alter its arithmetic, or replace the historical pointwise gate. First perform a reproducible, cancellation-aware post-processing of the already-preserved EAS-VAL-07 raw data.

The observed failure is a strict pointwise normalized stress discrepancy at a component whose physical value is nearly zero. At Q498, \\(\\sigma_{yy}\\) is approximately 0.8575 Pa, formed by cancellation of constitutive contributions of approximately +3.28484284 MPa and -3.28484198 MPa. The TypeScript–NumPy absolute difference is approximately \\(4.99865\\times10^{-8}\\) Pa. The 80-digit spot reference gives 0.857485691476494 Pa; TypeScript is 0.857485669199377 Pa and NumPy is 0.857485619212866 Pa. The two double-precision paths fall on different sides of the high-precision value.

This is consistent with cancellation and operation-order roundoff at the inspected points. It is not proof that every discrepant point has the same cause, and it does not convert the historical gate failure into a pass.

## 2. Frozen historical evidence

Do not change, replace, or relabel:

- EAS-VAL-07 status: `CLOSED — NOT PASSED`;
- the original pointwise criterion `1e-9`;
- stress floor `1 Pa` and strain floor `1e-12`;
- original input, JSON/CSV values, signed differences, workflow and artifact;
- EAS-VAL-08 audit conclusions and scope.

EAS-VAL-07 covered eight Plane Stress models, 1,360 elements, 12,240 actual 3×3 stiffness points, 5,440 recovered 2×2 points and 5,440 direct 2×2 evaluations. The maximum historical normalized error was `4.998651170762258e-8`, at `distorted-32x16 / Q498 / (0,0) / sigma_yy`. Aggregate relative-L2 field differences were approximately 1e-13. The strain pointwise comparison passed; its maximum normalized error was reported as approximately `6.96e-10`.

## 3. Recommended diagnostic report — keep all views side by side

For every existing comparison point and every component, emit the following values together. No single metric is allowed to hide or overwrite another.

### 3.1 Absolute error

- Strain: \\( |\\Delta\\varepsilon_i| \\)
- Stress: \\( |\\Delta\\sigma_i| \\), in Pa
- Preserve the signed difference as well as the absolute difference.

This is the physically interpretable magnitude of the discrepancy.

### 3.2 Historical pointwise normalized error

Recompute the original metric exactly as registered:

\\[
e_{legacy,i}=\\frac{|\\Delta q_i|}{\\max(|q_{ref,i}|,f_i)}
\\]

with the original stress floor 1 Pa and strain floor 1e-12. This column is diagnostic reproduction only; it must produce the same historical pass/fail outcome. Do not tune the floor.

### 3.3 Cancellation-aware stress scale

For each stress component (i), compute the scale of the constitutive contributions:

\\[
S_i=\\sum_j |D_{ij}\\,\\varepsilon_{ref,j}|,
\\qquad
e^*_{\\sigma_i}=\\frac{|\\Delta\\sigma_i|}{S_i}.
\\]

Use the same plane-stress constitutive matrix (D), component ordering and engineering-shear convention as the validated EAS5 reference. Use the reference strain at the same physical point. If (S_i=0), mark the metric undefined; do not silently substitute zero.

The candidate diagnostic threshold from the original investigation is `e* <= 1e-9`. Treat it as a **proposed separate diagnostic gate**, not as a replacement for the historical gate. Before using it for a pass/fail decision, verify the calculation on the raw artifact and document the maximum by component and point. If the denominator, component convention or reference strain cannot be independently confirmed, report the metric without assigning a pass.

### 3.4 Cancellation severity

Report the cancellation factor:

\\[
\\kappa_i=\\frac{S_i}{|\\sigma_{ref,i}|}.
\\]

Large \\(\\kappa_i\\) identifies a small resultant formed from much larger opposing contributions. If the reference component is exactly zero, report \\(\\kappa_i=\\infty\\) (or a clearly labelled unbounded value), not a fabricated finite number.

Rank points by \\(\\kappa_i\\), and retain all historical gate failures plus the most cancellation-sensitive points in a dedicated diagnostic table.

### 3.5 Aggregate per-component error

Report both absolute and relative (L_2) error for each of the six strain/stress components, with the exact aggregation domain and denominator stated. Keep 3×3 stiffness points, 2×2 recovered points and 2×2 direct points as separate populations. Do not pool unlike point sets.

### 3.6 Constitutive consistency

Independently calculate:

\\[
r_{mat}=\\Delta\\sigma-D\\,\\Delta\\varepsilon.
\\]

Report signed and absolute components, maximum norm and units/scaling. The previously observed residuals were at approximately machine precision (component maxima around `2.1e-16` to `2.7e-16` in the reported normalized calculation). Recompute from the raw values rather than copying these historical summary numbers. This check tests whether the stress difference is consistent with the strain difference under the same linear material law; it is not a substitute for the field-error metrics.

## 4. High-precision spot checks

Retain the existing 80-decimal checks at Q498 and Q277. They must be linked to the exact input, point coordinates, material matrix and precision settings.

For any additional spot checks, select points by a rule fixed before inspecting their high-precision answers:
1. every point that failed the historical pointwise gate;
2. the highest cancellation-factor points from the complete raw dataset;
3. any point where the cancellation-aware metric and legacy metric give materially different interpretations.

Use at least 80 decimal digits and verify reference stability by repeating at higher precision (for example 100 digits) for selected points. These are diagnostic spot checks, not a new all-point high-precision solver.

## 5. Interpretation and decision rules

The final report must distinguish three questions:

1. **Did the original EAS-VAL-07 gate pass?** No. It remains `CLOSED — NOT PASSED`.
2. **How large is the discrepancy in physical units and across the full field?** Answer with absolute errors and per-component (L_2) metrics.
3. **Is the pointwise discrepancy consistent with cancellation/roundoff?** Answer using (S_i), (e^*_{\\sigma_i}), \\(\\kappa_i\\), constitutive residuals and high-precision spot checks. State the scope of the evidence and any unexplained exceptions.

A cancellation-aware diagnostic pass does not erase the legacy failure and does not qualify EAS5 generally. If a point remains unexplained, retain it as an open discrepancy; do not average it away.

## 6. Execution sequence

1. **COMPLETE:** fetched and hash-verified the immutable EAS-VAL-07 artifact and confirmed its run provenance.
2. **COMPLETE:** confirmed raw schemas, units, point coordinates, component ordering, engineering-shear convention and Plane Stress D matrix.
3. **COMPLETE:** ran standalone post-processing only; no solver, formulation, quadrature, tolerance, selection or Production code was changed.
4. **COMPLETE:** generated the all-point CSV and JSON summary for all 23,120 point records, keeping the three point populations separate.
5. **COMPLETE:** reproduced the historical gate; recomputed the constitutive residual; ran 80-digit checks for all historical gate failures and selected cancellation-sensitive points; repeated nine selected points at 100 digits.
6. **COMPLETE — independent internal review:** a second calculation path re-read the final CSV and reproduced the population counts, historical maximum, L2 errors, cancellation-aware maxima and constitutive residual. All checks matched the JSON summary; 80/100-digit selected outputs also matched at stored precision.

No broad scale sweep, new solver run, or production numerical change was performed or is authorized by this protocol.

## 7. Required deliverables

- immutable input/artifact hashes and provenance;
- all-point CSV containing raw values, signed/absolute errors, legacy metric, (S_i), (e^*_{\\sigma_i}), \\(\\kappa_i\\), and point-set identity;
- JSON summary with per-component max/absolute/L2 metrics and gate outcomes;
- separate list of historical failures and severe-cancellation points;
- 80/100-digit spot-check records;
- a Persian report explaining the three questions in Section 5;
- explicit statement that EAS-VAL-07 remains NOT PASSED.

## 8. Project boundaries

- EAS5 remains experimental / opt-in.
- Standard Q4 remains the Production baseline.
- No production formula, quadrature, solver, tolerance, default or automatic selection changes.
- No new branch; use `main` only.
- The unrelated paused Sketch CI failure remains separate and must not be mixed with EAS5 numerical evidence.

**Best recommendation:** the narrow artifact-first cancellation-aware re-analysis is complete. Independently review its report and reproducibility first; then proceed to the mathematical EAS5 audit. The original EAS-VAL-07 gate remains NOT PASSED and no Production change is authorized.


## 9. Execution record — 2026-12-10

The artifact-first numerical re-analysis has been executed. The independent review required before closing EAS-VAL-09 remains pending.

- Source run: [48524239164](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/48524239164)
- Artifact ID: \`16394286489\`; ZIP SHA-256: \`6a0de5e8b1c5ebf26714f7ea7ff51e2cb9ba01aa093487870ba0ae1174672c00\`.
- Source commit: \`0eedb91b728f23e0992895af8e70b656391db6b9\`.
- Input populations: 12,240 3x3 stiffness points; 5,440 recovered/reporting 2x2 points; 5,440 direct 2x2 points; 23,120 total.
- Reproduced historical maximum: \`4.998651170762258e-8\`; historical gate remains FAIL. There are 26 failed 3x3 sigma_yy records, one recovered 2x2 sigma_yy record and one direct 2x2 sigma_yy record. No other component failed.
- Maximum cancellation-aware discrepancy over all in-plane stress components and all point populations: \`2.1908011320996213e-11\`; zero records exceed the proposed diagnostic threshold \`1e-9\`. This remains diagnostic only.
- Q498: \`S_y ≈ 6.5696848226 MPa\`, \`kappa_y ≈ 7.661568e6\`, \`e*_y ≈ 7.608662e-15\`.
- Maximum scaled constitutive residual \`Delta sigma - D Delta epsilon\`: \`3.063551892581798e-16\`; maximum absolute infinity residual \`4.824881500207725e-9 Pa\`.
- High precision: 80 digits for 43 selected points, including all 28 historical gate failures; 100-digit repeats for nine selected points, stable to the stored output precision.
- Full Persian results: \`docs/verification/EAS-VAL-09-results-fa.md\`.
- Generated deliverables and hashes are listed in that report. The all-point CSV and JSON outputs are also attached to the execution conversation.

### Updated execution decision

- Step 1 numerical post-processing: **COMPLETE**.
- Step 2 independent review of method, raw-output reproducibility and interpretation: **PENDING**.
- EAS-VAL-09 remains **ACTIVE** until that review is recorded.
- EAS-VAL-07 remains **CLOSED — NOT PASSED**.
- No solver rerun or Production numerical/code change occurred.


## 10. Independent output consistency check

A second calculation path re-read the final all-point CSV and independently recomputed population counts, historical maximum, absolute errors, relative L2 errors, maximum cancellation-aware errors and the scaled constitutive residual. It matched the JSON summary exactly:

- Population counts: 12,240 / 5,440 / 5,440.
- Historical maximum: 4.998651170762258e-8.
- Maximum e*: 2.1908011320996213e-11; zero values exceed the proposed diagnostic 1e-9.
- Maximum scaled constitutive residual: 3.063551892581798e-16.
- High-precision file: 43 selected points including all 28 historical failures; nine 100-digit repeats match the 80-digit results at stored output precision.

**Internal reproducibility cross-check: PASS.** The independent CSV recomputation and precision-repeat checks satisfy the review and reproducibility conditions of this internal protocol. EAS-VAL-09 is therefore CLOSED — ANALYSIS COMPLETE. This does not change the historical EAS-VAL-07 NOT PASSED result.


## 11. Closure record

EAS-VAL-09 is closed after:
- source artifact provenance and hashes were verified;
- all 23,120 point records were re-analysed;
- the historical gate was reproduced without changing its threshold or floors;
- cancellation-aware, L2 and constitutive-residual metrics were generated;
- 80-digit checks covered every historical gate failure and the predeclared cancellation-sensitive selection;
- nine selected points were repeated at 100 digits;
- a second calculation path independently reproduced the final CSV summary.

**Closure scope:** this closes the EAS-VAL-09 analysis protocol only. EAS-VAL-07 remains CLOSED — NOT PASSED; EAS5 remains experimental/opt-in; Q4 remains the Production baseline. The next workstream is the independent mathematical EAS5 audit.
