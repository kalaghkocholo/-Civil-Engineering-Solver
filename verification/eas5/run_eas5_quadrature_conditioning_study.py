#!/usr/bin/env python3
"""Independent, non-production EAS5 quadrature/conditioning study.

Reconstructs the Simo-Rifai five-mode element equations independently of the
TypeScript implementation. This is a screening study, not a production solver
or a substitute for mesh-refinement error estimation.
"""
from __future__ import annotations

import argparse
import json
import math
from pathlib import Path

import numpy as np
from numpy.polynomial.legendre import leggauss

E = 210.0e9
THICKNESS = 0.02
U_TEST = np.array([1.2e-4, -3e-5, 4e-5, 8e-5, -6e-5, 1.1e-4, 2e-5, -7e-5])


def constitutive(nu: float, formulation: str) -> np.ndarray:
    if formulation == "plane-stress":
        c = E / (1.0 - nu * nu)
        return c * np.array([[1, nu, 0], [nu, 1, 0], [0, 0, (1 - nu) / 2]])
    c = E / ((1 + nu) * (1 - 2 * nu))
    return c * np.array([[1 - nu, nu, 0], [nu, 1 - nu, 0], [0, 0, (1 - 2 * nu) / 2]])


def shape_derivatives(xi: float, eta: float):
    return (np.array([-(1-eta), (1-eta), (1+eta), -(1+eta)]) / 4,
            np.array([-(1-xi), -(1+xi), (1+xi), (1-xi)]) / 4)


def jacobian(nodes: np.ndarray, xi: float, eta: float):
    dxi, deta = shape_derivatives(xi, eta)
    x_xi, y_xi = dxi @ nodes[:, 0], dxi @ nodes[:, 1]
    x_eta, y_eta = deta @ nodes[:, 0], deta @ nodes[:, 1]
    J = np.array([[x_xi, x_eta], [y_xi, y_eta]])
    return J, float(np.linalg.det(J))


def compatible_B(nodes: np.ndarray, xi: float, eta: float):
    dxi, deta = shape_derivatives(xi, eta)
    J, det = jacobian(nodes, xi, eta)
    if not np.isfinite(det) or det <= 0:
        raise ValueError(f"invalid Jacobian det={det} at ({xi},{eta})")
    natural = np.vstack([dxi, deta])
    physical = np.linalg.solve(J.T, natural)
    B = np.zeros((3, 8))
    for i in range(4):
        B[0, 2*i] = physical[0, i]
        B[1, 2*i+1] = physical[1, i]
        B[2, 2*i] = physical[1, i]
        B[2, 2*i+1] = physical[0, i]
    return B, det


def enhanced_transform(nodes: np.ndarray):
    J0, det0 = jacobian(nodes, 0.0, 0.0)
    if det0 <= 0:
        raise ValueError("non-positive center Jacobian")
    # T = J0^{-T}; engineering-strain Voigt map from natural to Cartesian.
    invT = np.linalg.inv(J0).T
    a, b = invT[0, 0], invT[0, 1]
    c, d = invT[1, 0], invT[1, 1]
    transform = np.array([
        [a*a, c*c, a*c],
        [b*b, d*d, b*d],
        [2*a*b, 2*c*d, a*d+b*c]
    ])
    return det0, transform


def enhanced_G(nodes: np.ndarray, xi: float, eta: float):
    det0, transform = enhanced_transform(nodes)
    _, det = jacobian(nodes, xi, eta)
    modes = np.array([
        [xi, 0, 0, 0, xi*eta],
        [0, eta, 0, 0, -xi*eta],
        [0, 0, xi, eta, xi*xi-eta*eta]
    ], dtype=float)
    return (det0 / det) * transform @ modes


def quadrature(order: int):
    x, w = leggauss(order)
    return [(float(xi), float(eta), float(wx*wy))
            for xi, wx in zip(x, w) for eta, wy in zip(x, w)]


