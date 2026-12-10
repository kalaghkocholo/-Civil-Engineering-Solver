#!/usr/bin/env python3
"""High-precision spot diagnostics for near-zero EAS5 stress components.

This is diagnostic only. It does not alter or replace the EAS-VAL-07 1e-9
acceptance gate. The selected points are the observed worst normalized
sigma_yy cases from the first mesh-wide NumPy comparison.
"""
from __future__ import annotations

import argparse
import json
import math
from pathlib import Path

import mpmath as mp
import numpy as np

from verify_eas5_element_reference import evaluate_state, independent_element


def mp_value(value):
    return mp.mpf(str(value))


def mp_shape_derivatives(xi, eta):
    return (
        [-(1 - eta) / 4, (1 - eta) / 4, (1 + eta) / 4, -(1 + eta) / 4],
        [-(1 - xi) / 4, -(1 + xi) / 4, (1 + xi) / 4, (1 - xi) / 4],
    )


def high_precision_state(nodes_raw, material_raw, displacement_raw, xi_raw, eta_raw):
    nodes = [[mp_value(node["x"]), mp_value(node["y"])] for node in nodes_raw]
    displacement = [mp_value(value) for value in displacement_raw]
    young = mp_value(material_raw["E"])
    nu = mp_value(material_raw["nu"])
    thickness = mp_value(material_raw["thickness"])
    factor = young / (1 - nu * nu)
    D = factor * mp.matrix([
        [1, nu, 0],
        [nu, 1, 0],
        [0, 0, (1 - nu) / 2],
    ])

    def compatible_point(xi, eta):
        dxi, deta = mp_shape_derivatives(xi, eta)
        x_xi = sum(dxi[i] * nodes[i][0] for i in range(4))
        y_xi = sum(dxi[i] * nodes[i][1] for i in range(4))
        x_eta = sum(deta[i] * nodes[i][0] for i in range(4))
        y_eta = sum(deta[i] * nodes[i][1] for i in range(4))
        det_j = x_xi * y_eta - x_eta * y_xi
        if det_j <= 0:
            raise ValueError(f"Non-positive Jacobian: {det_j}")
        d_x = [(y_eta * dxi[i] - y_xi * deta[i]) / det_j for i in range(4)]
        d_y = [(-x_eta * dxi[i] + x_xi * deta[i]) / det_j for i in range(4)]
        B = mp.matrix(3, 8)
        for i in range(4):
            B[0, 2 * i] = d_x[i]
            B[1, 2 * i + 1] = d_y[i]
            B[2, 2 * i] = d_y[i]
            B[2, 2 * i + 1] = d_x[i]
        return det_j, B

    dxi0, deta0 = mp_shape_derivatives(mp.mpf(0), mp.mpf(0))
    x_xi0 = sum(dxi0[i] * nodes[i][0] for i in range(4))
    y_xi0 = sum(dxi0[i] * nodes[i][1] for i in range(4))
    x_eta0 = sum(deta0[i] * nodes[i][0] for i in range(4))
    y_eta0 = sum(deta0[i] * nodes[i][1] for i in range(4))
    det_j0 = x_xi0 * y_eta0 - x_eta0 * y_xi0
    if det_j0 <= 0:
        raise ValueError(f"Non-positive center Jacobian: {det_j0}")
    t11 = y_eta0 / det_j0
    t12 = -x_eta0 / det_j0
    t21 = -y_xi0 / det_j0
    t22 = x_xi0 / det_j0
    transform = mp.matrix([
        [t11 * t11, t21 * t21, t11 * t21],
        [t12 * t12, t22 * t22, t12 * t22],
        [2 * t11 * t12, 2 * t21 * t22, t11 * t22 + t12 * t21],
    ])

    def enhanced_modes(xi, eta, det_j):
        covariant = mp.matrix([
            [xi, 0, 0, 0, xi * eta],
            [0, eta, 0, 0, -xi * eta],
            [0, 0, xi, eta, xi * xi - eta * eta],
        ])
        return (det_j0 / det_j) * transform * covariant

    root = mp.sqrt(mp.mpf(3) / 5)
    gauss = [-root, mp.mpf(0), root]
    weights = [mp.mpf(5) / 9, mp.mpf(8) / 9, mp.mpf(5) / 9]
    H = mp.matrix(5, 5)
    R = mp.matrix(5, 8)
    for i, xi in enumerate(gauss):
        for j, eta in enumerate(gauss):
            det_j, B = compatible_point(xi, eta)
            G = enhanced_modes(xi, eta, det_j)
            weight = det_j * thickness * weights[i] * weights[j]
            H += G.T * D * G * weight
            R += G.T * D * B * weight

    alpha = -mp.lu_solve(H, R * mp.matrix(displacement))
    xi = mp_value(xi_raw)
    eta = mp_value(eta_raw)
    det_j, B = compatible_point(xi, eta)
    G = enhanced_modes(xi, eta, det_j)
    strain = B * mp.matrix(displacement) + G * alpha
    stress = D * strain
    sx, sy, txy = stress[0], stress[1], stress[2]
    von_mises = mp.sqrt(mp.mpf("0.5") * (sx * sx + sy * sy - sx * sy) + 3 * txy * txy)
    return {
        "determinantJ": det_j,
        "strain": {"ex": strain[0], "ey": strain[1], "gammaXY": strain[2]},
        "stress": {"sx": sx, "sy": sy, "txy": txy, "sz": mp.mpf(0)},
        "vonMises": von_mises,
        "H": H,
    }


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--typescript-jsonl", required=True, type=Path)
    parser.add_argument("--output", required=True, type=Path)
    args = parser.parse_args()
    mp.mp.dps = 80

    cases = {
        case["caseId"]: case
        for case in (
            json.loads(line)
            for line in args.typescript_jsonl.read_text(encoding="utf-8").splitlines()
            if line.strip()
        )
    }
    selected = [
        ("distorted-32x16", "Q498", "stiffness3x3", 0.0, 0.0),
        (
            "distorted-32x16", "Q277", "reporting2x2",
            -1 / math.sqrt(3), -1 / math.sqrt(3),
        ),
    ]
    diagnostics = []
    for case_id, element_id, point_set, xi, eta in selected:
        case = cases[case_id]
        element = next(item for item in case["elements"] if item["id"] == element_id)
        ts_points = element[point_set]
        ts_point = min(
            ts_points,
            key=lambda point: abs(float(point["xi"]) - xi) + abs(float(point["eta"]) - eta),
        )
        nodes_np = np.array([[node["x"], node["y"]] for node in element["nodes"]], dtype=float)
        displacement_np = np.asarray(element["displacement"], dtype=float)
        local = independent_element(nodes_np, case["material"], "plane-stress", displacement_np)
        numpy_state = evaluate_state(
            nodes_np, local["D"], local["detJ0"], local["f0"], local["H"], local["R"],
            displacement_np, case["material"], "plane-stress",
            float(ts_point["xi"]), float(ts_point["eta"]),
        )
        high = high_precision_state(
            element["nodes"], case["material"], element["displacement"],
            ts_point["xi"], ts_point["eta"],
        )
        fields = {
            "sigma_xx": ("stress", "sx", 1.0),
            "sigma_yy": ("stress", "sy", 1.0),
            "tau_xy": ("stress", "txy", 1.0),
            "epsilon_xx": ("strain", "ex", 1e-12),
            "epsilon_yy": ("strain", "ey", 1e-12),
            "gamma_xy": ("strain", "gammaXY", 1e-12),
        }
        comparisons = {}
        for label, (group, component, floor) in fields.items():
            hp = high[group][component]
            ts = mp_value(ts_point[group][component])
            np_value = mp_value(numpy_state[group][component])
            comparisons[label] = {
                "highPrecision": mp.nstr(hp, 45),
                "typescript": mp.nstr(ts, 45),
                "numpyDouble": mp.nstr(np_value, 45),
                "typescriptMinusHighPrecision": mp.nstr(ts - hp, 30),
                "numpyMinusHighPrecision": mp.nstr(np_value - hp, 30),
                "typescriptNormalizedError": mp.nstr(abs(ts - hp) / max(abs(hp), mp_value(floor)), 18),
                "numpyNormalizedError": mp.nstr(abs(np_value - hp) / max(abs(hp), mp_value(floor)), 18),
            }
        diagnostics.append({
            "caseId": case_id,
            "element": element_id,
            "quadrature": point_set,
            "xi": ts_point["xi"],
            "eta": ts_point["eta"],
            "numpyDoubleHConditionNumber": float(np.linalg.cond(local["H"])),
            "fields": comparisons,
        })

    output = {
        "schemaVersion": 1,
        "diagnosticOnly": True,
        "precisionDecimalDigits": mp.mp.dps,
        "acceptanceGateChanged": False,
        "purpose": "Distinguish double-precision operation-order roundoff from a systematic field-recovery discrepancy at the two observed near-zero sigma_yy points.",
        "points": diagnostics,
    }
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(output, indent=2), encoding="utf-8")
    print(json.dumps(output, indent=2))


if __name__ == "__main__":
    main()
