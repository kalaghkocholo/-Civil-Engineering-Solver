#!/usr/bin/env python3
"""Independent global EAS5 quadrature-vs-mesh study; verification-only."""
from __future__ import annotations

import argparse
import json
import math
import warnings
from pathlib import Path

import numpy as np
from numpy.polynomial.legendre import leggauss
from scipy.sparse import coo_matrix
from scipy.sparse.linalg import MatrixRankWarning, spsolve

from verify_eas5_element_reference import (
    compatible_point,
    constitutive,
    center_engineering_transform,
    enhanced_modes,
    evaluate_state,
)

LENGTH = 2.0
HEIGHT = 1.0
THICKNESS = 0.02
YOUNG = 210.0e9
POISSON = 0.3
TIP_LOAD = -39_000.0
MESH_LEVELS = (4, 8, 16, 32, 64)
QUADRATURE_ORDERS = (3, 5, 8, 16, 20)
GATED_QUADRATURE_ORDERS = (3, 5, 8)
QUANTITY_OF_INTERESTS = ("tipDisplacement", "strainEnergy")
MAX_QUADRATURE_TO_MESH_ERROR_RATIO = 0.10


def assess_error_ratio(quadrature_error: float, mesh_refinement_error: float) -> dict:
    values = (quadrature_error, mesh_refinement_error)
    if any(not isinstance(value, (int, float)) or isinstance(value, bool) or not math.isfinite(value)
           for value in values) or quadrature_error < 0 or mesh_refinement_error <= 0:
        return {"status": "NOT_EVALUABLE", "reason": "finite non-negative quadrature error and positive mesh-refinement error are required"}
    ratio = quadrature_error / mesh_refinement_error
    return {
        "quadratureToMeshRefinementErrorRatio": ratio,
        "status": "PASS" if ratio <= MAX_QUADRATURE_TO_MESH_ERROR_RATIO else "FAIL",
    }


def assess_study_gate(comparisons: list[dict], exclusions: list[dict]) -> dict:
    expected = {
        (geometry, nx, order, quantity)
        for geometry in ("affine-regular", "smoothly-distorted")
        for nx in MESH_LEVELS[:-1]
        for order in GATED_QUADRATURE_ORDERS
        for quantity in QUANTITY_OF_INTERESTS
    }
    expected_exclusions = {
        (geometry, MESH_LEVELS[-1], order, quantity, "no-next-refinement-level")
        for geometry in ("affine-regular", "smoothly-distorted")
        for order in GATED_QUADRATURE_ORDERS
        for quantity in QUANTITY_OF_INTERESTS
    }
    comparison_keys = [
        (row.get("geometry"), row.get("nx"), row.get("quadratureOrder"), row.get("quantityOfInterest"))
        for row in comparisons
    ]
    exclusion_keys = [
        (row.get("geometry"), row.get("nx"), row.get("quadratureOrder"),
         row.get("quantityOfInterest"), row.get("reason"))
        for row in exclusions
    ]
    actual = set(comparison_keys)
    actual_exclusions = set(exclusion_keys)
    coverage_ok = (
        len(comparison_keys) == len(expected) and actual == expected
        and len(exclusion_keys) == len(expected_exclusions) and actual_exclusions == expected_exclusions
    )
    failed = [row for row in comparisons if row.get("status") == "FAIL"]
    not_evaluable = [row for row in comparisons if row.get("status") != "PASS"]
    passed = coverage_ok and not failed and not not_evaluable
    return {
        "passed": passed,
        "rule": "quadrature error <= 10% of next-level mesh-refinement difference for the same global QoI",
        "requiredComparisonCount": len(expected),
        "comparisonCount": len(comparisons),
        "failedCount": len(failed),
        "notEvaluableCount": sum(row.get("status") == "NOT_EVALUABLE" for row in comparisons),
        "missingRequiredComparisons": sorted(map(str, expected - actual)),
        "unexpectedComparisons": sorted(map(str, actual - expected)),
        "requiredExclusionCount": len(expected_exclusions),
        "exclusionCount": len(exclusions),
        "exclusions": exclusions,
        "coveragePassed": coverage_ok,
        "comparisons": comparisons,
    }