def integrate(nodes: np.ndarray, nu: float, formulation: str, order: int):
    D = constitutive(nu, formulation)
    Kuu = np.zeros((8, 8)); H = np.zeros((5, 5)); R = np.zeros((5, 8))
    for xi, eta, weight in quadrature(order):
        B, det = compatible_B(nodes, xi, eta)
        G = enhanced_G(nodes, xi, eta)
        scale = det * THICKNESS * weight
        Kuu += B.T @ D @ B * scale
        H += G.T @ D @ G * scale
        R += G.T @ D @ B * scale
    alpha = np.linalg.solve(H, -R @ U_TEST)
    Ke = Kuu - R.T @ np.linalg.solve(H, R)
    strain_energy = 0.5 * float(U_TEST @ Ke @ U_TEST)
    internal_force = Ke @ U_TEST
    residual = H @ alpha + R @ U_TEST
    # Compare recovered stress at identical parent-space points for every rule.
    report_points = [-1.0 / math.sqrt(3.0), 1.0 / math.sqrt(3.0)]
    stress_samples = []
    for xi in report_points:
        for eta in report_points:
            B, _ = compatible_B(nodes, xi, eta)
            G = enhanced_G(nodes, xi, eta)
            stress_samples.append(D @ (B @ U_TEST + G @ alpha))
    stress_samples = np.asarray(stress_samples)
    eta_back = np.linalg.norm(residual) / (
        np.linalg.norm(H, 2) * np.linalg.norm(alpha) + np.linalg.norm(R @ U_TEST)
    )
    eig = np.linalg.eigvalsh(0.5*(H+H.T))
    pivot_ratio = float(np.min(np.linalg.cholesky(H).diagonal())**2 / np.max(np.abs(H)))
    return {
        "Kuu": Kuu, "H": H, "R": R, "Ke": Ke, "alpha": alpha,
        "energy": strain_energy, "internal_force": internal_force,
        "stress_samples_2x2": stress_samples,
        "condition_H_2": float(np.linalg.cond(H, 2)),
        "min_eigenvalue_H": float(eig[0]),
        "pivot_ratio": pivot_ratio,
        "backward_residual": float(eta_back),
        "condition_residual_product": float(np.linalg.cond(H, 2) * eta_back),
    }


def relnorm(a, b):
    return float(np.linalg.norm(a-b) / max(np.linalg.norm(b), np.finfo(float).tiny))


def geometry_quality(nodes: np.ndarray):
    dets = [jacobian(nodes, xi, eta)[1] for xi in (-1, 1) for eta in (-1, 1)]
    edges = [np.linalg.norm(nodes[(i+1)%4]-nodes[i]) for i in range(4)]
    aspect = max(edges) / min(edges)
    # Convexity is checked from consistently positive consecutive edge crosses.
    crosses = []
    for i in range(4):
        e1 = nodes[(i+1)%4] - nodes[i]
        e2 = nodes[(i+2)%4] - nodes[(i+1)%4]
        crosses.append(float(np.cross(e1, e2)))
    convex = min(crosses) > 0
    # Skewness convention here is max |cos(corner angle)|; 0 is square-like,
    # values near 1 indicate a nearly collinear corner.
    cosines = []
    for i in range(4):
        v1 = nodes[(i-1)%4] - nodes[i]
        v2 = nodes[(i+1)%4] - nodes[i]
        cosines.append(float(np.clip(np.dot(v1, v2)/(np.linalg.norm(v1)*np.linalg.norm(v2)), -1, 1)))
    skew = max(abs(value) for value in cosines)
    # Scaled Jacobian at corners; for 2D use det / (||col1|| ||col2||).
    scaled = []
    for xi in (-1, 1):
        for eta in (-1, 1):
            J, det = jacobian(nodes, xi, eta)
            scaled.append(det / (np.linalg.norm(J[:, 0])*np.linalg.norm(J[:, 1])))
    return {"corner_detJ_min": min(dets), "aspect_ratio": float(aspect),
            "skewness": float(skew), "scaled_jacobian_min": float(min(scaled)),
            "convex": bool(convex),
            "convex_positive_jacobian": bool(convex and min(dets) > 0)}


