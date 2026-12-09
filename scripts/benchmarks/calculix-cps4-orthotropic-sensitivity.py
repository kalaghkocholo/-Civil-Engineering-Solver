#!/usr/bin/env python3
"""One-factor-at-a-time sensitivity of the diagnostic CPS4 orthotropic workaround.

This is a numerical diagnostic only. It does not alter Civil's production solver
or assert that the diagnostic material represents standard isotropic steel.
"""
from pathlib import Path
import argparse
import csv
import importlib
import json
import math
import sys

ROOT = Path(__file__).resolve().parents[2]
RUNNER_DIR = ROOT / "verification" / "calculix" / "q4-cross-engine"
sys.path.insert(0, str(RUNNER_DIR))
runner = importlib.import_module("run_calculix_q4_patch")

CASES = [
    ("baseline", 1e-6, 1e-6, 1e-4, 1e-4),
    ("nu_1e4", 1e-4, 1e-4, 1e-4, 1e-4),
    ("nu_1e2", 1e-2, 1e-2, 1e-4, 1e-4),
    ("nu_1e1", 1e-1, 1e-1, 1e-4, 1e-4),
    ("g_1", 1e-6, 1e-6, 1.0, 1.0),
    ("g_1e4", 1e-6, 1e-6, 1e4, 1e4),
    ("g_1e8", 1e-6, 1e-6, 1e8, 1e8),
    ("coupled_nu1e2_g1e4", 1e-2, 1e-2, 1e4, 1e4),
    ("asymmetric_x", 1e-2, 1e-6, 1e4, 1e-4),
    ("asymmetric_y", 1e-6, 1e-2, 1e-4, 1e4),
]

active_parameters = None
original_build_deck = runner.build_deck


def build_deck_with_parameters(reference, plane_stress_compliant=False):
    deck, node_ids = original_build_deck(
        reference, plane_stress_compliant=plane_stress_compliant
    )
    if not plane_stress_compliant:
        return deck, node_ids

    nu13, nu23, g13, g23 = active_parameters
    material = reference["model"]["materials"][0]
    youngs_modulus = material["E"]
    poisson_ratio = material["nu"]
    g12 = youngs_modulus / (2.0 * (1.0 + poisson_ratio))
    lines = deck.splitlines()
    elastic_index = lines.index("*ELASTIC, TYPE=ENGINEERING CONSTANTS")
    lines[elastic_index + 1] = (
        f"{youngs_modulus:.16g}, {youngs_modulus:.16g}, {youngs_modulus:.16g}, "
        f"{poisson_ratio:.16g}, {nu13:.16g}, {nu23:.16g}, "
        f"{g12:.16g}, {g13:.16g}"
    )
    lines[elastic_index + 2] = f"{g23:.16g}"
    return "\n".join(lines) + "\n", node_ids


