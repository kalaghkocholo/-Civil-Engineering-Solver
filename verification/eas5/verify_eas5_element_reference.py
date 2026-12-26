#!/usr/bin/env python3
"""Independent NumPy reference for the linear Q4 five-parameter EAS element.

The implementation follows the tensor mapping and five enhanced modes described
in Simo-Rifai and the DIANA Theory Manual, but is independently expressed in
Python/NumPy. It is verification-only; it is not a production solver.
"""
from __future__ import annotations

import argparse
import json
import math
from pathlib import Path
import sys

import numpy as np


def gauss_rule(order: int):
    if order == 2:
        a = 1.0 / math.sqrt(3.0)
        return [(-a, 1.0), (a, 1.0)]
    if order == 3:
        a = math.sqrt(3.0 / 5.0)
        return [(-a, 5.0 / 9.0), (0.0, 8.0 / 9.0), (a, 5.0 / 9.0)]
    raise ValueError(f"Unsupported Gauss order: {order}")


def shape_derivatives(xi: float, eta: float):
    dxi = np.array([-(1 - eta), (1 - eta), (1 + eta), -(1 + eta)], dtype=float) / 4.0
    deta = np.array([-(1 - xi), -(1 + xi), (1 + xi), (1 - xi)], dtype=float) / 4.0
    return dxi, deta


def constitutive(material: dict, formulation: str):
    young = float(material["E"])
    nu = float(material["nu"])
    if formulation == "plane-stress":
        factor = young / (1.0 - nu * nu)
        return factor * np.array(
            [[1.0, nu, 0.0], [nu, 1.0, 0.0], [0.0, 0.0, (1.0 - nu) / 2.0]],
            dtype=float,
        )
    if formulation == "plane-strain":
        factor = young / ((1.0 + nu) * (1.0 - 2.0 * nu))
        return factor * np.array(
            [[1.0 - nu, nu, 0.0], [nu, 1.0 - nu, 0.0], [0.0, 0.0, (1.0 - 2.0 * nu) / 2.0]],
            dtype=float,
        )
    raise ValueError(f"Unsupported formulation: {formulation}")


def compatible_point(nodes: np.ndarray, xi: float, eta: float):
    dxi, deta = shape_derivatives(xi, eta)
    # The derivative sums are zero analytically. Recenter coordinates first so
    # large rigid translations do not amplify floating-point cancellation.
    local_nodes = nodes - nodes[0]
    x_xi = float(dxi @ local_nodes[:, 0])
    y_xi = float(dxi @ local_nodes[:, 1])
    x_eta = float(deta @ local_nodes[:, 0])
    y_eta = float(deta @ local_nodes[:, 1])
    det_j = x_xi * y_eta - x_eta * y_xi
    if not math.isfinite(det_j) or det_j <= 0.0:
        raise ValueError(f"Invalid Jacobian determinant {det_j} at ({xi}, {eta})")
    d_x = (y_eta * dxi - y_xi * deta) / det_j
    d_y = (-x_eta * dxi + x_xi * deta) / det_j
    b = np.zeros((3, 8), dtype=float)
    for node in range(4):
        b[0, 2 * node] = d_x[node]
        b[1, 2 * node + 1] = d_y[node]
        b[2, 2 * node] = d_y[node]
        b[2, 2 * node + 1] = d_x[node]
    return det_j, b


def center_engineering_transform(nodes: np.ndarray):
    dxi, deta = shape_derivatives(0.0, 0.0)
    # Match the translation-invariant coordinate evaluation used by the
    # independent compatible-point mapping, without changing the equations.
    local_nodes = nodes - nodes[0]
    x_xi = float(dxi @ local_nodes[:, 0])
    y_xi = float(dxi @ local_nodes[:, 1])
    x_eta = float(deta @ local_nodes[:, 0])
    y_eta = float(deta @ local_nodes[:, 1])
    det_j0 = x_xi * y_eta - x_eta * y_xi
    if not math.isfinite(det_j0) or det_j0 <= 0.0:
        raise ValueError(f"Invalid center Jacobian determinant {det_j0}")
    t11 = y_eta / det_j0
    t12 = -x_eta / det_j0
    t21 = -y_xi / det_j0
    t22 = x_xi / det_j0
    f0 = np.array(
        [
            [t11 * t11, t21 * t21, t11 * t21],
            [t12 * t12, t22 * t22, t12 * t22],
            [2.0 * t11 * t12, 2.0 * t21 * t22, t11 * t22 + t12 * t21],
        ],
        dtype=float,
    )
    return det_j0, f0


def enhanced_modes(xi: float, eta: float, det_j: float, det_j0: float, f0: np.ndarray):
    reference_modes = np.array(
        [
            [xi, 0.0, 0.0, 0.0, xi * eta],
            [0.0, eta, 0.0, 0.0, -xi * eta],
            [0.0, 0.0, xi, eta, xi * xi - eta * eta],
        ],
        dtype=float,
    )
    return (det_j0 / det_j) * (f0 @ reference_modes)


