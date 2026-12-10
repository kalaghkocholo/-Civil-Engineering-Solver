# EAS-VAL-09 — Cancellation-Aware Numerical Verification Protocol

**Status:** PROPOSED — NOT RUN  
**Scope:** EAS5 numerical evaluation only  
**Repository target:** `main`  
**Decision record:** Preserve EAS-VAL-07 as `CLOSED — NOT PASSED`; retain EAS-VAL-08 as the completed numerical-accuracy audit.

## 1. Purpose

EAS-VAL-09 is a new, independently specified verification exercise. It investigates whether the very small strain differences and resulting stress discrepancy observed in the historical EAS5 comparison are explained by floating-point cancellation and operation-order sensitivity, rather than by an incorrect EAS5 formulation or an ill-conditioned solve.

This protocol does not retroactively change the result of EAS-VAL-07. It does not presume that cancellation is the proven cause; it defines measurements that can support or reject that explanation.

## 2. Frozen decisions and exclusions

The following are out of scope for this validation task and must not be changed as part of it:

- EAS5 formulation or production implementation;
- quadrature/integration scheme;
- production solver or solver selection;
- production tolerances or default settings;
- the historical EAS-VAL-07 pass/fail record or its original raw artifacts;
- the current production default, which remains Q4.

EAS5 remains experimental and opt-in. No production promotion follows automatically from a passing EAS-VAL-09 result.

## 3. Pre-registration rule

Before running EAS-VAL-09, commit this protocol and the complete numerical acceptance rules, including all numerical thresholds, to the project record. Thresholds must not be tuned after inspecting EAS-VAL-09 outputs.

The thresholds are intentionally not assigned arbitrary constants in this proposal. They must be derived and justified from:
1. the precision and convergence of the independent high-precision reference;
2. the characteristic strain and stress scales of the test case;
3. the expected rounding-error envelope for the arithmetic path;
4. the required engineering accuracy for this verification case.

If the team cannot justify a threshold before execution, the test is not ready to run.

## 4. Required independent reference

Create an independent high-precision reference calculation using at least 80 decimal digits. The reference must not simply call the production EAS5 stress-recovery path with a different output format.

The reference record must identify:
- exact input model and input-data hash;
- EAS5 formulation assumptions and material matrix (D);
- precision and arithmetic library/version;
- the independent procedure used to calculate strain and stress;
- reference vectors at the same physical/recovery locations as the candidate result.

Where practical, repeat the reference at a higher precision (for example, 100 or more decimal digits) and demonstrate that the reference itself has converged within a separately declared reference-error budget. The high-precision calculation is an oracle for this test case, not a proof of general EAS5 correctness.

## 5. Measurements

Retain raw components and report, at minimum, the following metrics separately.

### 5.1 Strain comparison

Compare candidate strain \\(\\varepsilon_c\\) directly with high-precision reference strain \\(\\varepsilon_r\\).

Report:
- component-wise signed difference;
- component-wise absolute difference;
- maximum absolute component error;
- absolute (L_2) error;
- scale-aware relative error.

A relative metric must not divide by a near-zero reference component without a documented floor. Define the strain scale from the characteristic strain of the test case and the reference norm; record the exact scale and floor used.

### 5.2 Stress comparison

Compare candidate stress \\(\\sigma_c\\) directly with reference stress \\(\\sigma_r\\).

Report:
- component-wise signed and absolute differences;
- maximum absolute component error;
- absolute (L_2) error;
- scale-aware relative error.

The stress scale must be physically meaningful and declared before execution. It should account for both the reference stress level and the constitutive scale implied by \\(D\\) and the characteristic strain. Do not rely on percentage error alone when the reference stress is close to zero.

### 5.3 Constitutive consistency

Independently evaluate the residual

\\[
r_{mat}=\\Delta\\sigma-D\\,\\Delta\\varepsilon,
\\]

where \\(\\Delta\\sigma=\\sigma_c-\\sigma_r\\) and \\(\\Delta\\varepsilon=\\varepsilon_c-\\varepsilon_r\\).

Report the signed residual vector, its absolute component values, its (L_2) norm, and a scale-aware normalized residual. This check helps distinguish a stress discrepancy propagated consistently from a strain discrepancy from an inconsistency in the material/recovery path.

