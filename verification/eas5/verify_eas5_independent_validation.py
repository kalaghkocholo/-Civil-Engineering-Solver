#!/usr/bin/env python3
"""Independent NumPy eigenvalue, frame, translation, scale, and mutation checks."""
from __future__ import annotations

import argparse
import json
import math
from pathlib import Path

import numpy as np

from verify_eas5_element_reference import evaluate_state, independent_element


MATERIAL = {"E": 210e9, "nu": 0.3, "thickness": 0.2}
TOLERANCES = {
    "rigidEigenvalueRelative": 1e-10,
    "positiveEigenvalueRelative": 1e-10,
    "rotationCovarianceRelativeFrobenius": 1e-10,
    "rotationEnergyRelative": 1e-10,
    "translationStiffnessRelative": 1e-8,
    "translationFieldRelative": 1e-8,
    "scaleStiffnessRelative": 1e-10,
    "scaleFieldRelative": 1e-10,
    "mutationDetectionRelative": 1e-6,
    "typescriptMatrixRelative": 1e-10,
}
ROTATION_ANGLES_DEGREES = (17.0, 31.0, 67.0, 123.0)
TRANSLATION_OFFSETS = ((1.0e6, -2.0e6), (-3.0e6, 1.5e6))
GEOMETRY_SCALES = (1.0e-2, 1.0e2)
GEOMETRIES = {
    "affine": np.array([[0.0, 0.0], [2.0, 0.0], [2.0, 1.0], [0.0, 1.0]]),
    "skew": np.array([[0.0, 0.0], [2.0, 0.25], [2.2, 1.3], [0.2, 1.0]]),
    "distorted_convex": np.array([[0.0, 0.0], [4.0, 0.0], [2.5, 0.45], [-0.2, 1.0]]),
}
TS_CASE_IDS = {
    "affine": "rectangle",
    "skew": "skewed",
    "distorted_convex": "severely-distorted-convex",
}
PROBE = np.array([0.31, -0.22, 0.73, 0.14, -0.43, 0.61, 0.27, -0.53])
FIELD_DISPLACEMENT = np.array([0.00031, -0.00022, 0.00073, 0.00014, -0.00043, 0.00061, 0.00027, -0.00053])


def element_data(nodes: np.ndarray, formulation: str) -> dict:
    return independent_element(nodes, MATERIAL, formulation, FIELD_DISPLACEMENT)


def dof_rotation(angle: float) -> np.ndarray:
    c, s = math.cos(angle), math.sin(angle)
    block = np.array([[c, -s], [s, c]])
    result = np.zeros((8, 8))
    for node in range(4):
        result[2 * node:2 * node + 2, 2 * node:2 * node + 2] = block
    return result


def rigid_modes(nodes: np.ndarray) -> np.ndarray:
    """Construct x-translation, y-translation, and infinitesimal rotation modes."""
    center = np.mean(nodes, axis=0)
    modes = np.zeros((8, 3))
    for i, (x, y) in enumerate(nodes):
        modes[2 * i, 0] = 1.0
        modes[2 * i + 1, 1] = 1.0
        modes[2 * i, 2] = -(y - center[1])
        modes[2 * i + 1, 2] = x - center[0]
    return modes


def relative_residual(k: np.ndarray, modes: np.ndarray) -> float:
    numerator = np.linalg.norm(k @ modes, ord="fro")
    denominator = max(np.linalg.norm(k, ord="fro") * np.linalg.norm(modes, ord="fro"), np.finfo(float).tiny)
    return float(numerator / denominator)


def relative_difference(actual: np.ndarray, expected: np.ndarray, floor: float = 1.0) -> float:
    return float(np.linalg.norm(actual - expected) / max(float(np.linalg.norm(expected)), floor))


def recovered_field(nodes: np.ndarray, formulation: str, displacement: np.ndarray) -> np.ndarray:
    local = independent_element(nodes, MATERIAL, formulation, displacement)
    state = evaluate_state(
        nodes, local["D"], local["detJ0"], local["f0"], local["H"], local["R"],
        displacement, MATERIAL, formulation, 0.0, 0.0,
    )
    return np.array([
        state["strain"]["ex"], state["strain"]["ey"], state["strain"]["gammaXY"],
        state["stress"]["sx"], state["stress"]["sy"], state["stress"]["txy"],
        state["stress"]["sz"], state["vonMises"],
    ])


