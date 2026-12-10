#!/usr/bin/env python3
"""Independent NumPy assembly check for a distorted four-element Q4 EAS5 patch.

The element formulation is independently evaluated by verify_eas5_element_reference.py.
This script assembles its local matrices globally and compares them with the
TypeScript element and patch outputs. It is verification-only.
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
    constitutive,
    evaluate_state,
    gauss_rule,
    independent_element,
    relative_matrix_error,
)


def relative_scalar_error(actual: float, expected: float, floor: float = 1.0) -> float:
    return abs(float(actual) - float(expected)) / max(abs(float(expected)), floor)


def state_relative_error(ts_state: dict, reference: dict) -> float:
    errors = []
    for group, fields in (
        ("strain", ("ex", "ey", "gammaXY")),
        ("stress", ("sx", "sy", "txy", "sz")),
    ):
        for field in fields:
            floor = 1e-12 if group == "strain" else 1.0
            errors.append(relative_scalar_error(ts_state[group][field], reference[group][field], floor))
    errors.append(relative_scalar_error(ts_state["vonMises"], reference["vonMises"], 1.0))
    return max(errors, default=0.0)


def evaluate_patch(case: dict) -> dict:
    nodes_by_id = {node["id"]: node for node in case["nodes"]}
    nodes_all = case["nodes"]
    node_index = {node["id"]: index for index, node in enumerate(nodes_all)}
    global_displacement = np.asarray(case["globalDisplacement"], dtype=float)
    total_dofs = global_displacement.size
    global_stiffness = np.zeros((total_dofs, total_dofs), dtype=float)
    material = case["material"]
    formulation = case["formulation"]
    d = constitutive(material, formulation)

    local_results = []
    total_area = 0.0
    min_det_j = math.inf
    local_energy_sum = 0.0
    for element in case["elements"]:
        element_nodes = np.asarray(
            [[nodes_by_id[node_id]["x"], nodes_by_id[node_id]["y"]] for node_id in element["nodeIds"]],
            dtype=float,
        )
        local_u = np.asarray(element["localDisplacement"], dtype=float)
        reference = independent_element(element_nodes, material, formulation, local_u)
        local_dof_map = []
        for node_id in element["nodeIds"]:
            index = node_index[node_id]
            local_dof_map.extend((2 * index, 2 * index + 1))
        for row in range(8):
            for column in range(8):
                global_stiffness[local_dof_map[row], local_dof_map[column]] += reference["K"][row, column]

        matrix_error = relative_matrix_error(element["stiffness"], reference["K"])
        reference_force = reference["K"] @ local_u
        force_error = relative_matrix_error(element["internalForce"], reference_force)
        reference_energy = 0.5 * float(local_u @ reference["K"] @ local_u)
        energy_error = relative_scalar_error(element["energy"], reference_energy, 1.0)

        reporting_errors = []
        for ts_state in element["reportingSamples2x2"]:
            ref_state = evaluate_state(
                element_nodes, reference["D"], reference["detJ0"], reference["f0"],
                reference["H"], reference["R"], local_u, material, formulation,
                float(ts_state["xi"]), float(ts_state["eta"]),
            )
            reporting_errors.append(state_relative_error(ts_state, ref_state))
        stiffness_errors = []
        for ts_state in element["stiffnessSamples3x3"]:
            ref_state = evaluate_state(
                element_nodes, reference["D"], reference["detJ0"], reference["f0"],
                reference["H"], reference["R"], local_u, material, formulation,
                float(ts_state["xi"]), float(ts_state["eta"]),
            )
            stiffness_errors.append(state_relative_error(ts_state, ref_state))

        area = 0.0
        for xi, wx in gauss_rule(2):
            for eta, wy in gauss_rule(2):
                det_j, _ = compatible_point(element_nodes, xi, eta)
                area += det_j * wx * wy
                min_det_j = min(min_det_j, det_j)
        total_area += area
        local_energy_sum += reference_energy
        local_results.append({
            "id": element["id"],
            "stiffnessRelativeError": matrix_error,
            "internalForceRelativeError": force_error,
            "energyRelativeError": energy_error,
            "reportingStateMaxRelativeError": max(reporting_errors, default=0.0),
            "stiffnessPointMaxRelativeError": max(stiffness_errors, default=0.0),
            "area": area,
            "energy": reference_energy,
        })

    independent_internal_force = global_stiffness @ global_displacement
    global_stiffness_error = relative_matrix_error(case["globalStiffness"], global_stiffness)
    global_force_error = relative_matrix_error(case["globalInternalForce"], independent_internal_force)
    force_scale = max(1.0, float(np.max(np.abs(independent_internal_force))))
    resultant_scale = max(1.0, float(np.sum(np.abs(independent_internal_force))))
    center_index = node_index["n11"]
    center_force_relative = float(
        np.linalg.norm(independent_internal_force[2 * center_index:2 * center_index + 2]) / force_scale
    )
    sum_fx = float(np.sum(independent_internal_force[0::2]))
    sum_fy = float(np.sum(independent_internal_force[1::2]))
    moment = float(sum(
        float(node["x"]) * independent_internal_force[2 * index + 1]
        - float(node["y"]) * independent_internal_force[2 * index]
        for index, node in enumerate(nodes_all)
    ))
    force_balance_relative = math.hypot(sum_fx, sum_fy) / resultant_scale
    moment_balance_relative = abs(moment) / (2.0 * resultant_scale)

    global_energy = 0.5 * float(global_displacement @ independent_internal_force)
    exact_strain = np.asarray(case["expectedStrain"], dtype=float)
    exact_stress = d @ exact_strain
    exact_energy = 0.5 * float(exact_strain @ exact_stress) * float(material["thickness"]) * total_area
    energy_assembly_error = relative_scalar_error(global_energy, local_energy_sum, 1.0)
    energy_exact_error = relative_scalar_error(global_energy, exact_energy, 1.0)

    max_local_matrix_error = max(item["stiffnessRelativeError"] for item in local_results)
    max_local_force_error = max(item["internalForceRelativeError"] for item in local_results)
    max_local_energy_error = max(item["energyRelativeError"] for item in local_results)
    max_reporting_error = max(item["reportingStateMaxRelativeError"] for item in local_results)
    max_stiffness_point_error = max(item["stiffnessPointMaxRelativeError"] for item in local_results)

    checks = {
        "elementStiffnessAgainstIndependentNumPy": max_local_matrix_error <= 1e-10,
        "elementInternalForceAgainstIndependentNumPy": max_local_force_error <= 1e-10,
        "elementEnergyAgainstIndependentNumPy": max_local_energy_error <= 1e-10,
        "reportingGaussFieldsAgainstIndependentNumPy": max_reporting_error <= 1e-9,
        "stiffnessGaussFieldsAgainstIndependentNumPy": max_stiffness_point_error <= 1e-9,
        "globalStiffnessAssemblyAgainstIndependentNumPy": global_stiffness_error <= 1e-10,
        "globalInternalForceAgainstIndependentNumPy": global_force_error <= 1e-10,
        "sharedInteriorNodeEquilibrium": center_force_relative <= 1e-10,
        "globalForceBalance": force_balance_relative <= 1e-10,
        "globalMomentBalance": moment_balance_relative <= 1e-10,
        "positiveJacobians": min_det_j > 0.0,
        "totalArea": relative_scalar_error(total_area, 4.0, 1.0) <= 1e-12,
        "energyAssemblyIdentity": energy_assembly_error <= 1e-10,
        "exactAffineContinuumEnergy": energy_exact_error <= 1e-9,
    }
    return {
        "formulation": formulation,
        "elementResults": local_results,
        "maximumErrors": {
            "elementStiffness": max_local_matrix_error,
            "elementInternalForce": max_local_force_error,
            "elementEnergy": max_local_energy_error,
            "reportingGaussFields": max_reporting_error,
            "stiffnessGaussFields": max_stiffness_point_error,
            "globalStiffness": global_stiffness_error,
            "globalInternalForce": global_force_error,
        },
        "mesh": {"totalArea": total_area, "minimumGaussJacobian": min_det_j},
        "equilibrium": {
            "sharedInteriorNodeRelativeForce": center_force_relative,
            "forceBalanceRelative": force_balance_relative,
            "momentBalanceRelative": moment_balance_relative,
        },
        "energy": {
            "globalEnergy": global_energy,
            "sumElementEnergy": local_energy_sum,
            "exactAffineContinuumEnergy": exact_energy,
            "assemblyRelativeDifference": energy_assembly_error,
            "exactRelativeDifference": energy_exact_error,
        },
        "checks": checks,
        "passed": all(checks.values()),
    }


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--typescript-json", required=True, type=Path)
    parser.add_argument("--output", required=True, type=Path)
    args = parser.parse_args()
    raw_cases = [
        json.loads(line)
        for line in args.typescript_json.read_text(encoding="utf-8").splitlines()
        if line.strip()
    ]
    results = [evaluate_patch(case) for case in raw_cases]
    summary = {
        "schemaVersion": 1,
        "reference": "independent NumPy EAS5 element formulation and global assembly",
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
            "maximumErrors": result["maximumErrors"],
            "mesh": result["mesh"],
            "equilibrium": result["equilibrium"],
            "energy": result["energy"],
            "checks": result["checks"],
        } for result in results],
    }, indent=2))
    if not summary["passed"]:
        sys.exit(1)


if __name__ == "__main__":
    main()