def standard_stiffness(nodes: np.ndarray, d: np.ndarray, thickness: float, order: int):
    k = np.zeros((8, 8), dtype=float)
    rule = gauss_rule(order)
    for xi, wx in rule:
        for eta, wy in rule:
            det_j, b = compatible_point(nodes, xi, eta)
            k += (b.T @ d @ b) * (det_j * thickness * wx * wy)
    return k


def evaluate_state(nodes, d, det_j0, f0, h, r, u, material, formulation, xi, eta):
    det_j, b = compatible_point(nodes, xi, eta)
    g = enhanced_modes(xi, eta, det_j, det_j0, f0)
    alpha = -np.linalg.solve(h, r @ u)
    strain = b @ u + g @ alpha
    stress = d @ strain
    nu = float(material["nu"])
    sz = nu * (stress[0] + stress[1]) if formulation == "plane-strain" else 0.0
    sx, sy, txy = stress
    von_mises = math.sqrt(
        0.5 * ((sx - sy) ** 2 + (sy - sz) ** 2 + (sz - sx) ** 2) + 3.0 * txy * txy
    )
    return {
        "xi": float(xi),
        "eta": float(eta),
        "determinantJ": float(det_j),
        "strain": {"ex": float(strain[0]), "ey": float(strain[1]), "gammaXY": float(strain[2])},
        "stress": {"sx": float(sx), "sy": float(sy), "txy": float(txy), "sz": float(sz)},
        "vonMises": float(von_mises),
    }


def independent_element(nodes, material, formulation, displacement):
    # det(J) is affine over the parent square for a bilinear Q4 map. Validate
    # every corner so a fold between interior quadrature points is rejected.
    for xi in (-1.0, 1.0):
        for eta in (-1.0, 1.0):
            compatible_point(nodes, xi, eta)
    thickness = float(material["thickness"])
    d = constitutive(material, formulation)
    det_j0, f0 = center_engineering_transform(nodes)
    kuu = np.zeros((8, 8), dtype=float)
    h = np.zeros((5, 5), dtype=float)
    r = np.zeros((5, 8), dtype=float)
    rule = gauss_rule(3)
    for xi, wx in rule:
        for eta, wy in rule:
            det_j, b = compatible_point(nodes, xi, eta)
            g = enhanced_modes(xi, eta, det_j, det_j0, f0)
            weight = det_j * thickness * wx * wy
            kuu += (b.T @ d @ b) * weight
            r += (g.T @ d @ b) * weight
            h += (g.T @ d @ g) * weight
    raw_k = kuu - r.T @ np.linalg.solve(h, r)
    k = 0.5 * (raw_k + raw_k.T)
    eig_h = np.linalg.eigvalsh(h)
    scale = max(float(np.max(np.abs(raw_k))), np.finfo(float).tiny)
    raw_skew = float(np.max(np.abs(raw_k - raw_k.T)) / scale)
    u = np.asarray(displacement, dtype=float)
    energy_from_k = 0.5 * float(u @ k @ u)
    energy_from_quadrature = 0.0
    for xi, wx in rule:
        for eta, wy in rule:
            state = evaluate_state(nodes, d, det_j0, f0, h, r, u, material, formulation, xi, eta)
            eps = np.array([state["strain"]["ex"], state["strain"]["ey"], state["strain"]["gammaXY"]])
            det_j, _ = compatible_point(nodes, xi, eta)
            energy_from_quadrature += 0.5 * float(eps @ d @ eps) * det_j * thickness * wx * wy
    return {
        "D": d, "Kuu": kuu, "H": h, "R": r, "rawK": raw_k, "K": k,
        "eigH": eig_h, "condH": float(eig_h[-1] / eig_h[0]), "rawSkew": raw_skew,
        "energyFromK": energy_from_k, "energyFromQuadrature": energy_from_quadrature,
        "standardK2": standard_stiffness(nodes, d, thickness, 2),
        "standardK3": standard_stiffness(nodes, d, thickness, 3),
        "detJ0": det_j0, "f0": f0,
    }


def relative_matrix_error(actual, reference):
    a = np.asarray(actual, dtype=float)
    b = np.asarray(reference, dtype=float)
    return float(np.linalg.norm(a - b) / max(float(np.linalg.norm(b)), 1.0))


def sample_error(ts_samples, nodes, local, u, material, formulation):
    maximum = 0.0
    for ts in ts_samples:
        py = evaluate_state(
            nodes, local["D"], local["detJ0"], local["f0"], local["H"], local["R"],
            u, material, formulation, float(ts["xi"]), float(ts["eta"])
        )
        for group, field in [
            ("strain", "ex"), ("strain", "ey"), ("strain", "gammaXY"),
            ("stress", "sx"), ("stress", "sy"), ("stress", "txy"), ("stress", "sz"),
        ]:
            expected = float(py[group][field])
            observed = float(ts[group][field])
            floor = 1e-12 if group == "strain" else 1.0
            maximum = max(maximum, abs(observed - expected) / max(abs(expected), floor))
        maximum = max(
            maximum,
            abs(float(ts["vonMises"]) - float(py["vonMises"])) / max(abs(float(py["vonMises"])), 1.0),
        )
    return maximum