def recovered_field_errors(actual: np.ndarray, expected: np.ndarray) -> dict:
    strain_error = float(np.linalg.norm(actual[:3] - expected[:3]) / max(np.linalg.norm(expected[:3]), 1e-12))
    stress_error = float(np.linalg.norm(actual[3:] - expected[3:]) / max(np.linalg.norm(expected[3:]), 1.0))
    return {"strainRelative": strain_error, "stressRelative": stress_error}


def finite_tree(value) -> bool:
    if isinstance(value, dict):
        return all(finite_tree(child) for child in value.values())
    if isinstance(value, list):
        return all(finite_tree(child) for child in value)
    if isinstance(value, (float, int)):
        return math.isfinite(value)
    return True



GAUSS3 = (-math.sqrt(3.0 / 5.0), 0.0, math.sqrt(3.0 / 5.0))
NATURAL_SAMPLES = [(xi, eta) for xi in GAUSS3 for eta in GAUSS3]


def _sample_vector(sample: dict) -> np.ndarray:
    return np.array([
        sample["strain"]["ex"], sample["strain"]["ey"], sample["strain"]["gammaXY"],
        sample["stress"]["sx"], sample["stress"]["sy"], sample["stress"]["txy"],
        sample["stress"]["sz"], sample["vonMises"],
    ], dtype=float)


def _require_samples(samples, label: str) -> None:
    if not isinstance(samples, list) or len(samples) != len(NATURAL_SAMPLES):
        raise ValueError(f"{label}: expected exactly nine natural-point field samples")
    required = {"strain": ("ex", "ey", "gammaXY"), "stress": ("sx", "sy", "txy", "sz")}
    for index, (sample, (xi, eta)) in enumerate(zip(samples, NATURAL_SAMPLES)):
        if not isinstance(sample, dict) or not all(k in sample for k in ("xi", "eta", "strain", "stress", "vonMises")):
            raise ValueError(f"{label}[{index}]: malformed field sample")
        if not math.isclose(float(sample["xi"]), xi, rel_tol=0.0, abs_tol=1e-14) or not math.isclose(float(sample["eta"]), eta, rel_tol=0.0, abs_tol=1e-14):
            raise ValueError(f"{label}[{index}]: natural-point ordering or coordinates are invalid")
        for group, keys in required.items():
            if not isinstance(sample[group], dict) or any(key not in sample[group] for key in keys):
                raise ValueError(f"{label}[{index}]: missing {group} component")
        if not finite_tree(sample):
            raise ValueError(f"{label}[{index}]: non-finite field component")


def _assert_close(actual: np.ndarray, expected: np.ndarray, *, rtol: float, atol: float | np.ndarray, label: str) -> float:
    actual = np.asarray(actual, dtype=float)
    expected = np.asarray(expected, dtype=float)
    if actual.shape != expected.shape or not np.isfinite(actual).all() or not np.isfinite(expected).all():
        raise ValueError(f"{label}: malformed or non-finite field vector")
    error = np.abs(actual - expected)
    allowed = atol + rtol * np.abs(expected)
    ratios = error / np.maximum(allowed, np.finfo(float).tiny)
    if np.any(error > allowed):
        index = int(np.argmax(ratios))
        raise ValueError(
            f"{label}: component[{index}] mismatch; actual={actual[index]:.17g}, "
            f"expected={expected[index]:.17g}, absError={error[index]:.6g}, "
            f"allowed={allowed[index]:.6g}, toleranceRatio={ratios[index]:.6g}"
        )
    return float(np.max(ratios))


def _numpy_sample_vectors(samples, nodes, formulation: str, displacement: np.ndarray) -> list[np.ndarray]:
    local = independent_element(nodes, MATERIAL, formulation, displacement)
    vectors = []
    for sample in samples:
        expected = evaluate_state(
            nodes, local["D"], local["detJ0"], local["f0"], local["H"], local["R"],
            displacement, MATERIAL, formulation, float(sample["xi"]), float(sample["eta"])
        )
        expected_sample = {
            "strain": expected["strain"], "stress": expected["stress"],
            "vonMises": expected["vonMises"]
        }
        vectors.append(_sample_vector(expected_sample))
    return vectors


