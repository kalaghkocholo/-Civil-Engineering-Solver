#!/usr/bin/env python3
"""Independent NumPy solve and recovery for the distorted four-element Q4 EAS5 patch.

The element formulation is re-evaluated by verify_eas5_element_reference.py;
this script independently assembles the global system, applies the supports and
loads, solves the free DOFs, and compares displacements, reactions, energy and
Gauss-point fields with the TypeScript reference export.
"""
from __future__ import annotations

import argparse
import json
import math
from pathlib import Path
import sys

import numpy as np

from verify_eas5_element_reference import (
    compatible_point,
    evaluate_state,
    independent_element,
)


def relative_vector_error(actual, expected, floor: float = 1e-12) -> float:
    a = np.asarray(actual, dtype=float)
    b = np.asarray(expected, dtype=float)
    return float(np.linalg.norm(a - b) / max(float(np.linalg.norm(b)), floor))


def relative_scalar_error(actual: float, expected: float, floor: float = 1e-12) -> float:
    return abs(float(actual) - float(expected)) / max(abs(float(expected)), floor)


def evaluate_case(case: dict) -> dict:
    nodes = case["nodes"]
    nodes_by_id = {node["id"]: node for node in nodes}
    node_index = {node["id"]: index for index, node in enumerate(nodes)}
    total_dofs = 2 * len(nodes)
    material = case["material"]
    formulation = case["formulation"]
    global_k = np.zeros((total_dofs, total_dofs), dtype=float)
    element_data = []
    min_det_j = math.inf

    for element in case["elements"]:
        element_nodes = np.asarray(
            [[nodes_by_id[node_id]["x"], nodes_by_id[node_id]["y"]] for node_id in element["nodeIds"]],
            dtype=float,
        )
        reference = independent_element(
            element_nodes, material, formulation, np.zeros(8, dtype=float)
        )
        dof_map = []
        for node_id in element["nodeIds"]:
            index = node_index[node_id]
            dof_map.extend((2 * index, 2 * index + 1))
        for row in range(8):
            for column in range(8):
                global_k[dof_map[row], dof_map[column]] += reference["K"][row, column]
        for xi in (-1 / math.sqrt(3), 1 / math.sqrt(3)):
            for eta in (-1 / math.sqrt(3), 1 / math.sqrt(3)):
                det_j, _ = compatible_point(element_nodes, xi, eta)
                min_det_j = min(min_det_j, det_j)
        element_data.append((element, element_nodes, reference, dof_map))

    fixed = np.asarray(case["fixedDofs"], dtype=int)
    free = np.asarray(case["freeDofs"], dtype=int)
    load = np.asarray(case["loadVector"], dtype=float)
    u_free = np.linalg.solve(global_k[np.ix_(free, free)], load[free])
    displacement = np.zeros(total_dofs, dtype=float)
    displacement[free] = u_free
    internal_force = global_k @ displacement
    reactions = internal_force - load
    energy = 0.5 * float(displacement @ internal_force)

    gauss_errors = []
    reference_gauss = []
    strain_values = []
    for element, element_nodes, reference, dof_map in element_data:
        local_u = displacement[dof_map]
        ts_element = next(item for item in case["gaussStates"] if item["id"] == element["id"])
        for ts_state in ts_element["gaussStates"]:
            ref_state = evaluate_state(
                element_nodes, reference["D"], reference["detJ0"], reference["f0"],
                reference["H"], reference["R"], local_u, material, formulation,
                float(ts_state["xi"]), float(ts_state["eta"]),
            )
            state_errors = []
            for group, fields in (
                ("strain", ("ex", "ey", "gammaXY")),
                ("stress", ("sx", "sy", "txy", "sz")),
            ):
                for field in fields:
                    floor = 1e-12 if group == "strain" else 1.0
                    state_errors.append(relative_scalar_error(
                        ts_state[group][field], ref_state[group][field], floor
                    ))
            state_errors.append(relative_scalar_error(ts_state["vonMises"], ref_state["vonMises"], 1.0))
            gauss_errors.append(max(state_errors))
            reference_gauss.append(ref_state)
            strain_values.append(ref_state["strain"])

    ts_global_k_error = relative_vector_error(
        np.asarray(case["globalStiffness"]).ravel(), global_k.ravel(), 1.0
    )
    displacement_error = relative_vector_error(case["displacement"], displacement, 1e-12)
    reaction_error = relative_vector_error(case["reactions"], reactions, 1e-8)
    energy_error = relative_scalar_error(case["energy"], energy, 1e-12)
    free_residual = relative_vector_error(internal_force[free], load[free], 1e-8)
    free_reaction = float(np.linalg.norm(reactions[free]) / max(float(np.linalg.norm(load[free])), 1.0))

    support_reaction = reactions[fixed]
    sum_fx = float(np.sum(load[0::2]) + np.sum(reactions[0::2]))
    sum_fy = float(np.sum(load[1::2]) + np.sum(reactions[1::2]))
    load_moment = 0.0
    reaction_moment = 0.0
    for index, node in enumerate(nodes):
        load_moment += float(node["x"]) * load[2 * index + 1] - float(node["y"]) * load[2 * index]
        reaction_moment += (
            float(node["x"]) * reactions[2 * index + 1]
            - float(node["y"]) * reactions[2 * index]
        )
    force_scale = max(float(np.sum(np.abs(load))), 1.0)
    moment_scale = max(force_scale * 2.0, 1.0)
    force_balance = math.hypot(sum_fx, sum_fy) / force_scale
    moment_balance = abs(load_moment + reaction_moment) / moment_scale
    energy_work_error = relative_scalar_error(
        energy, 0.5 * float(displacement @ load), 1e-12
    )
    ex_values = [item["ex"] for item in strain_values]
    ey_values = [item["ey"] for item in strain_values]
    ex_range = max(ex_values) - min(ex_values)
    ey_range = max(ey_values) - min(ey_values)

    checks = {
        "globalStiffnessAssembly": ts_global_k_error <= 1e-10,
        "freeDisplacements": displacement_error <= 1e-9,
        "supportReactions": reaction_error <= 1e-9,
        "freeDofEquilibrium": free_residual <= 1e-10 and free_reaction <= 1e-10,
        "strainEnergy": energy_error <= 1e-9 and energy_work_error <= 1e-10,
        "gaussPointStressStrain": max(gauss_errors, default=math.inf) <= 1e-8,
        "positiveJacobians": min_det_j > 0.0,
        "globalForceBalance": force_balance <= 1e-10,
        "globalMomentBalance": moment_balance <= 1e-10,
        "nonAffineResponse": ex_range > 1e-8 and ey_range > 1e-8,
        "fixedDisplacements": bool(np.all(displacement[fixed] == 0.0)),
    }
    checks = {key: bool(value) for key, value in checks.items()}
    return {
        "formulation": formulation,
        "errors": {
            "globalStiffness": ts_global_k_error,
            "displacement": displacement_error,
            "reaction": reaction_error,
            "energy": energy_error,
            "gaussPointFields": max(gauss_errors, default=math.inf),
        },
        "equilibrium": {
            "freeDofResidual": free_residual,
            "freeReactionNorm": free_reaction,
            "forceBalanceRelative": force_balance,
            "momentBalanceRelative": moment_balance,
            "supportReaction": support_reaction.tolist(),
        },
        "energy": {
            "typescript": float(case["energy"]),
            "independent": energy,
            "workIdentityRelativeDifference": energy_work_error,
        },
        "mesh": {"minimumGaussJacobian": min_det_j},
        "nonAffineStrainRange": {"ex": ex_range, "ey": ey_range},
        "checks": checks,
        "passed": all(checks.values()),
    }


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--typescript-json", required=True, type=Path)
    parser.add_argument("--output", required=True, type=Path)
    args = parser.parse_args()
    cases = [
        json.loads(line)
        for line in args.typescript_json.read_text(encoding="utf-8").splitlines()
        if line.strip()
    ]
    results = [evaluate_case(case) for case in cases]
    summary = {
        "schemaVersion": 1,
        "reference": "independent NumPy EAS5 element assembly and constrained global solve",
        "caseCount": len(results),
        "passed": len(results) == 2 and all(result["passed"] for result in results),
        "cases": results,
    }
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(summary, indent=2), encoding="utf-8")
    print(json.dumps({
        "passed": summary["passed"],
        "caseCount": summary["caseCount"],
        "cases": [{
            "formulation": result["formulation"],
            "errors": result["errors"],
            "equilibrium": result["equilibrium"],
            "energy": result["energy"],
            "nonAffineStrainRange": result["nonAffineStrainRange"],
            "checks": result["checks"],
        } for result in results],
    }, indent=2))
    if not summary["passed"]:
        sys.exit(1)


if __name__ == "__main__":
    main()