def build_mesh(nx: int, distorted: bool):
    ny = nx // 2
    nodes = []
    for j in range(ny + 1):
        for i in range(nx + 1):
            x0 = LENGTH * i / nx
            y0 = HEIGHT * j / ny
            envelope = math.sin(math.pi * x0 / LENGTH) * math.sin(math.pi * y0 / HEIGHT)
            nodes.append((
                x0 + (0.06 * envelope if distorted else 0.0),
                y0 + (0.04 * envelope if distorted else 0.0),
            ))
    elements = []
    for j in range(ny):
        for i in range(nx):
            n0 = j * (nx + 1) + i
            elements.append((n0, n0 + 1, n0 + nx + 2, n0 + nx + 1))
    return np.asarray(nodes, dtype=float), elements, ny


def element_stiffness(nodes: np.ndarray, d: np.ndarray, order: int):
    det0, f0 = center_engineering_transform(nodes)
    h = np.zeros((5, 5), dtype=float)
    r = np.zeros((5, 8), dtype=float)
    kuu = np.zeros((8, 8), dtype=float)
    points, weights = leggauss(order)
    for xi, wx in zip(points, weights):
        for eta, wy in zip(points, weights):
            det_j, b = compatible_point(nodes, float(xi), float(eta))
            g = enhanced_modes(float(xi), float(eta), det_j, det0, f0)
            scale = det_j * THICKNESS * float(wx * wy)
            kuu += (b.T @ d @ b) * scale
            r += (g.T @ d @ b) * scale
            h += (g.T @ d @ g) * scale
    if not np.all(np.isfinite(h)) or np.min(np.linalg.eigvalsh(0.5 * (h + h.T))) <= 0:
        raise ValueError("EAS5 internal H matrix is not finite positive definite.")
    raw = kuu - r.T @ np.linalg.solve(h, r)
    k = 0.5 * (raw + raw.T)
    return k, (det0, f0, h, r)