def comparison_max(comparisons, token):
    values = [
        row["absoluteDifference"]
        for row in comparisons
        if token in row["quantity"]
    ]
    return max(values, default=0.0)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--typescript-reference", required=True)
    args = parser.parse_args()
    reference_path = Path(args.typescript_reference)
    if not reference_path.is_file():
        raise SystemExit(f"Reference model not found: {reference_path}")

    runner.build_deck = build_deck_with_parameters
    results = []
    hard_failures = []

    for name, nu13, nu23, g13, g23 in CASES:
        global active_parameters
        active_parameters = (nu13, nu23, g13, g23)
        job_name = f"civil_q4_sens_{name}"
        summary_path = RUNNER_DIR / f"{job_name}_summary.json"
        if summary_path.exists():
            summary_path.unlink()

        sys.argv = [
            "run_calculix_q4_patch.py",
            "--typescript-reference", str(reference_path),
            "--job-name", job_name,
            "--plane-stress-compliant",
        ]
        execution_error = None
        try:
            runner.main()
        except Exception as error:  # comparison failures are retained in the runner summary
            execution_error = f"{type(error).__name__}: {error}"

        if not summary_path.is_file():
            hard_failures.append({"case": name, "error": execution_error or "No summary emitted"})
            results.append({
                "case": name,
                "status": "EXECUTION_FAIL",
                "nu13": nu13,
                "nu23": nu23,
                "g13Pa": g13,
                "g23Pa": g23,
                "executionError": execution_error or "No summary emitted",
            })
            continue

        summary = json.loads(summary_path.read_text())
        summary["sensitivityCase"] = name
        reference_material = json.loads(reference_path.read_text())["model"]["materials"][0]
        summary["materialParameters"] = {
            "E1Pa": reference_material["E"],
            "E2Pa": reference_material["E"],
            "E3Pa": reference_material["E"],
            "nu12": reference_material["nu"],
            "nu13": nu13,
            "nu23": nu23,
            "G13Pa": g13,
            "G23Pa": g23,
            "G12Pa": reference_material["E"] / (2.0 * (1.0 + reference_material["nu"])),
        }
        summary["runnerException"] = execution_error
        summary_path.write_text(json.dumps(summary, indent=2) + "\n")
        comparisons = summary.get("comparisons", [])
        results.append({
            "case": name,
            "status": summary.get("status", "UNKNOWN"),
            "nu13": nu13,
            "nu23": nu23,
            "g13Pa": g13,
            "g23Pa": g23,
            "maximumNormalizedDifference": summary.get("maximumNormalizedDifference"),
            "maxDisplacementAbsDiffM": summary.get("maxDisplacementAbsoluteDifferenceM"),
            "maxReactionAbsDiffN": comparison_max(comparisons, "support "),
            "maxInPlaneStressAbsDiffPa": max(
                (row["absoluteDifference"] for row in comparisons
                 if "in-plane IP" in row["quantity"] and "von Mises" not in row["quantity"]),
                default=0.0,
            ),
            "maxAbsSzzPa": summary.get("maxAbsoluteCalculixSzzPa"),
            "relativeForceBalance": summary.get("calculixRelativeForceBalance"),
            "failedComparisons": sum(
                row.get("normalizedDifference", math.inf) > 1.0 for row in comparisons
            ),
            "executionError": execution_error,
        })

    output_json = RUNNER_DIR / "civil_q4_orthotropic_sensitivity.json"
    output_csv = RUNNER_DIR / "civil_q4_orthotropic_sensitivity.csv"
    reference_material = json.loads(reference_path.read_text())["model"]["materials"][0]
    payload = {
        "study": "one-factor-at-a-time and selected coupled/asymmetric sensitivity",
        "scope": "diagnostic CalculiX CPS4 orthotropic plane-stress-compliant material only",
        "fixedInPlaneProperties": {
            "E1Pa": reference_material["E"],
            "E2Pa": reference_material["E"],
            "E3Pa": reference_material["E"],
            "nu12": reference_material["nu"],
            "G12Pa": reference_material["E"] / (2.0 * (1.0 + reference_material["nu"])),
        },
        "tolerancesUnchanged": True,
        "cases": results,
        "executionFailures": hard_failures,
        "interpretation": (
            "PASS/FAIL reports differential agreement against the unchanged TypeScript Q4 "
            "reference at the pre-existing tolerances. This is not experimental validation "
            "or evidence that the orthotropic diagnostic material is standard isotropic steel."
        ),
    }
    output_json.write_text(json.dumps(payload, indent=2) + "\n")
    with output_csv.open("w", newline="") as stream:
        writer = csv.DictWriter(stream, fieldnames=list(results[0].keys()))
        writer.writeheader()
        writer.writerows(results)
    print(json.dumps(payload, indent=2))
    if hard_failures:
        raise SystemExit(f"{len(hard_failures)} sensitivity case(s) failed to execute; inspect logs")



if __name__ == "__main__":
    main()
