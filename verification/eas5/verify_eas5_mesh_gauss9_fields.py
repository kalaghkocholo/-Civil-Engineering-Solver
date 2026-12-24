#!/usr/bin/env python3
"""Independent NumPy verification of EAS5 fields at all mesh 3x3 stiffness points.

The element equations are reused from the separately maintained NumPy reference
module; this mesh-level runner rebuilds each element's H/R blocks from geometry,
material and nodal displacement, then evaluates the 3x3 stiffness points and
the existing 2x2 reporting points. This is not a 3x3 OpenSees comparison:
OpenSeesPy FourNodeQuad exposes only its four 2x2 material points.
"""
from __future__ import annotations

import argparse
import csv
import json
import math
from pathlib import Path
import sys

import numpy as np

from verify_eas5_element_reference import (
    constitutive,
    evaluate_state,
    gauss_rule,
    independent_element,
)

STRESS_FIELDS = ("sx", "sy", "txy")
STRAIN_FIELDS = ("ex", "ey", "gammaXY")
STRESS_FLOOR_PA = 1.0
STRAIN_FLOOR = 1e-12
FIELD_TOLERANCE = 1e-9
GEOMETRY_TOLERANCE = 1e-12
COMPONENT_FLOORS = {
    **{f"strain.{name}": STRAIN_FLOOR for name in STRAIN_FIELDS},
    **{f"stress.{name}": STRESS_FLOOR_PA for name in (*STRESS_FIELDS, "sz", "vonMises")},
}


def normalized_component_error(actual: float, reference: float, floor: float) -> float:
    return abs(float(actual) - float(reference)) / max(abs(float(reference)), floor)


def reject_json_constant(value: str):
    raise ValueError(f"Invalid JSON numeric constant: {value}")


def parse_json_line(line: str) -> dict:
    return json.loads(line, parse_constant=reject_json_constant)


def validate_loaded_case(case: dict) -> None:
    elements = case["elements"]
    if not elements:
        raise RuntimeError(f"{case.get('caseId', '<unknown>')} has no elements")
    displacement_norm = math.sqrt(sum(
        float(value) ** 2
        for element in elements
        for value in element["displacement"]
    ))
    if not math.isfinite(displacement_norm) or displacement_norm == 0.0:
        raise RuntimeError(f"{case.get('caseId', '<unknown>')} has zero or non-finite loaded displacement data")


def point_values(point: dict) -> dict:
    return {
        "determinantJ": float(point["determinantJ"]),
        "strain": {name: float(point["strain"][name]) for name in STRAIN_FIELDS},
        "stress": {name: float(point["stress"][name]) for name in STRESS_FIELDS},
        "sz": float(point["stress"]["sz"]),
        "vonMises": float(point["vonMises"]),
    }


def component_value(point: dict, component: str) -> float:
    group, name = component.split(".", 1)
    if group == "strain":
        return point["strain"][name]
    if name == "sz":
        return point["sz"]
    if name == "vonMises":
        return point["vonMises"]
    return point["stress"][name]


def component_reference_scales(records: list[dict]) -> dict[str, float]:
    """Use one reference scale per component across every point in the dataset.

    Each scale is max(the component floor, maximum absolute NumPy reference
    value across all cases, elements, quadrature rules, and integration points).
    """
    if not records:
        raise RuntimeError("Cannot compute component reference scales from an empty dataset")
    scales = {}
    for component, floor in COMPONENT_FLOORS.items():
        reference_max = max(abs(component_value(record["numpy"], component)) for record in records)
        scales[component] = max(floor, reference_max)
    return scales


def apply_component_scaled_errors(record: dict, scales: dict[str, float]) -> None:
    record["componentErrors"] = {
        component: abs(component_value(record["typescript"], component)
                       - component_value(record["numpy"], component)) / scales[component]
        for component in COMPONENT_FLOORS
    }
    record["maximumComponentScaledError"] = max(record["componentErrors"].values())


def summarize_component_scaled_errors(records: list[dict]) -> dict:
    if not records:
        raise RuntimeError("Cannot summarize an empty comparison group")
    by_component = {
        component: max(record["componentErrors"][component] for record in records)
        for component in COMPONENT_FLOORS
    }
    return {
        "maximumComponentScaledError": max(by_component.values()),
        "maximumComponentScaledErrorByComponent": by_component,
    }