def fixtures():
    return [
        ("A-affine-rectangle", "A-affine",
         [[0,0],[2,0],[2,1],[0,1]]),
        ("B-smooth-skew", "B-smoothly-distorted",
         [[0,0],[2,0.12],[2.12,1.08],[0.02,1]]),
        ("C-severe-convex", "C-severely-distorted",
         [[0,0],[4,0],[2,0.49],[-0.2,1]]),
    ]


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--output", default="artifacts/eas5-quadrature-conditioning.json")
    args = parser.parse_args()
    orders = [3, 5, 8, 16, 20, 24, 32]
    results = []
    for case_id, group, coords in fixtures():
        nodes = np.asarray(coords, dtype=float)
        quality = geometry_quality(nodes)
        if not quality["convex_positive_jacobian"]:
            raise ValueError(f"{case_id} is not valid convex positive-J geometry")
        for formulation, nu in [
            ("plane-stress", 0.3), ("plane-strain", 0.3),
            ("plane-strain-near-incompressible", 0.499)
        ]:
            base_form = "plane-strain" if formulation.startswith("plane-strain") else formulation
            rows = {}
            for order in orders:
                value = integrate(nodes, nu, base_form, order)
                rows[str(order)] = value
            ref16_20 = max(
                relnorm(rows["16"]["Ke"], rows["20"]["Ke"]),
                abs(rows["16"]["energy"]-rows["20"]["energy"]) /
                max(abs(rows["20"]["energy"]), np.finfo(float).tiny)
            )
            reference_order = 20
            reference_converged = ref16_20 <= 1e-10
            d20_24 = None
            d24_32 = None
            if not reference_converged:
                d20_24 = max(
                    relnorm(rows["20"]["Ke"], rows["24"]["Ke"]),
                    abs(rows["20"]["energy"]-rows["24"]["energy"]) /
                    max(abs(rows["24"]["energy"]), np.finfo(float).tiny)
                )
                d24_32 = max(
                    relnorm(rows["24"]["Ke"], rows["32"]["Ke"]),
                    abs(rows["24"]["energy"]-rows["32"]["energy"]) /
                    max(abs(rows["32"]["energy"]), np.finfo(float).tiny)
                )
                reference_order = 32
                reference_converged = max(d20_24, d24_32) <= 1e-10
            reference = rows[str(reference_order)]
            summaries = []
            for order in orders:
                item = rows[str(order)]
                product = item["condition_residual_product"]
                if product <= 1e-8 and item["min_eigenvalue_H"] > 0:
                    status = "NUMERICAL_SCREEN_PASS"
                elif product <= 1e-6 and item["min_eigenvalue_H"] > 0:
                    status = "WARNING"
                else:
                    status = "STOP_SAMPLE"
                summaries.append({
                    "order": order,
                    "relative_Kuu_error_to_reference": relnorm(item["Kuu"], reference["Kuu"]),
                    "relative_R_error_to_reference": relnorm(item["R"], reference["R"]),
                    "relative_H_error_to_reference": relnorm(item["H"], reference["H"]),
                    "relative_Ke_error_to_reference": relnorm(item["Ke"], reference["Ke"]),
                    "relative_energy_error_to_reference": abs(item["energy"]-reference["energy"]) /
                        max(abs(reference["energy"]), np.finfo(float).tiny),
                    "relative_internal_force_error_to_reference": relnorm(item["internal_force"], reference["internal_force"]),
                    "relative_alpha_error_to_reference": relnorm(item["alpha"], reference["alpha"]),
                    "relative_stress_error_to_reference_at_common_2x2_points": relnorm(
                        item["stress_samples_2x2"], reference["stress_samples_2x2"]
                    ),
                    "condition_H_2": item["condition_H_2"],
                    "pivot_ratio": item["pivot_ratio"],
                    "backward_residual": item["backward_residual"],
                    "condition_residual_product": product,
                    "screen": status
                })
            results.append({
                "case_id": case_id, "geometry_group": group, "formulation": formulation,
                "nu": nu, "geometry_quality": quality,
                "reference_order": reference_order,
                "reference_converged": reference_converged,
                "reference_16_vs_20_max_relative_difference": ref16_20,
                "reference_20_vs_24_max_relative_difference": d20_24,
                "reference_24_vs_32_max_relative_difference": d24_32,
                "quadrature_results": summaries
            })
    payload = {
        "schema_version": 1,
        "study": "independent-eas5-quadrature-conditioning",
        "scope": "non-production element-level screening; not mesh-error qualification",
        "orders": orders,
        "material": {"E_Pa": E, "thickness_m": THICKNESS},
        "predeclared_screens": {
            "reference_relative_tolerance": 1e-10,
            "condition_times_backward_residual_pass": 1e-8,
            "condition_times_backward_residual_warning": 1e-6,
            "quadrature_vs_mesh_error_rule": "not evaluated in this element-only study"
        },
        "results": results
    }
    output = Path(args.output)
    output.parent.mkdir(parents=True, exist_ok=True)
    output.write_text(json.dumps(payload, indent=2, allow_nan=False) + "\n", encoding="utf-8")
    print(json.dumps({"output": str(output), "cases": len(results),
                      "reference_converged": sum(r["reference_converged"] for r in results),
                      "total": len(results)}, indent=2))


if __name__ == "__main__":
    main()
