#!/usr/bin/env python3
"""Independent invariance, rigid-mode, and mutation-sensitivity checks for EAS5."""
from __future__ import annotations

import json
import math
from pathlib import Path

import numpy as np

from verify_eas5_element_reference import constitutive, independent_element


MATERIAL = {"E": 210e9, "nu": 0.3, "thickness": 0.2}
TOLERANCES = {
    "rigidModeRelativeResidual": 1e-10,
    "rotationCovarianceRelativeFrobenius": 1e-10,
    "rotationEnergyRelative": 1e-10,
    "mutationDetectionRelative": 1e-6,
}
GEOMETRIES = {
    "affine": np.array([[0.0, 0.0], [2.0, 0.0], [2.0, 1.0], [0.0, 1.0]]),
    "skew": np.array([[0.0, 0.0], [2.0, 0.3], [2.2, 1.4], [0.1, 1.0]]),
    "distorted_convex": np.array([[0.0, 0.0], [4.0, 0.0], [2.5, 0.45], [-0.2, 1.0]]),
}


def element_stiffness(nodes: np.ndarray, formulation: str = "plane-stress") -> np.ndarray:
    local = independent_element(nodes, MATERIAL, formulation, np.zeros(8))
    return local["K"]


def dof_rotation(angle: float) -> np.ndarray:
    c, s = math.cos(angle), math.sin(angle)
    block = np.array([[c, -s], [s, c]])
    result = np.zeros((8, 8))
    for node in range(4):
        result[2 * node:2 * node + 2, 2 * node:2 * node + 2] = block
    return result


def rigid_modes(nodes: np.ndarray) -> np.ndarray:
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


def evaluate_geometry(name: str, nodes: np.ndarray) -> dict:
    rotation = dof_rotation(math.radians(31.0))
    rotated_nodes = nodes @ rotation[:2, :2].T
    cases = {}
    for formulation in ("plane-stress", "plane-strain"):
        k = element_stiffness(nodes, formulation)
        kr = element_stiffness(rotated_nodes, formulation)
        covariance = rotation @ k @ rotation.T
        covariance_error = float(np.linalg.norm(kr - covariance, ord="fro") / np.linalg.norm(kr, ord="fro"))
        probe = np.array([0.31, -0.22, 0.73, 0.14, -0.43, 0.61, 0.27, -0.53])
        rotated_probe = rotation @ probe
        energy = float(probe @ k @ probe)
        rotated_energy = float(rotated_probe @ kr @ rotated_probe)
        energy_error = abs(rotated_energy - energy) / max(abs(energy), 1.0)
        rbm_error = relative_residual(k, rigid_modes(nodes))

        # A deterministic one-entry 1% stiffness mutation must break the rigid-mode check.
        mutated = k.copy()
        mutated[0, 0] *= 1.01
        mutation_error = float(np.linalg.norm(mutated - k, ord="fro") / np.linalg.norm(k, ord="fro"))
        mutated_rbm_error = relative_residual(mutated, rigid_modes(nodes))
        cases[formulation] = {
            "rigidModeRelativeResidual": rbm_error,
            "rotationCovarianceRelativeFrobenius": covariance_error,
            "rotationEnergyRelative": float(energy_error),
            "mutationRelativeDifference": mutation_error,
            "mutatedRigidModeRelativeResidual": mutated_rbm_error,
            "checks": {
                "threeRigidModes": rbm_error <= TOLERANCES["rigidModeRelativeResidual"],
                "rotationCovariance": covariance_error <= TOLERANCES["rotationCovarianceRelativeFrobenius"],
                "rotationEnergy": energy_error <= TOLERANCES["rotationEnergyRelative"],
                "mutationDetected": mutated_rbm_error > TOLERANCES["mutationDetectionRelative"],
            },
        }
    return {"geometry": name, "cases": cases, "passed": all(all(c["checks"].values()) for c in cases.values())}


def build_report() -> dict:
    results = [evaluate_geometry(name, nodes) for name, nodes in GEOMETRIES.items()]
    return {
        "schemaVersion": 1,
        "method": "independent NumPy EAS5 reconstruction; 3x3 stiffness integration; transformed-node and transformed-DOF covariance check",
        "tolerances": TOLERANCES,
        "mutation": "multiply stiffness entry K[0,0] by 1.01; require mutated rigid-mode residual > 1e-6",
        "caseCount": len(results),
        "passed": all(row["passed"] for row in results),
        "cases": results,
    }


if __name__ == "__main__":
    import argparse
    parser = argparse.ArgumentParser()
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    report = build_report()
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
    print(json.dumps({"passed": report["passed"], "caseCount": report["caseCount"], "tolerances": report["tolerances"]}, indent=2))
    raise SystemExit(0 if report["passed"] else 1)