def solve_mesh(nx: int, distorted: bool, order: int):
    nodes, elements, ny = build_mesh(nx, distorted)
    d = constitutive({"E": YOUNG, "nu": POISSON, "thickness": THICKNESS}, "plane-stress")
    total_dofs = 2 * len(nodes)
    rows, cols, values = [], [], []
    element_data = []
    for connectivity in elements:
        enodes = nodes[np.asarray(connectivity)]
        ke, internal = element_stiffness(enodes, d, order)
        dofs = np.asarray([dof for node in connectivity for dof in (2 * node, 2 * node + 1)], dtype=int)
        rr, cc = np.meshgrid(dofs, dofs, indexing="ij")
        rows.extend(rr.ravel().tolist())
        cols.extend(cc.ravel().tolist())
        values.extend(ke.ravel().tolist())
        element_data.append((connectivity, enodes, dofs, internal))
    stiffness = coo_matrix((values, (rows, cols)), shape=(total_dofs, total_dofs)).tocsr()
    load = np.zeros(total_dofs, dtype=float)
    segment_load = TIP_LOAD / ny
    for j in range(ny + 1):
        node = j * (nx + 1) + nx
        load[2 * node + 1] += segment_load * (0.5 if j in (0, ny) else 1.0)
    fixed = np.asarray([2 * (j * (nx + 1)) + offset
                        for j in range(ny + 1) for offset in (0, 1)], dtype=int)
    free_mask = np.ones(total_dofs, dtype=bool)
    free_mask[fixed] = False
    free = np.flatnonzero(free_mask)
    with warnings.catch_warnings():
        warnings.simplefilter("error", MatrixRankWarning)
        displacement = np.zeros(total_dofs, dtype=float)
        displacement[free] = spsolve(stiffness[free][:, free].tocsc(), load[free])
    if not np.all(np.isfinite(displacement)):
        raise ValueError(f"Non-finite displacement for {nx}x{ny}, order {order}.")
    internal_force = stiffness @ displacement
    reactions = internal_force - load
    tip_node = (ny // 2) * (nx + 1) + nx
    tip_uy = float(displacement[2 * tip_node + 1])
    energy = 0.5 * float(displacement @ load)
    free_residual = float(np.linalg.norm(internal_force[free] - load[free]) /
                          max(np.linalg.norm(load[free]), 1.0))
    total_fx = float(np.sum(load[0::2]) + np.sum(reactions[0::2]))
    total_fy = float(np.sum(load[1::2]) + np.sum(reactions[1::2]))
    total_moment = 0.0
    for index, (x, y) in enumerate(nodes):
        total_moment += x * (load[2 * index + 1] + reactions[2 * index + 1]) \
                        - y * (load[2 * index] + reactions[2 * index])
    force_residual = math.hypot(total_fx, total_fy) / max(float(np.sum(np.abs(load))), 1.0)
    moment_residual = abs(total_moment) / max(2.0 * float(np.sum(np.abs(load))), 1.0)

    field_values = []
    for connectivity, enodes, dofs, internal in element_data:
        det0, f0, h, r = internal
        local_u = displacement[dofs]
        alpha = -np.linalg.solve(h, r @ local_u)
        samples = []
        a = 1.0 / math.sqrt(3.0)
        for xi in (-a, a):
            for eta in (-a, a):
                state = evaluate_state(enodes, d, det0, f0, h, r, local_u,
                                       {"E": YOUNG, "nu": POISSON, "thickness": THICKNESS},
                                       "plane-stress", xi, eta)
                samples.append([
                    state["strain"]["ex"], state["strain"]["ey"], state["strain"]["gammaXY"],
                    state["stress"]["sx"], state["stress"]["sy"], state["stress"]["txy"],
                ])
        field_values.append(samples)
    return {
        "nx": nx, "ny": ny, "distorted": distorted, "quadratureOrder": order,
        "tipMidUy_m": tip_uy, "strainEnergy_J": energy,
        "freeDofResidual": free_residual, "forceBalanceRelative": force_residual,
        "momentBalanceRelative": moment_residual,
        "field2x2": np.asarray(field_values, dtype=float),
    }


def relative_error(a: float, b: float) -> float:
    return abs(a - b) / max(abs(b), np.finfo(float).tiny)


def field_relative_error(actual: np.ndarray, reference: np.ndarray):
    errors = []
    for component in range(actual.shape[-1]):
        a = actual[..., component].ravel()
        b = reference[..., component].ravel()
        errors.append(float(np.linalg.norm(a - b) / max(np.linalg.norm(b), np.finfo(float).tiny)))
    return errors


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--output", default="artifacts/eas5-mesh-quadrature-study.json")
    args = parser.parse_args()
    all_results = []
    gate_comparisons = []
    gate_exclusions = []
    for distorted in (False, True):
        runs = {}
        for nx in MESH_LEVELS:
            runs[nx] = {}
            for order in QUADRATURE_ORDERS:
                result = solve_mesh(nx, distorted, order)
                runs[nx][order] = result
        # Order-20 is the reference candidate; order-16 is an independent convergence check.
        summaries = []
        for nx in MESH_LEVELS:
            ref = runs[nx][20]
            check16 = runs[nx][16]
            summaries.append({
                "nx": nx, "ny": nx // 2,
                "referenceOrder": 20,
                "order16Vs20": {
                    "tipDisplacementRelative": relative_error(check16["tipMidUy_m"], ref["tipMidUy_m"]),
                    "strainEnergyRelative": relative_error(check16["strainEnergy_J"], ref["strainEnergy_J"]),
                },
                "quadrature": [{
                    "order": order,
                    "tipDisplacementRelativeToOrder20": relative_error(runs[nx][order]["tipMidUy_m"], ref["tipMidUy_m"]),
                    "strainEnergyRelativeToOrder20": relative_error(runs[nx][order]["strainEnergy_J"], ref["strainEnergy_J"]),
                    "fieldL2RelativeByComponentToOrder20": field_relative_error(
                        runs[nx][order]["field2x2"], ref["field2x2"]
                    ),
                    "freeDofResidual": runs[nx][order]["freeDofResidual"],
                    "forceBalanceRelative": runs[nx][order]["forceBalanceRelative"],
                    "momentBalanceRelative": runs[nx][order]["momentBalanceRelative"],
                } for order in (3, 5, 8)],
            })
        # Compare quadrature error to the observed mesh-refinement difference in the same QoI.
        for index, item in enumerate(summaries[:-1]):
            nx = item["nx"]
            finer_nx = summaries[index + 1]["nx"]
            mesh_tip = abs(runs[nx][20]["tipMidUy_m"] - runs[finer_nx][20]["tipMidUy_m"])
            mesh_energy = abs(runs[nx][20]["strainEnergy_J"] - runs[finer_nx][20]["strainEnergy_J"])
            item["meshRefinementDifferenceToNextLevel"] = {
                "nextNx": finer_nx,
                "tipDisplacementAbsolute": mesh_tip,
                "strainEnergyAbsolute": mesh_energy,
            }
            for q in item["quadrature"]:
                q["gateResults"] = {}
                for quantity, qoi_key, mesh_error in (
                    ("tipDisplacement", "tipMidUy_m", mesh_tip),
                    ("strainEnergy", "strainEnergy_J", mesh_energy),
                ):
                    quadrature_error = abs(
                        runs[nx][q["order"]][qoi_key] - runs[nx][20][qoi_key]
                    )
                    gate_result = assess_error_ratio(quadrature_error, mesh_error)
                    q["gateResults"][quantity] = {
                        "quadratureErrorAbsolute": quadrature_error,
                        "meshRefinementErrorAbsolute": mesh_error,
                        **gate_result,
                    }
                    gate_comparisons.append({
                        "geometry": "smoothly-distorted" if distorted else "affine-regular",
                        "nx": nx, "quadratureOrder": q["order"],
                        "quantityOfInterest": quantity,
                        "quadratureErrorAbsolute": quadrature_error,
                        "meshRefinementErrorAbsolute": mesh_error,
                        **gate_result,
                    })
                q["tipQuadratureToMeshErrorRatio"] = q["gateResults"]["tipDisplacement"].get(
                    "quadratureToMeshRefinementErrorRatio"
                )
                q["energyQuadratureToMeshErrorRatio"] = q["gateResults"]["strainEnergy"].get(
                    "quadratureToMeshRefinementErrorRatio"
                )
                q["tipQuadratureWithin10PercentOfMeshError"] = q["gateResults"]["tipDisplacement"]["status"] == "PASS"
                q["energyQuadratureWithin10PercentOfMeshError"] = q["gateResults"]["strainEnergy"]["status"] == "PASS"
        finest = summaries[-1]
        for q in finest["quadrature"]:
            for quantity in QUANTITY_OF_INTERESTS:
                gate_exclusions.append({
                    "geometry": "smoothly-distorted" if distorted else "affine-regular",
                    "nx": MESH_LEVELS[-1], "quadratureOrder": q["order"],
                    "quantityOfInterest": quantity,
                    "reason": "no-next-refinement-level",
                })
        all_results.append({
            "geometry": "smoothly-distorted" if distorted else "affine-regular",
            "meshLevels": summaries,
            "finestMeshHasNoNextLevelForMeshErrorRatio": True,
        })
    gate = assess_study_gate(gate_comparisons, gate_exclusions)
    payload = {
        "schemaVersion": 1,
        "study": "EAS5 global quadrature versus mesh refinement",
        "scope": "verification-only linear-elastic plane-stress cantilever; no production changes",
        "model": {
            "length_m": LENGTH, "height_m": HEIGHT, "thickness_m": THICKNESS,
            "E_Pa": YOUNG, "nu": POISSON, "totalTipLoad_N": TIP_LOAD,
            "distortion": "x+=0.06*sin(pi*x/L)*sin(pi*y/H); y+=0.04*sin(pi*x/L)*sin(pi*y/H)",
        },
        "meshLevelsNxNy": [[nx, nx // 2] for nx in MESH_LEVELS],
        "quadratureOrders": list(QUADRATURE_ORDERS),
        "predeclaredRule": "quadrature error <= 10% of next-level mesh-refinement difference for the same global QoI",
        "referenceCaveat": "Order 20 is checked against order 16 for tip displacement and energy at every mesh; this is a numerical convergence check, not an analytical solution.",
        "quadratureMeshGate": gate,
        "results": all_results,
    }
    output = Path(args.output)
    output.parent.mkdir(parents=True, exist_ok=True)
    output.write_text(json.dumps(payload, indent=2, allow_nan=False) + "\n", encoding="utf-8")
    print(json.dumps({
        "output": str(output),
        "geometries": len(all_results),
        "meshLevelsPerGeometry": len(MESH_LEVELS),
        "quadratureOrders": list(QUADRATURE_ORDERS),
        "quadratureMeshGate": gate,
        "maximumOrder16Vs20Tip": max(
            level["order16Vs20"]["tipDisplacementRelative"]
            for result in all_results for level in result["meshLevels"]
        ),
        "maximumOrder16Vs20Energy": max(
            level["order16Vs20"]["strainEnergyRelative"]
            for result in all_results for level in result["meshLevels"]
        ),
        "quadratureMeshGateIsEnforced": True,
        "gateScopeIsVerificationOnly": True,
    }, indent=2))
    if not gate["passed"]:
        raise SystemExit(1)


if __name__ == "__main__":
    main()