def component_error_csv_values(record: dict) -> list[float]:
    return [
        record["maximumComponentScaledError"],
        *[record["componentErrors"][component] for component in COMPONENT_FLOORS],
        max(record["pointwiseRelativeErrors"].values()),
        *[record["pointwiseRelativeErrors"][component] for component in COMPONENT_FLOORS],
    ]


def compare_point(ts: dict, reference: dict, quadrature: str, element_id: str):
    ts_value = point_values(ts)
    ref_value = point_values(reference)
    if not all(math.isfinite(value) for value in (
        *ts_value["strain"].values(), *ts_value["stress"].values(),
        *ref_value["strain"].values(), *ref_value["stress"].values(),
        ts_value["determinantJ"], ts_value["sz"], ts_value["vonMises"],
        ref_value["determinantJ"], ref_value["sz"], ref_value["vonMises"],
    )):
        raise RuntimeError(f"Non-finite TypeScript or NumPy field at {element_id}/{quadrature}")
    if ts_value["determinantJ"] <= 0.0 or ref_value["determinantJ"] <= 0.0:
        raise RuntimeError(f"Non-positive Jacobian at {element_id}/{quadrature}")

    geometry_error = normalized_component_error(
        ts_value["determinantJ"], ref_value["determinantJ"], 1e-15
    )
    if geometry_error > GEOMETRY_TOLERANCE:
        raise RuntimeError(
            f"Jacobian mismatch at {element_id}/{quadrature}: {geometry_error:.6e}"
        )

    pointwise_relative_errors = {}
    deltas = {"strain": {}, "stress": {}}
    for group, fields, floor in (
        ("strain", STRAIN_FIELDS, STRAIN_FLOOR),
        ("stress", STRESS_FIELDS, STRESS_FLOOR_PA),
    ):
        for name in fields:
            delta = ts_value[group][name] - ref_value[group][name]
            deltas[group][name] = delta
            pointwise_relative_errors[f"{group}.{name}"] = abs(delta) / max(abs(ref_value[group][name]), 1e-300)
    pointwise_relative_errors["stress.sz"] = abs(ts_value["sz"] - ref_value["sz"]) / max(abs(ref_value["sz"]), 1e-300)
    pointwise_relative_errors["stress.vonMises"] = abs(ts_value["vonMises"] - ref_value["vonMises"]) / max(abs(ref_value["vonMises"]), 1e-300)
    return {
        "typescript": ts_value,
        "numpy": ref_value,
        "deltas": deltas,
        "pointwiseRelativeErrors": pointwise_relative_errors,
        "jacobianRelativeError": geometry_error,
    }