def _numpy_sample_error_combined(samples, nodes, formulation: str, displacement: np.ndarray) -> float:
    absolute_tolerances = np.array([1e-12, 1e-12, 1e-12, 1e-3, 1e-3, 1e-3, 1e-3, 1e-3])
    expected_vectors = _numpy_sample_vectors(samples, nodes, formulation, displacement)
    ratios = [
        _assert_close(
            _sample_vector(sample), expected,
            rtol=1e-8, atol=absolute_tolerances,
            label="TypeScript recovered field versus independent NumPy"
        )
        for sample, expected in zip(samples, expected_vectors)
    ]
    return max(ratios)


def _tensor_rotate(ex, ey, shear, angle: float, *, engineering_strain: bool) -> tuple[float, float, float]:
    c, sn = math.cos(angle), math.sin(angle)
    tensor = np.array([[ex, shear / 2.0 if engineering_strain else shear],
                       [shear / 2.0 if engineering_strain else shear, ey]], dtype=float)
    rotation = np.array([[c, -sn], [sn, c]], dtype=float)
    transformed = rotation @ tensor @ rotation.T
    return float(transformed[0, 0]), float(transformed[1, 1]), float(
        2.0 * transformed[0, 1] if engineering_strain else transformed[0, 1]
    )


def validate_transformed_fields(ts_case: dict, nodes: np.ndarray, formulation: str) -> dict:
    u = np.asarray(ts_case["displacement"], dtype=float)
    base = ts_case["stiffnessSamples3x3"]
    _require_samples(base, f"{ts_case['id']}.stiffnessSamples3x3")
    transformed = ts_case["transformedStiffness"]
    rotations = transformed["rotations"]
    translations = transformed["translations"]
    scales = transformed["scales"]
    if [row.get("degrees") for row in rotations] != list(ROTATION_ANGLES_DEGREES):
        raise ValueError(f"{ts_case['id']}: rotation metadata/order mismatch")
    if [row.get("offset") for row in translations] != [list(x) for x in TRANSLATION_OFFSETS]:
        raise ValueError(f"{ts_case['id']}: translation metadata/order mismatch")
    if [row.get("factor") for row in scales] != list(GEOMETRY_SCALES):
        raise ValueError(f"{ts_case['id']}: scale metadata/order mismatch")

    for group, rows in (("rotations", rotations), ("translations", translations), ("scales", scales)):
        for index, row in enumerate(rows):
            matrix = np.asarray(row.get("stiffness"), dtype=float)
            if matrix.shape != (8, 8) or not np.isfinite(matrix).all():
                raise ValueError(f"{ts_case['id']}.{group}[{index}]: stiffness must be finite and exactly 8x8")
            _require_samples(row.get("fields"), f"{ts_case['id']}.{group}[{index}].fields")

    # Each transformed TypeScript field is checked against an independently
    # reconstructed NumPy element at the same natural points.
    numpy_errors = {
        "base": _numpy_sample_error_combined(base, nodes, formulation, u)
    }
    rotation_tensor_errors = []
    for row in rotations:
        angle = math.radians(float(row["degrees"]))
        c, sn = math.cos(angle), math.sin(angle)
        q = dof_rotation(angle)
        rotated_nodes = nodes @ np.array([[c, -sn], [sn, c]]).T
        rotated_u = q @ u
        local = independent_element(rotated_nodes, MATERIAL, formulation, rotated_u)
        numpy_errors[f"rotation-{row['degrees']}"] = _numpy_sample_error_combined(
            row["fields"], rotated_nodes, formulation, rotated_u
        )
        for base_sample, rotated_sample in zip(base, row["fields"]):
            ex, ey, gamma = _tensor_rotate(base_sample["strain"]["ex"], base_sample["strain"]["ey"],
                                           base_sample["strain"]["gammaXY"], angle, engineering_strain=True)
            sx, sy, txy = _tensor_rotate(base_sample["stress"]["sx"], base_sample["stress"]["sy"],
                                         base_sample["stress"]["txy"], angle, engineering_strain=False)
            expected = np.array([ex, ey, gamma, sx, sy, txy,
                                 base_sample["stress"]["sz"], base_sample["vonMises"]])
            rotation_tensor_errors.append(_assert_close(
                _sample_vector(rotated_sample), expected, rtol=2e-8, atol=np.array([1e-12] * 3 + [1e-3] * 5),
                label=f"{ts_case['id']} rotation tensor transform"
            ))

    translation_errors = []
    for row in translations:
        dx, dy = map(float, row["offset"])
        moved_nodes = nodes + np.array([dx, dy])
        local = independent_element(moved_nodes, MATERIAL, formulation, u)
        numpy_errors[f"translation-{dx}-{dy}"] = _numpy_sample_error_combined(
            row["fields"], moved_nodes, formulation, u
        )
        base_numpy = _numpy_sample_vectors(base, nodes, formulation, u)
        moved_numpy = _numpy_sample_vectors(row["fields"], moved_nodes, formulation, u)
        field_atol = np.array([1e-12] * 3 + [1e-3] * 5)
        for index, (base_sample, moved_sample) in enumerate(zip(base, row["fields"])):
            # Large coordinate offsets introduce finite-precision cancellation in
            # both independent implementations. Compare the TypeScript drift to
            # the independently measured NumPy drift, with the propagated
            # two-sample TS-vs-NumPy error budget (not an arbitrary wider limit).
            base_reference, moved_reference = base_numpy[index], moved_numpy[index]
            propagated_atol = 2.0 * field_atol + 1e-8 * (
                np.abs(base_reference) + np.abs(moved_reference)
            )
            translation_errors.append(_assert_close(
                _sample_vector(moved_sample) - _sample_vector(base_sample),
                moved_reference - base_reference,
                rtol=0.0, atol=propagated_atol,
                label=f"{ts_case['id']} translation drift versus independent NumPy"
            ))

    scale_errors = []
    for row in scales:
        factor = float(row["factor"])
        if float(row.get("displacementScale", float("nan"))) != factor:
            raise ValueError(f"{ts_case['id']}: displacement scale metadata mismatch")
        scaled_nodes, scaled_u = nodes * factor, u * factor
        local = independent_element(scaled_nodes, MATERIAL, formulation, scaled_u)
        numpy_errors[f"scale-{factor}"] = _numpy_sample_error_combined(
            row["fields"], scaled_nodes, formulation, scaled_u
        )
        for base_sample, scaled_sample in zip(base, row["fields"]):
            scale_errors.append(_assert_close(
                _sample_vector(scaled_sample), _sample_vector(base_sample),
                rtol=2e-8, atol=np.array([1e-12] * 3 + [1e-3] * 5), label=f"{ts_case['id']} scale invariance"
            ))

    negative = ts_case.get("negativeControl", {})
    _require_samples(negative.get("fields"), f"{ts_case['id']}.negativeControl.fields")
    mutation_detected = False
    try:
        for good, bad in zip(base, negative["fields"]):
            _assert_close(_sample_vector(bad), _sample_vector(good), rtol=1e-8, atol=1e-12,
                          label=f"{ts_case['id']} field negative control")
    except ValueError:
        mutation_detected = True
    if not mutation_detected:
        raise ValueError(f"{ts_case['id']}: deliberate recovered-field mutation was not detected")

    max_numpy_error = max(numpy_errors.values())
    if max_numpy_error > 1.0:
        raise ValueError(f"{ts_case['id']}: TypeScript transformed fields disagree with independent NumPy")
    return {
        "numpySampleRelativeErrors": numpy_errors,
        "maxRotationTensorToleranceRatio": max(rotation_tensor_errors),
        "maxTranslationToleranceRatio": max(translation_errors),
        "maxScaleToleranceRatio": max(scale_errors),
        "fieldNegativeControlDetected": mutation_detected,
        "passed": True,
    }


