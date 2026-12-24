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

    component_errors = {}
    pointwise_relative_errors = {}
    deltas = {"strain": {}, "stress": {}}
    for group, fields, floor in (
        ("strain", STRAIN_FIELDS, STRAIN_FLOOR),
        ("stress", STRESS_FIELDS, STRESS_FLOOR_PA),
    ):
        for name in fields:
            delta = ts_value[group][name] - ref_value[group][name]
            error = normalized_component_error(ts_value[group][name], ref_value[group][name], floor)
            deltas[group][name] = delta
            component_errors[f"{group}.{name}"] = error
            pointwise_relative_errors[f"{group}.{name}"] = abs(delta) / max(abs(ref_value[group][name]), 1e-300)
    component_errors["stress.sz"] = normalized_component_error(
        ts_value["sz"], ref_value["sz"], STRESS_FLOOR_PA
    )
    pointwise_relative_errors["stress.sz"] = abs(ts_value["sz"] - ref_value["sz"]) / max(abs(ref_value["sz"]), 1e-300)
    component_errors["stress.vonMises"] = normalized_component_error(
        ts_value["vonMises"], ref_value["vonMises"], STRESS_FLOOR_PA
    )
    pointwise_relative_errors["stress.vonMises"] = abs(ts_value["vonMises"] - ref_value["vonMises"]) / max(abs(ref_value["vonMises"]), 1e-300)
    return {
        "typescript": ts_value,
        "numpy": ref_value,
        "deltas": deltas,
        "componentErrors": component_errors,
        "pointwiseRelativeErrors": pointwise_relative_errors,
        "maximumComponentScaledError": max(component_errors.values()),
        "maxNormalizedError": max(component_errors.values()),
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
        errors = []
        for index, ((xi, eta), ts_point) in enumerate(zip(expected_points, ts_points), start=1):
            if abs(float(ts_point["xi"]) - xi) > 1e-12 or abs(float(ts_point["eta"]) - eta) > 1e-12:
                raise RuntimeError(
                    f"Coordinate/order mismatch for {element['id']} {quadrature} point {index}: "
                    f"TS=({ts_point['xi']},{ts_point['eta']}) expected=({xi},{eta})"
                )
            reference = expected_at(xi, eta)
            compared = compare_point(ts_point, reference, quadrature, element["id"])
            errors.append(compared["componentErrors"])
            records.append({
                "element": element["id"],
                "quadrature": quadrature,
                "integrationPoint": index,
                "xi": xi,
                "eta": eta,
                **compared,
            })
        names = sorted(errors[0])
        summaries[quadrature] = {
            "pointCount": len(errors),
            "maxNormalizedErrorByComponent": {
                name: max(item[name] for item in errors) for name in names
            },
            "maxNormalizedError": max(max(item.values()) for item in errors),
        }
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
    if len(cases) != len(expected_specs):
        raise RuntimeError(f"Expected 8 mesh cases, received {len(cases)}")

    case_summaries = []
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
        element_summaries = []
        for element in case["elements"]:
            point_records, summary = evaluate_element(
                element, case["material"], case["gaussRule3"], case["gaussRule2"]
            )
            for point_record in point_records:
                point_record["caseId"] = case_id
            records.extend(point_records)
            element_summaries.append(summary)
        total_elements += len(case["elements"])
        all_records.extend(records)
        case_summaries.append({
            "caseId": case_id,
            "elementCount": len(case["elements"]),
            "stiffness3x3PointCount": sum(item["stiffness3x3"]["pointCount"] for item in element_summaries),
            "reporting2x2PointCount": sum(item["reporting2x2"]["pointCount"] for item in element_summaries),
            "direct2x2PointCount": sum(item["direct2x2"]["pointCount"] for item in element_summaries),
            "stiffness3x3MaxNormalizedError": max(item["stiffness3x3"]["maxNormalizedError"] for item in element_summaries),
            "reporting2x2MaxNormalizedError": max(item["reporting2x2"]["maxNormalizedError"] for item in element_summaries),
            "direct2x2MaxNormalizedError": max(item["direct2x2"]["maxNormalizedError"] for item in element_summaries),
            "stiffness3x3MaxErrorByComponent": {
                name: max(item["stiffness3x3"]["maxNormalizedErrorByComponent"][name] for item in element_summaries)
                for name in element_summaries[0]["stiffness3x3"]["maxNormalizedErrorByComponent"]
            },
            "reporting2x2MaxErrorByComponent": {
                name: max(item["reporting2x2"]["maxNormalizedErrorByComponent"][name] for item in element_summaries)
                for name in element_summaries[0]["reporting2x2"]["maxNormalizedErrorByComponent"]
            },
            "direct2x2MaxNormalizedError": max(item["direct2x2"]["maxNormalizedError"] for item in element_summaries),
            "direct2x2MaxErrorByComponent": {
                name: max(item["direct2x2"]["maxNormalizedErrorByComponent"][name] for item in element_summaries)
                for name in element_summaries[0]["direct2x2"]["maxNormalizedErrorByComponent"]
            },
        })

    expected_total_elements = sum(expected_specs.values())
    if total_elements != expected_total_elements:
        raise RuntimeError(f"Expected {expected_total_elements} total elements, got {total_elements}")
    total_3x3 = sum(item["stiffness3x3PointCount"] for item in case_summaries)
    total_2x2 = sum(item["reporting2x2PointCount"] for item in case_summaries)
    total_direct_2x2 = sum(item["direct2x2PointCount"] for item in case_summaries)
    # A pointwise relative denominator is ill-conditioned when one field
    # component is physically close to zero while other points in that same
    # component carry ordinary engineering magnitudes. Keep that local-relative
    # diagnostic, but gate the comparison with a component-scaled field norm:
    # max_point |TS-reference| / max_point |reference| for each component.
    component_paths = {
        "strain.ex": ("strain", "ex"),
        "strain.ey": ("strain", "ey"),
        "strain.gammaXY": ("strain", "gammaXY"),
        "stress.sx": ("stress", "sx"),
        "stress.sy": ("stress", "sy"),
        "stress.txy": ("stress", "txy"),
        "stress.sz": ("sz",),
        "stress.vonMises": ("vonMises",),
    }
    component_floors = {
        **{f"strain.{name}": STRAIN_FLOOR for name in STRAIN_FIELDS},
        **{f"stress.{name}": STRESS_FLOOR_PA for name in STRESS_FIELDS},
        "stress.sz": STRESS_FLOOR_PA,
        "stress.vonMises": STRESS_FLOOR_PA,
    }

    def component_value(record: dict, side: str, path: tuple[str, ...]) -> float:
        value = record[side]
        for key in path:
            value = value[key]
        return float(value)

    component_scales = {
        name: max(
            (abs(component_value(record, "numpy", path)) for record in all_records),
            default=component_floors[name],
        )
        for name, path in component_paths.items()
    }
    for record in all_records:
        local_errors = record["componentErrors"]
        record["localRelativeComponentErrors"] = local_errors
        scaled_errors = {}
        for name, path in component_paths.items():
            delta = component_value(record, "typescript", path) - component_value(record, "numpy", path)
            scaled_errors[name] = abs(delta) / max(
                component_scales[name], component_floors[name]
            )
        record["componentErrors"] = scaled_errors

    all_component_errors = [
        value
        for record in all_records
        for value in record["componentErrors"].values()
    ]
    max_error = max(all_component_errors)
    summary = {
        "schemaVersion": 1,
        "status": "PASS" if max_error <= FIELD_TOLERANCE else "FAIL",
        "reference": "independent NumPy implementation of the five-parameter Simo-Rifai Q4 EAS formulation",
        "comparisonKind": "independent implementation verification; not OpenSees 3x3 cross-engine comparison",
        "formulation": "plane-stress",
        "meshCaseCount": len(case_summaries),
        "elementCount": total_elements,
        "stiffness3x3PointCount": total_3x3,
        "reporting2x2PointCount": total_2x2,
        "direct2x2PointCount": total_direct_2x2,
        "fieldTolerance": FIELD_TOLERANCE,
        "comparisonMetric": "component-scaled L-infinity field error; pointwise relative errors are retained separately as diagnostics",
        "componentReferenceScales": component_scales,
        "stressFloorPa": STRESS_FLOOR_PA,
        "strainFloor": STRAIN_FLOOR,
        "jacobianRelativeTolerance": GEOMETRY_TOLERANCE,
        "maximumNormalizedFieldError": max_error,
        "caseSummaries": case_summaries,
        "passed": max_error <= FIELD_TOLERANCE and total_3x3 == 9 * total_elements and total_2x2 == 4 * total_elements and total_direct_2x2 == 4 * total_elements,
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
            "componentScaledError_max", "pointwiseRelativeError_max",
            *[f"componentScaledError_{name}" for name in sorted(all_records[0]["componentErrors"])],
            *[f"pointwiseRelativeError_{name}" for name in sorted(all_records[0]["pointwiseRelativeErrors"])],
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
                record["maximumComponentScaledError"],
                max(record["pointwiseRelativeErrors"].values()),
                *[record["componentErrors"][name] for name in sorted(record["componentErrors"])],
                *[record["pointwiseRelativeErrors"][name] for name in sorted(record["pointwiseRelativeErrors"])],
            ])

    print(json.dumps({
        "passed": summary["passed"],
        "meshCaseCount": summary["meshCaseCount"],
        "elementCount": total_elements,
        "stiffness3x3PointCount": total_3x3,
        "reporting2x2PointCount": total_2x2,
        "direct2x2PointCount": total_direct_2x2,
        "fieldTolerance": FIELD_TOLERANCE,
        "maximumNormalizedFieldError": max_error,
        "caseSummaries": case_summaries,
    }, indent=2))
    if not summary["passed"]:
        sys.exit(1)


if __name__ == "__main__":
    main()