def evaluate_element(element: dict, material: dict, gauss3: list, gauss2: list):
    nodes = np.array([[float(node["x"]), float(node["y"])] for node in element["nodes"]], dtype=float)
    displacement = np.asarray(element["displacement"], dtype=float)
    if nodes.shape != (4, 2) or displacement.shape != (8,):
        raise RuntimeError(f"Invalid element payload for {element['id']}")
    if not np.all(np.isfinite(nodes)) or not np.all(np.isfinite(displacement)):
        raise RuntimeError(f"Non-finite input data for {element['id']}")

    # Rebuild D, J0, F0, H and R independently from the raw element inputs.
    local = independent_element(nodes, material, "plane-stress", displacement)
    d = constitutive(material, "plane-stress")

    def expected_at(xi: float, eta: float):
        return evaluate_state(
            nodes, d, local["detJ0"], local["f0"], local["H"], local["R"],
            displacement, material, "plane-stress", xi, eta,
        )

    records = []
    summaries = {"stiffness3x3": {}, "reporting2x2": {}}
    for quadrature, ts_key, rule in (
        ("stiffness3x3", "stiffness3x3", gauss3),
        ("reporting2x2", "reporting2x2", gauss2),
        ("direct2x2", "direct2x2", gauss2),
    ):
        ts_points = element[ts_key]
        expected_points = [(xi, eta) for xi in rule for eta in rule]
        if len(ts_points) != len(expected_points):
            raise RuntimeError(
                f"{element['id']} {quadrature}: expected {len(expected_points)} points, got {len(ts_points)}"
            )
        for index, ((xi, eta), ts_point) in enumerate(zip(expected_points, ts_points), start=1):
            if abs(float(ts_point["xi"]) - xi) > 1e-12 or abs(float(ts_point["eta"]) - eta) > 1e-12:
                raise RuntimeError(
                    f"Coordinate/order mismatch for {element['id']} {quadrature} point {index}: "
                    f"TS=({ts_point['xi']},{ts_point['eta']}) expected=({xi},{eta})"
                )
            reference = expected_at(xi, eta)
            compared = compare_point(ts_point, reference, quadrature, element["id"])
            records.append({
                "element": element["id"],
                "quadrature": quadrature,
                "integrationPoint": index,
                "xi": xi,
                "eta": eta,
                **compared,
            })
        summaries[quadrature] = {"pointCount": len(ts_points)}
    return records, summaries


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--typescript-jsonl", required=True, type=Path)
    parser.add_argument("--output", required=True, type=Path)
    parser.add_argument("--csv", required=True, type=Path)
    args = parser.parse_args()

    cases = [
        parse_json_line(line)
        for line in args.typescript_jsonl.read_text(encoding="utf-8").splitlines()
        if line.strip()
    ]
    expected_specs = {
        "regular-4x2": 8, "distorted-4x2": 8,
        "regular-8x4": 32, "distorted-8x4": 32,
        "regular-16x8": 128, "distorted-16x8": 128,
        "regular-32x16": 512, "distorted-32x16": 512,
    }
    case_ids = [case["caseId"] for case in cases]
    if len(case_ids) != len(expected_specs) or set(case_ids) != set(expected_specs) or len(set(case_ids)) != len(case_ids):
        raise RuntimeError(f"Expected exactly one of each of the 8 declared mesh cases, received {case_ids}")

    all_records = []
    total_elements = 0
    for case in cases:
        validate_loaded_case(case)
        case_id = case["caseId"]
        expected_elements = expected_specs.get(case_id)
        if expected_elements is None or len(case["elements"]) != expected_elements:
            raise RuntimeError(f"Unexpected mesh case or element count: {case_id}")
        if case["formulation"] != "plane-stress":
            raise RuntimeError(f"Unexpected formulation for {case_id}: {case['formulation']}")
        records = []
        for element in case["elements"]:
            point_records, _ = evaluate_element(
                element, case["material"], case["gaussRule3"], case["gaussRule2"]
            )
            for point_record in point_records:
                point_record["caseId"] = case_id
            records.extend(point_records)
        total_elements += len(case["elements"])
        all_records.extend(records)

    expected_total_elements = sum(expected_specs.values())
    if total_elements != expected_total_elements:
        raise RuntimeError(f"Expected {expected_total_elements} total elements, got {total_elements}")
    # Local relative errors remain diagnostics. All gate metrics are computed
    # from this single full-dataset scale and then reused by each report level.
    component_scales = component_reference_scales(all_records)
    for record in all_records:
        apply_component_scaled_errors(record, component_scales)

    case_summaries = []
    for case_id in sorted({record["caseId"] for record in all_records}):
        case_records = [record for record in all_records if record["caseId"] == case_id]
        quadrature_summaries = {}
        for quadrature in ("stiffness3x3", "reporting2x2", "direct2x2"):
            selected = [record for record in case_records if record["quadrature"] == quadrature]
            error_summary = summarize_component_scaled_errors(selected)
            quadrature_summaries[quadrature] = {
                "pointCount": len(selected),
                **error_summary,
                "passed": error_summary["maximumComponentScaledError"] <= FIELD_TOLERANCE,
            }
        case_summaries.append({
            "caseId": case_id,
            "elementCount": expected_specs[case_id],
            "quadratureSummaries": quadrature_summaries,
        })
    total_3x3 = sum(item["quadratureSummaries"]["stiffness3x3"]["pointCount"] for item in case_summaries)
    total_2x2 = sum(item["quadratureSummaries"]["reporting2x2"]["pointCount"] for item in case_summaries)
    total_direct_2x2 = sum(item["quadratureSummaries"]["direct2x2"]["pointCount"] for item in case_summaries)
    global_error_summary = summarize_component_scaled_errors(all_records)
    max_error = global_error_summary["maximumComponentScaledError"]
    passed = (
        max_error <= FIELD_TOLERANCE
        and total_3x3 == 9 * total_elements
        and total_2x2 == 4 * total_elements
        and total_direct_2x2 == 4 * total_elements
    )
    summary = {
        "schemaVersion": 1,
        "status": "PASS" if passed else "FAIL",
        "reference": "independent NumPy implementation of the five-parameter Simo-Rifai Q4 EAS formulation",
        "comparisonKind": "independent implementation verification; not OpenSees 3x3 cross-engine comparison",
        "formulation": "plane-stress",
        "meshCaseCount": len(case_summaries),
        "elementCount": total_elements,
        "stiffness3x3PointCount": total_3x3,
        "reporting2x2PointCount": total_2x2,
        "direct2x2PointCount": total_direct_2x2,
        "fieldTolerance": FIELD_TOLERANCE,
        "comparisonMetric": "For each field component, divide every absolute pointwise delta by max(component floor, maximum absolute NumPy reference value over all cases/elements/quadrature points). Gate on the maximum of those values.",
        "componentReferenceScales": component_scales,
        "stressFloorPa": STRESS_FLOOR_PA,
        "strainFloor": STRAIN_FLOOR,
        "jacobianRelativeTolerance": GEOMETRY_TOLERANCE,
        **global_error_summary,
        "caseSummaries": case_summaries,
        "passed": passed,
        "pointRecords": all_records,
    }
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(summary, indent=2), encoding="utf-8")

    args.csv.parent.mkdir(parents=True, exist_ok=True)
    with args.csv.open("w", newline="", encoding="utf-8") as handle:
        writer = csv.writer(handle)
        writer.writerow([
            "caseId", "element", "quadrature", "integrationPoint", "xi", "eta",
            "numpy_detJ", "typescript_detJ", "detJ_delta",
            "numpy_ex", "typescript_ex", "delta_ex",
            "numpy_ey", "typescript_ey", "delta_ey",
            "numpy_gammaXY", "typescript_gammaXY", "delta_gammaXY",
            "numpy_sx", "typescript_sx", "delta_sx",
            "numpy_sy", "typescript_sy", "delta_sy",
            "numpy_txy", "typescript_txy", "delta_txy",
            "numpy_sz", "typescript_sz", "delta_sz",
            "numpy_vonMises", "typescript_vonMises", "delta_vonMises",
            "componentScaledError_max",
            *[f"componentScaledError_{name}" for name in COMPONENT_FLOORS],
            "pointwiseRelativeError_max",
            *[f"pointwiseRelativeError_{name}" for name in COMPONENT_FLOORS],
        ])
        for record in all_records:
            ts, ref = record["typescript"], record["numpy"]
            writer.writerow([
                record["caseId"] if "caseId" in record else "",
                record["element"], record["quadrature"], record["integrationPoint"], record["xi"], record["eta"],
                ref["determinantJ"], ts["determinantJ"], ts["determinantJ"] - ref["determinantJ"],
                ref["strain"]["ex"], ts["strain"]["ex"], record["deltas"]["strain"]["ex"],
                ref["strain"]["ey"], ts["strain"]["ey"], record["deltas"]["strain"]["ey"],
                ref["strain"]["gammaXY"], ts["strain"]["gammaXY"], record["deltas"]["strain"]["gammaXY"],
                ref["stress"]["sx"], ts["stress"]["sx"], record["deltas"]["stress"]["sx"],
                ref["stress"]["sy"], ts["stress"]["sy"], record["deltas"]["stress"]["sy"],
                ref["stress"]["txy"], ts["stress"]["txy"], record["deltas"]["stress"]["txy"],
                ref["sz"], ts["sz"], ts["sz"] - ref["sz"],
                ref["vonMises"], ts["vonMises"], ts["vonMises"] - ref["vonMises"],
                *component_error_csv_values(record),
            ])

    print(json.dumps({
        "passed": summary["passed"],
        "meshCaseCount": summary["meshCaseCount"],
        "elementCount": total_elements,
        "stiffness3x3PointCount": total_3x3,
        "reporting2x2PointCount": total_2x2,
        "direct2x2PointCount": total_direct_2x2,
        "fieldTolerance": FIELD_TOLERANCE,
        "maximumComponentScaledError": max_error,
        "caseSummaries": case_summaries,
    }, indent=2))
    if not summary["passed"]:
        sys.exit(1)


if __name__ == "__main__":
    main()