def evaluate_geometry(name: str, nodes: np.ndarray, ts_cases: dict[str, dict] | None = None) -> dict:
    cases = {}
    for formulation in ("plane-stress", "plane-strain"):
        ts_case = None if ts_cases is None else ts_cases.get(formulation)
        if ts_cases is not None and ts_case is None:
            raise ValueError(f"{name}/{formulation}: missing TypeScript case")
        if ts_case is not None and ts_case.get("formulation") != formulation:
            raise ValueError(f"{name}/{formulation}: TypeScript formulation metadata mismatch")
        local = element_data(nodes, formulation)
        k_numpy = local["K"]
        k = k_numpy if ts_case is None else np.asarray(ts_case["stiffness"], dtype=float)
        if k.shape != (8, 8) or not np.isfinite(k).all():
            raise ValueError(f"{name}/{formulation}: stiffness must be a finite 8x8 matrix")

        # Use raw eigenvalues from the symmetric part; do not clamp small or negative values.
        eigenvalues = np.linalg.eigvalsh(0.5 * (k + k.T))
        eigen_scale = max(float(np.max(np.abs(eigenvalues))), np.finfo(float).tiny)
        normalized = eigenvalues / eigen_scale
        rigid_threshold = TOLERANCES["rigidEigenvalueRelative"]
        positive_threshold = TOLERANCES["positiveEigenvalueRelative"]
        rigid_count = int(np.count_nonzero(np.abs(normalized) <= rigid_threshold))
        positive_count = int(np.count_nonzero(normalized > positive_threshold))
        rbm_error = relative_residual(k, rigid_modes(nodes))
        numpy_matrix_error = relative_difference(k, k_numpy, floor=np.finfo(float).tiny)
        field_validation = validate_transformed_fields(ts_case, nodes, formulation) if ts_case is not None else None

        rotation_results = []
        for degrees in ROTATION_ANGLES_DEGREES:
            q = dof_rotation(math.radians(degrees))
            rotated_nodes = nodes @ q[:2, :2].T
            transformed = None if ts_case is None else ts_case.get("transformedStiffness", {}).get("rotations", [])
            rotated_k = element_data(rotated_nodes, formulation)["K"] if ts_case is None else np.asarray(transformed[len(rotation_results)]["stiffness"], dtype=float)
            expected_k = q @ k @ q.T
            covariance_error = relative_difference(rotated_k, expected_k, floor=np.finfo(float).tiny)
            original_energy = float(PROBE @ k @ PROBE)
            rotated_probe = q @ PROBE
            rotated_energy = float(rotated_probe @ rotated_k @ rotated_probe)
            energy_error = abs(rotated_energy - original_energy) / max(abs(original_energy), 1.0)
            rotation_results.append({
                "degrees": degrees,
                "stiffnessCovarianceRelativeFrobenius": covariance_error,
                "energyRelativeDifference": float(energy_error),
                "passed": covariance_error <= TOLERANCES["rotationCovarianceRelativeFrobenius"]
                and energy_error <= TOLERANCES["rotationEnergyRelative"],
            })

        translation_results = []
        base_field = recovered_field(nodes, formulation, FIELD_DISPLACEMENT)
        for offset in TRANSLATION_OFFSETS:
            moved_nodes = nodes + np.asarray(offset)
            transformed = None if ts_case is None else ts_case.get("transformedStiffness", {}).get("translations", [])
            moved = element_data(moved_nodes, formulation)["K"] if ts_case is None else np.asarray(transformed[len(translation_results)]["stiffness"], dtype=float)
            stiffness_error = relative_difference(moved, k, floor=np.finfo(float).tiny)
            moved_field = recovered_field(moved_nodes, formulation, FIELD_DISPLACEMENT)
            field_errors = recovered_field_errors(moved_field, base_field)
            translation_results.append({
                "offset": list(offset),
                "stiffnessRelativeDifference": stiffness_error,
                "recoveredFieldRelativeDifferences": field_errors,
                "passed": stiffness_error <= TOLERANCES["translationStiffnessRelative"]
                and max(field_errors.values()) <= TOLERANCES["translationFieldRelative"],
            })

        scale_results = []
        for factor in GEOMETRY_SCALES:
            scaled_nodes = nodes * factor
            scaled_displacement = FIELD_DISPLACEMENT * factor
            transformed = None if ts_case is None else ts_case.get("transformedStiffness", {}).get("scales", [])
            scaled = element_data(scaled_nodes, formulation)["K"] if ts_case is None else np.asarray(transformed[len(scale_results)]["stiffness"], dtype=float)
            stiffness_error = relative_difference(scaled, k, floor=np.finfo(float).tiny)
            scaled_field = recovered_field(scaled_nodes, formulation, scaled_displacement)
            field_errors = recovered_field_errors(scaled_field, base_field)
            scale_results.append({
                "coordinateScale": factor,
                "displacementScale": factor,
                "thicknessHeldFixed": MATERIAL["thickness"],
                "stiffnessRelativeDifference": stiffness_error,
                "recoveredFieldRelativeDifferences": field_errors,
                "passed": stiffness_error <= TOLERANCES["scaleStiffnessRelative"]
                and max(field_errors.values()) <= TOLERANCES["scaleFieldRelative"],
            })

        # A one-entry 1% mutation must be rejected by the independent rigid-mode gate.
        if ts_case is None:
            mutated = k_numpy.copy()
            mutated[0, 0] *= 1.01
        else:
            mutated = np.asarray(ts_case.get("negativeControl", {}).get("stiffness"), dtype=float)
            if mutated.shape != (8, 8) or not np.isfinite(mutated).all():
                raise ValueError(f"{name}/{formulation}: TypeScript negative-control matrix must be a finite 8x8 matrix")
        mutated_rbm_error = relative_residual(mutated, rigid_modes(nodes))
        checks = {
            "finite": bool(np.isfinite(k).all() and np.isfinite(eigenvalues).all()),
            "exactlyThreeNearZeroEigenvalues": rigid_count == 3,
            "fivePositiveDeformationalEigenvalues": positive_count == 5,
            "rigidModeResidual": rbm_error <= TOLERANCES["rigidEigenvalueRelative"],
            "rotationInvariance": all(row["passed"] for row in rotation_results),
            "translationInvariance": all(row["passed"] for row in translation_results),
            "geometricScaleInvariance": all(row["passed"] for row in scale_results),
            "typescriptMatrixMatchesIndependentNumPy": numpy_matrix_error <= TOLERANCES["typescriptMatrixRelative"],
            "typescriptTransformedFieldsVerified": None if field_validation is None else field_validation["passed"],
            "mutationDetected": mutated_rbm_error > TOLERANCES["mutationDetectionRelative"],
        }
        cases[formulation] = {
            "eigenvalues": eigenvalues.tolist(),
            "eigenvalueNormalizationScale": eigen_scale,
            "normalizedEigenvalueThresholds": {
                "rigidAbsoluteValueAtMost": rigid_threshold,
                "deformationalPositiveGreaterThan": positive_threshold,
            },
            "rigidEigenvalueCount": rigid_count,
            "positiveDeformationalEigenvalueCount": positive_count,
            "rigidModeRelativeResidual": rbm_error,
            "typescriptMatrixRelativeDifference": numpy_matrix_error,
            "rotationCases": rotation_results,
            "translationCases": translation_results,
            "scaleCases": scale_results,
            "typescriptTransformedFieldValidation": field_validation,
            "mutation": {
                "perturbation": "K[0,0] multiplied by 1.01",
                "mutatedRigidModeRelativeResidual": mutated_rbm_error,
                "detectionThreshold": TOLERANCES["mutationDetectionRelative"],
            },
            "checks": checks,
            "passed": all(value is not False for value in checks.values()),
        }
    return {"geometry": name, "cases": cases, "passed": all(row["passed"] for row in cases.values())}