def evaluate_case(case: dict):
    nodes = np.array([[float(n["x"]), float(n["y"])] for n in case["nodes"]], dtype=float)
    material = case["material"]
    formulation = case["formulation"]
    u = np.asarray(case["displacement"], dtype=float)
    local = independent_element(nodes, material, formulation, u)
    ts_diag = case["diagnostics"]
    matrix_errors = {
        "D": relative_matrix_error(case["D"], local["D"]),
        "Kuu": relative_matrix_error(ts_diag["compatibleStiffness"], local["Kuu"]),
        "H": relative_matrix_error(case["internalH"], local["H"]),
        "R": relative_matrix_error(case["couplingR"], local["R"]),
        "rawStiffness": relative_matrix_error(ts_diag["rawStiffness"], local["rawK"]),
        "condensedStiffness": relative_matrix_error(case["stiffness"], local["K"]),
    }
    sample_errors = {
        "reporting2x2": sample_error(
            case["reportingSamples2x2"], nodes, local, u, material, formulation
        ),
        "stiffness3x3": sample_error(
            case["stiffnessSamples3x3"], nodes, local, u, material, formulation
        ),
    }
    energy_rel = abs(local["energyFromK"] - local["energyFromQuadrature"]) / max(
        abs(local["energyFromK"]), 1.0
    )
    kuu_vs_standard3 = relative_matrix_error(local["Kuu"], local["standardK3"])
    standard2_vs3 = relative_matrix_error(local["standardK2"], local["standardK3"])
    eas5_vs_standard3 = relative_matrix_error(local["K"], local["standardK3"])
    max_matrix_error = max(matrix_errors.values())
    max_sample_error = max(sample_errors.values())
    pre_skew_error = abs(float(ts_diag["preSymmetrySkew"]) - local["rawSkew"])
    checks = {
        "matrixError": max_matrix_error <= 1e-10,
        "sampleError": max_sample_error <= 1e-9,
        "energyIdentity": energy_rel <= 1e-10,
        "HPositiveDefinite": bool(np.all(local["eigH"] > 0.0)),
        "HCondition": local["condH"] < 1e4,
        "rawSymmetry": local["rawSkew"] < 1e-10 and pre_skew_error < 1e-10,
        "compatibleBlockMatchesStandard3x3": kuu_vs_standard3 <= 1e-12,
        "quadratureMetadata": (
            ts_diag["stiffnessQuadratureOrder"] == 3
            and ts_diag["reportingQuadratureOrder"] == 2
        ),
    }
    return {
        "id": case["id"], "formulation": formulation,
        "matrixRelativeErrors": matrix_errors, "sampleRelativeErrors": sample_errors,
        "energyFromK": local["energyFromK"], "energyFromQuadrature": local["energyFromQuadrature"],
        "energyRelativeDifference": energy_rel,
        "H": {"eigenvalues": local["eigH"].tolist(), "conditionNumber": local["condH"]},
        "rawSymmetrySkew": local["rawSkew"], "typescriptRawSkewDifference": pre_skew_error,
        "quadratureIsolation": {
            "compatibleKuuVsStandardQ4_3x3": kuu_vs_standard3,
            "standardQ4_2x2Vs3x3": standard2_vs3,
            "EAS5CondensedKVsStandardQ4_3x3": eas5_vs_standard3,
        },
        "checks": checks, "passed": all(checks.values()),
    }


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--typescript-json", required=True, type=Path)
    parser.add_argument("--output", required=True, type=Path)
    args = parser.parse_args()
    cases = json.loads(args.typescript_json.read_text(encoding="utf-8"))
    results = [evaluate_case(case) for case in cases]
    summary = {
        "schemaVersion": 1,
        "reference": "independent NumPy implementation of the five-mode Q4 EAS element equations",
        "caseCount": len(results),
        "passed": len(results) == 6 and all(item["passed"] for item in results),
        "cases": results,
    }
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(summary, indent=2), encoding="utf-8")
    print(json.dumps({
        "passed": summary["passed"], "caseCount": summary["caseCount"],
        "maxMatrixRelativeError": max(max(case["matrixRelativeErrors"].values()) for case in results),
        "maxSampleRelativeError": max(max(case["sampleRelativeErrors"].values()) for case in results),
        "maxEnergyRelativeDifference": max(case["energyRelativeDifference"] for case in results),
        "maxHConditionNumber": max(case["H"]["conditionNumber"] for case in results),
        "cases": [{"id": case["id"], "passed": case["passed"], "checks": case["checks"]} for case in results],
    }, indent=2))
    if not summary["passed"]:
        sys.exit(1)


if __name__ == "__main__":
    main()