### 5.4 Cancellation and operation-order sensitivity

For the same mathematical case, record the intermediate terms that are subtracted or accumulated in the numerically sensitive strain calculation. Quantify the scale of the operands relative to the resulting small difference.

Where algebraically equivalent evaluation orders are available, compare them against the high-precision reference. Do not require bitwise equality between floating-point operation orders; assess whether their differences remain inside the pre-registered error envelope and whether the high-precision reference remains stable.

## 6. Test matrix

The minimum test matrix is:

1. **Historical replay:** replay the exact EAS-VAL-07 input and preserve its original result separately. This is diagnostic only; it must not overwrite or relabel the historical record.
2. **Independent strain check:** compare every relevant strain component against the high-precision reference.
3. **Independent stress check:** compare every relevant stress component against the high-precision reference.
4. **Constitutive consistency check:** evaluate the material residual above.
5. **Scale/cancellation probes:** apply predeclared, mathematically controlled scale variants that exercise small differences and cancellation while preserving the intended physical equivalence. Record the scaling transformation and expected scaling of each quantity.
6. **Equivalent arithmetic-order check:** where meaningful, evaluate algebraically equivalent operation orders and compare all variants to the same independent reference.

The exact cases, scale factors, locations, and arithmetic variants must be listed in the execution manifest before the run.

## 7. Acceptance and decision logic

A result may be labelled **PASSED** only if all mandatory gates pass:

- the high-precision reference is demonstrated to be stable within its declared error budget;
- strain error meets the pre-registered absolute and scale-aware limits;
- stress error meets the pre-registered absolute and scale-aware limits;
- the constitutive residual meets its pre-registered limit;
- scale/cancellation probes behave consistently with their declared mathematical scaling;
- no unexplained outlier, non-finite value, missing component, or unreported location exists.

Use **FAILED** when a mandatory gate violates its pre-registered limit or reveals an unexplained inconsistency.

Use **INCONCLUSIVE** when the reference is not stable, the input/manifest is incomplete, a required metric cannot be computed, or the pre-registered limits cannot distinguish numerical noise from a meaningful discrepancy.

Do not average a failed mandatory gate away with successful metrics. Do not modify limits after seeing results. Any revised limits require a new versioned protocol and a new test run.

## 8. Required artifacts

Store an immutable run bundle containing:

- protocol version and pre-registration commit;
- execution manifest and input hash;
- raw candidate strain/stress vectors;
- raw high-precision reference vectors;
- material matrix and constitutive residual data;
- intermediate cancellation-sensitive terms;
- per-component absolute errors and aggregate (L_2) errors;
- all scales, floors, thresholds, and their justifications;
- software/compiler/runtime versions and arithmetic precision;
- machine-readable JSON summary and CSV component-level results;
- final status with a concise explanation of every gate.

Never replace the historical EAS-VAL-07 artifacts. Link the new EAS-VAL-09 bundle to them for traceability.

## 9. Execution sequence

1. Freeze and hash the EAS-VAL-07 input and raw artifacts.
2. Finalize the EAS-VAL-09 manifest, reference method, scales, thresholds, and acceptance gates.
3. Record/commit this complete pre-registration before running the test.
4. Implement only test-side/reference-side instrumentation needed to collect the specified measurements; do not alter production numerical behavior.
5. Run the test matrix and preserve raw outputs.
6. Independently review the metrics and assign PASSED, FAILED, or INCONCLUSIVE.
7. Make a separate engineering decision after review. A passing result supports the cancellation explanation for this case; it does not by itself qualify EAS5 for production.

## 10. Current status

- EAS-VAL-01 through EAS-VAL-06: CLOSED.
- EAS-VAL-07: CLOSED — NOT PASSED; historical result preserved.
- EAS-VAL-08: CLOSED; numerical-accuracy audit retained.
- EAS-VAL-09: PROPOSED — NOT RUN.
- EAS5: experimental / opt-in.
- Q4: current production baseline.
- Production changes arising from this proposal: NONE.

**Current recommendation:** do not change EAS5 production mathematics or settings. First pre-register and execute EAS-VAL-09 as an independent numerical-verification test. Reconsider EAS5 only after its evidence has been reviewed separately from the historical EAS-VAL-07 outcome.