def build_report(typescript_cases: list[dict] | None = None) -> dict:
    ts_map = {}
    if typescript_cases is not None:
        if not typescript_cases:
            raise ValueError("TypeScript reference input must not be empty")
        for case in typescript_cases:
            if not isinstance(case, dict) or "id" not in case or "stiffness" not in case:
                raise ValueError("Each TypeScript reference case requires id and stiffness")
            if case["id"] in ts_map:
                raise ValueError(f"Duplicate TypeScript case ID: {case['id']}")
            if not finite_tree(case["stiffness"]):
                raise ValueError("TypeScript stiffness contains a non-finite value")
            ts_map[case["id"]] = case
        expected_ids = {
            f"{TS_CASE_IDS[name]}-{formulation}"
            for name in GEOMETRIES
            for formulation in ("plane-stress", "plane-strain")
        }
        if set(ts_map) != expected_ids:
            raise ValueError("TypeScript stiffness cases are missing or unexpected")
        expected_order = [
            f"{TS_CASE_IDS[name]}-{formulation}"
            for name in GEOMETRIES
            for formulation in ("plane-stress", "plane-strain")
        ]
        if [case.get("id") for case in typescript_cases] != expected_order:
            raise ValueError("TypeScript cases are reordered or do not match the required deterministic order")
        for case in ts_map.values():
            base_matrix = np.asarray(case["stiffness"], dtype=float)
            if base_matrix.shape != (8, 8) or not np.isfinite(base_matrix).all():
                raise ValueError(f"TypeScript case {case['id']} stiffness must be finite and exactly 8x8")
            transformed = case.get("transformedStiffness")
            if not isinstance(transformed, dict) or any(
                not isinstance(transformed.get(key), list) or len(transformed[key]) != count
                for key, count in (("rotations", len(ROTATION_ANGLES_DEGREES)), ("translations", len(TRANSLATION_OFFSETS)), ("scales", len(GEOMETRY_SCALES)))
            ):
                raise ValueError(f"TypeScript case {case['id']} must include every transformed stiffness matrix")
            if not isinstance(case.get("negativeControl"), dict) or "stiffness" not in case["negativeControl"] or "fields" not in case["negativeControl"]:
                raise ValueError(f"TypeScript case {case['id']} must include stiffness and recovered-field negative controls")
            for key in ("D", "internalH", "couplingR"):
                if key not in case or not finite_tree(case[key]):
                    raise ValueError(f"TypeScript case {case['id']} has missing or non-finite {key}")
            if not isinstance(case.get("displacement"), list) or len(case["displacement"]) != 8 or not finite_tree(case["displacement"]):
                raise ValueError(f"TypeScript case {case['id']} displacement must contain eight finite values")
    results = []
    for name, nodes in GEOMETRIES.items():
        ts_cases = None
        if ts_map:
            ts_cases = {}
            for formulation in ("plane-stress", "plane-strain"):
                ts_id = f"{TS_CASE_IDS[name]}-{formulation}"
                if ts_id not in ts_map:
                    raise ValueError(f"Missing TypeScript stiffness case: {ts_id}")
                ts_cases[formulation] = ts_map[ts_id]
        row = evaluate_geometry(name, nodes, ts_cases)
        results.append(row)
    return {
        "schemaVersion": 2,
        "method": "Independent NumPy EAS5 reconstruction; TypeScript-exported stiffness eigenanalysis; 3x3 integration; independent transformed-frame, translated-coordinate, scaled-coordinate, and negative-control checks.",
        "coverage": {
            "geometries": list(GEOMETRIES),
            "formulations": ["plane-stress", "plane-strain"],
            "rotationAnglesDegrees": list(ROTATION_ANGLES_DEGREES),
            "translationOffsets": [list(offset) for offset in TRANSLATION_OFFSETS],
            "coordinateScaleFactors": list(GEOMETRY_SCALES),
            "thicknessHeldFixed": MATERIAL["thickness"],
        },
        "evidenceClassification": {
            "baseStiffnessEigenanalysis": "typescript-exported matrices" if ts_map else "Python reference only",
            "rotationStiffnessAndEnergy": "typescript-exported transformed matrices" if ts_map else "Python reference only",
            "translationAndScaleStiffness": "typescript-exported transformed matrices" if ts_map else "Python reference only",
            "translationAndScaleRecoveredFields": "TypeScript-exported transformed fields checked against independent NumPy" if ts_map else "Python reference only",
            "negativeControl": "mutation of TypeScript-exported matrix" if ts_map else "mutation of Python reference only",
        },
        "tolerances": TOLERANCES,
        "mutation": "multiply the TypeScript-exported K[0,0] by 1.01 and require the independent rigid-mode residual to exceed 1e-6" if ts_map else "Python-reference-only mutation: multiply K[0,0] by 1.01 and require the independent rigid-mode residual to exceed 1e-6",
        "caseCount": len(results),
        "formulationCaseCount": sum(len(row["cases"]) for row in results),
        "passed": bool(results) and all(row["passed"] for row in results),
        "cases": results,
    }


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--typescript-json", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    cases = json.loads(args.typescript_json.read_text(encoding="utf-8"))
    report = build_report(cases)
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
    print(json.dumps({
        "passed": report["passed"],
        "caseCount": report["caseCount"],
        "formulationCaseCount": report["formulationCaseCount"],
        "tolerances": report["tolerances"],
    }, indent=2))
    raise SystemExit(0 if report["passed"] else 1)
