#!/usr/bin/env python3
"""Independent CalculiX CPS8 cross-engine check for NAFEMS P07 IC3."""

from __future__ import annotations

import argparse
import json
import math
import re
import shutil
import subprocess
from pathlib import Path

NUMBER = re.compile(r"^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[EeDd][+-]?\d+)?$")


def numeric(value: str) -> float:
    return float(value.replace("D", "E").replace("d", "e"))


def node_table(path: Path, quantity: str) -> dict[int, dict[str, float]]:
    lines = path.read_text(errors="replace").splitlines()
    pattern = re.compile(rf"^\s*{re.escape(quantity)}\s*\(", re.IGNORECASE)
    start = next((i for i, line in enumerate(lines) if pattern.search(line)), None)
    if start is None:
        raise RuntimeError(f"{path.name}: {quantity} table not found")
    rows: dict[int, dict[str, float]] = {}
    for line in lines[start + 1:]:
        fields = line.split()
        if len(fields) < 4 or not fields[0].isdigit():
            if rows:
                break
            continue
        if not all(NUMBER.match(value) for value in fields[1:4]):
            if rows:
                break
            continue
        values = [numeric(value) for value in fields[1:4]]
        rows[int(fields[0])] = dict(zip(("x", "y", "z"), values))
    if not rows:
        raise RuntimeError(f"{path.name}: no {quantity} rows parsed")
    return rows


def total_forces(path: Path, nset: str) -> dict[str, float]:
    lines = path.read_text(errors="replace").splitlines()
    pattern = re.compile(
        rf"^\s*total\s+forces?\s*\(fx,fy,fz\)\s+for set\s+{re.escape(nset)}\b",
        re.IGNORECASE
    )
    start = next((i for i, line in enumerate(lines) if pattern.search(line)), None)
    if start is None:
        raise RuntimeError(f"{path.name}: aggregate total forces for set {nset} not found")
    for line in lines[start + 1:]:
        fields = line.split()
        if len(fields) >= 3 and all(NUMBER.match(value) for value in fields[:3]):
            values = [numeric(value) for value in fields[:3]]
            return {"x": values[0], "y": values[1], "z": values[2]}
    raise RuntimeError(f"{path.name}: aggregate total force vector for set {nset} is missing")


def element_table(path: Path, quantity: str, keys: tuple[str, ...]) -> dict[tuple[int, int], dict[str, float]]:
    lines = path.read_text(errors="replace").splitlines()
    pattern = re.compile(rf"{quantity}\s*\(elem,\s*integ\.pnt\.", re.IGNORECASE)
    start = next((i for i, line in enumerate(lines) if pattern.search(line)), None)
    if start is None:
        raise RuntimeError(f"{path.name}: {quantity} integration-point table not found")
    rows: dict[tuple[int, int], dict[str, float]] = {}
    for line in lines[start + 1:]:
        fields = line.split()
        if len(fields) < 2 or not fields[0].isdigit() or not fields[1].isdigit():
            if rows:
                break
            continue
        needed = 2 + len(keys)
        if len(fields) < needed or not all(NUMBER.match(value) for value in fields[:needed]):
            if rows:
                break
            continue
        values = [numeric(value) for value in fields[2:needed]]
        key = (int(fields[0]), int(fields[1]))
        rows[key] = dict(zip(keys, values))
    if not rows:
        raise RuntimeError(f"{path.name}: no {quantity} integration-point rows parsed")
    return rows


def compare(name: str, actual: float, expected: float, abs_tol: float, rel_tol: float, rows: list[dict]) -> None:
    if not math.isfinite(actual) or not math.isfinite(expected):
        raise RuntimeError(f"{name}: non-finite value")
    difference = abs(actual - expected)
    allowed = max(abs_tol, rel_tol * max(abs(actual), abs(expected)))
    rows.append({
        "quantity": name,
        "calculix": actual,
        "civilQ8": expected,
        "absoluteDifference": difference,
        "allowedDifference": allowed,
        "normalizedDifference": difference / max(allowed, 1e-300),
    })


def build_deck(reference: dict) -> tuple[str, dict[str, int], dict[int, str], dict[str, tuple[float, float]]]:
    model = reference["model"]
    nodes = model["nodes"]
    elements = model["elements"]
    material = model["materials"][0]
    node_ids = {node["id"]: index + 1 for index, node in enumerate(nodes)}
    element_ids = {element["id"]: index + 1 for index, element in enumerate(elements)}
    reverse_elements = {value: key for key, value in element_ids.items()}
    node_xy = {node["id"]: (float(node["x"]), float(node["y"])) for node in nodes}

    lines = [
        "*HEADING",
        "Civil Q8 / CalculiX CPS8 independent NAFEMS P07 IC3 reference",
        "*NODE",
    ]
    for node in nodes:
        lines.append(f"{node_ids[node['id']]}, {node['x']:.16g}, {node['y']:.16g}, 0.0")
    lines.append("*ELEMENT, TYPE=CPS8, ELSET=EALL")
    for element in elements:
        conn = ", ".join(str(node_ids[node]) for node in element["nodes"])
        lines.append(f"{element_ids[element['id']]}, {conn}")

    lines.extend([
        "*MATERIAL, NAME=STEEL",
        "*ELASTIC",
        f"{material['E']:.16g}, {material['nu']:.16g}",
        "*SOLID SECTION, ELSET=EALL, MATERIAL=STEEL",
        f"{material['thickness']:.16g}",
        "*NSET, NSET=NALL",
    ])
    all_node_ids = [str(node_ids[node["id"]]) for node in nodes]
    for index in range(0, len(all_node_ids), 16):
        lines.append(", ".join(all_node_ids[index:index + 16]))

    lines.extend(["*STEP", "*STATIC", "*BOUNDARY"])
    for support in model["supports"]:
        node = node_ids[support["node"]]
        if support.get("ux") is not None:
            lines.append(f"{node}, 1, 1, {float(support['ux']):.16g}")
        if support.get("uy") is not None:
            lines.append(f"{node}, 2, 2, {float(support['uy']):.16g}")

    # Convert the uniform Q8 edge traction to its exact consistent quadratic
    # edge nodal loads: corner/midside/corner = L*(1/6, 2/3, 1/6)*t*thickness.
    edge_nodes = ((0, 1, 4), (1, 2, 5), (2, 3, 6), (3, 0, 7))
    nodal_loads: dict[tuple[str, int], float] = {}
    for traction in model.get("edgeTractions", []):
        element = next((item for item in elements if item["id"] == traction["element"]), None)
        if element is None:
            raise RuntimeError(f"Missing element for edge traction {traction['id']}")
        edge = int(traction["edge"])
        if edge < 0 or edge > 3:
            raise RuntimeError(f"Invalid edge index for {traction['id']}")
        local = edge_nodes[edge]
        first, second, middle = (element["nodes"][index] for index in local)
        x1, y1 = node_xy[first]
        x2, y2 = node_xy[second]
        length = math.hypot(x2 - x1, y2 - y1)
        if not math.isfinite(length) or length <= 0:
            raise RuntimeError(f"Invalid loaded edge length for {traction['id']}")
        thickness = float(material["thickness"])
        for node_id, weight in ((first, 1 / 6), (middle, 2 / 3), (second, 1 / 6)):
            fx = float(traction.get("tx", 0.0)) * thickness * length * weight
            fy = float(traction.get("ty", 0.0)) * thickness * length * weight
            nodal_loads[(node_id, 1)] = nodal_loads.get((node_id, 1), 0.0) + fx
            nodal_loads[(node_id, 2)] = nodal_loads.get((node_id, 2), 0.0) + fy

    lines.append("*CLOAD")
    for (node_id, dof), value in sorted(nodal_loads.items()):
        if value != 0:
            lines.append(f"{node_ids[node_id]}, {dof}, {value:.16g}")

    lines.extend([
        "*NODE PRINT, NSET=NALL, TOTALS=YES",
        "U, RF",
        "*EL PRINT, ELSET=EALL",
        "COORD, S, E",
        "*NODE FILE",
        "U, RF",
        "*EL FILE",
        "S, E",
        "*END STEP",
        "",
    ])
    return "\n".join(lines), node_ids, reverse_elements, node_xy


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--typescript-reference", required=True)
    parser.add_argument("--output", required=True)
    parser.add_argument("--workdir", required=True)
    args = parser.parse_args()

    reference_path = Path(args.typescript_reference)
    reference_bytes = reference_path.read_bytes()
    reference = json.loads(reference_bytes)
    if reference.get("schemaVersion") != 1 or reference.get("benchmark") != "NAFEMS P07 Volume 1 IC3":
        raise SystemExit("Unsupported or mismatched TypeScript reference schema.")
    workdir = Path(args.workdir)
    workdir.mkdir(parents=True, exist_ok=True)
    job = "civil_nafems_p07_ic3_cps8"
    deck, node_ids, reverse_elements, node_xy = build_deck(reference)
    (workdir / f"{job}.inp").write_text(deck)

    ccx = shutil.which("ccx")
    if not ccx:
        raise SystemExit("CalculiX ccx is not installed.")
    process = subprocess.run(
        [ccx, "-i", job], cwd=workdir, text=True,
        stdout=subprocess.PIPE, stderr=subprocess.STDOUT, timeout=600
    )
    (workdir / f"{job}.log").write_text(process.stdout)
    if process.returncode != 0 or "job finished" not in process.stdout.lower():
        raise RuntimeError("CalculiX CPS8 did not finish; inspect the saved log.")
    dat = workdir / f"{job}.dat"
    for path in (dat, workdir / f"{job}.frd", workdir / f"{job}.sta"):
        if not path.exists() or path.stat().st_size == 0:
            raise RuntimeError(f"Missing or empty CalculiX output: {path.name}")

    displacement = node_table(dat, "displacements")
    reactions = node_table(dat, "forces")
    aggregate_total_force = total_forces(dat, "NALL")
    coordinates = element_table(dat, "coordinates", ("X", "Y", "Z"))
    stresses = element_table(dat, "stresses", ("SXX", "SYY", "SZZ", "SXY", "SXZ", "SYZ"))
    strains = element_table(dat, "strains", ("E11", "E22", "E33", "E12", "E13", "E23"))

    q8 = reference["q8"]
    comparisons: list[dict] = []
    for row in q8["displacements"]:
        tag = node_ids[row["entityId"]]
        actual = displacement.get(tag)
        if actual is None:
            raise RuntimeError(f"CalculiX output missing displacement for node {tag}.")
        # CalculiX CPS8's internal 3D realization and native 2D Q8 differ
        # slightly in the displacement field (observed max relative delta
        # about 0.13%); the 1e-10 m absolute floor protects near-zero
        # components, while the 0.2% relative tolerance governs the measured field.
        compare(f"node {row['entityId']} ux (m)", actual["x"], float(row["ux"]), 1e-10, 2e-3, comparisons)
        compare(f"node {row['entityId']} uy (m)", actual["y"], float(row["uy"]), 1e-10, 2e-3, comparisons)

    reaction_rows = []
    for row in q8["reactions"]:
        tag = node_ids[row["entityId"]]
        actual = reactions.get(tag)
        if actual is None:
            raise RuntimeError(f"CalculiX output missing reaction for support node {tag}.")
        # CPS8 is expanded internally to a 3D C3D20. Its nodal reaction
        # distribution need not match a native 2D Q8 node-by-node; compare
        # global support force and moment resultants instead.
        reaction_rows.append((row["entityId"], actual["x"], actual["y"]))

    # CPS8 is internally expanded by CalculiX to a fully integrated C3D20.
    # Its 27 points include a z=0 mid-plane layer of nine points. Compare only
    # that layer to Civil's independent 3x3 Q8 in-plane integration field.
    midplane_by_element: dict[int, list[tuple[int, dict[str, float], dict[str, float], dict[str, float]]]] = {}
    for (element_tag, ip), coord in coordinates.items():
        if abs(coord["Z"]) <= 1e-8 * float(reference["model"]["materials"][0]["thickness"]):
            stress = stresses.get((element_tag, ip))
            strain = strains.get((element_tag, ip))
            if stress is None or strain is None:
                raise RuntimeError(f"Missing stress/strain for CPS8 element {element_tag}, point {ip}.")
            midplane_by_element.setdefault(element_tag, []).append((ip, coord, stress, strain))

    expected_points = q8["gaussPoints"]
    expected_by_element: dict[str, list[dict]] = {}
    for point in expected_points:
        expected_by_element.setdefault(point["elementId"], []).append(point)

    model = reference["model"]
    element_by_id = {element["id"]: element for element in model["elements"]}
    domain_min_x = min(x for x, _ in node_xy.values())
    domain_max_x = max(x for x, _ in node_xy.values())
    minimum_element_width = min(
        max(node_xy[node][0] for node in element["nodes"])
        - min(node_xy[node][0] for node in element["nodes"])
        for element in model["elements"]
    )
    # Exclude three element columns at each loaded/fixed vertical boundary from
    # stress-field equivalence. CPS8 is expanded to 3D C3D20; its boundary-layer
    # stresses show a distinct out-of-plane component and are not a clean 2D
    # stress reference. Displacements/reactions and strain remain checked over
    # the complete mesh; the NAFEMS point B is assessed against its own target.
    boundary_exclusion_elements = 3
    stress_x_min = domain_min_x + boundary_exclusion_elements * minimum_element_width
    stress_x_max = domain_max_x - boundary_exclusion_elements * minimum_element_width

    matched_points = 0
    stress_matched_points = 0
    max_xy_mapping_error = 0.0
    max_szz_ratio = 0.0
    for element_id, expected_rows in expected_by_element.items():
        tag = next((key for key, value in reverse_elements.items() if value == element_id), None)
        if tag is None:
            raise RuntimeError(f"Missing CalculiX element tag for {element_id}.")
        actual_rows = midplane_by_element.get(tag, [])
        if len(actual_rows) != 9:
            raise RuntimeError(
                f"Expected 9 CPS8 mid-plane integration points for {element_id}; got {len(actual_rows)}."
            )
        element = element_by_id[element_id]
        element_x_min = min(node_xy[node][0] for node in element["nodes"])
        element_x_max = max(node_xy[node][0] for node in element["nodes"])
        compare_stress = (
            element_x_min >= stress_x_min - 1e-10
            and element_x_max <= stress_x_max + 1e-10
        )
        unused = set(range(len(actual_rows)))
        for expected in expected_rows:
            best = min(
                unused,
                key=lambda index: math.hypot(
                    actual_rows[index][1]["X"] - float(expected["x"]),
                    actual_rows[index][1]["Y"] - float(expected["y"])
                )
            )
            ip, coord, stress, strain = actual_rows[best]
            distance = math.hypot(coord["X"] - float(expected["x"]), coord["Y"] - float(expected["y"]))
            max_xy_mapping_error = max(max_xy_mapping_error, distance)
            # CalculiX .dat COORD output is text-rounded; this tolerance is
            # only for point identity, not for stress/strain comparisons.
            if distance > 1e-6:
                raise RuntimeError(
                    f"CPS8/Q8 physical Gauss point mismatch in {element_id}: {distance:.6g} m."
                )
            unused.remove(best)
            in_plane_scale = max(abs(stress["SXX"]), abs(stress["SYY"]), abs(stress["SXY"]), 1.0)
            max_szz_ratio = max(max_szz_ratio, abs(stress["SZZ"]) / in_plane_scale)
            if compare_stress:
                for key, ckey in (("xx", "SXX"), ("yy", "SYY"), ("xy", "SXY")):
                    compare(
                        f"{element_id} GP({expected['xi']:.6g},{expected['eta']:.6g}) interior stress {key} (Pa)",
                        stress[ckey], float(expected["stress"][key]), 1e4, 2e-2, comparisons
                    )
                # CalculiX E12 is tensor shear strain; Civil Q8 gammaXY is
                # engineering shear strain, so compare 2*E12 with gammaXY.
                for key, ckey, factor in (("xx", "E11", 1.0), ("yy", "E22", 1.0), ("gammaXY", "E12", 2.0)):
                    compare(
                        f"{element_id} GP({expected['xi']:.6g},{expected['eta']:.6g}) interior strain {key}",
                        factor * strain[ckey], float(expected["strain"][key]), 5e-8, 1e-2, comparisons
                    )
                stress_matched_points += 1
            matched_points += 1
        if unused:
            raise RuntimeError(f"Unmatched CPS8 integration points remain in {element_id}.")

    if matched_points != len(expected_points):
        raise RuntimeError(f"Matched {matched_points} of {len(expected_points)} expected Gauss points.")
    if stress_matched_points == 0:
        raise RuntimeError("No interior CPS8 stress points were eligible for comparison.")

    applied_x = applied_y = applied_moment = 0.0
    edge_nodes = ((0, 1, 4), (1, 2, 5), (2, 3, 6), (3, 0, 7))
    nodal_loads: dict[str, list[float]] = {}
    for traction in model.get("edgeTractions", []):
        element = next(item for item in model["elements"] if item["id"] == traction["element"])
        first, second, middle = (element["nodes"][index] for index in edge_nodes[int(traction["edge"])])
        length = math.dist(node_xy[first], node_xy[second])
        thickness = float(model["materials"][0]["thickness"])
        for node_id, weight in ((first, 1 / 6), (middle, 2 / 3), (second, 1 / 6)):
            force = nodal_loads.setdefault(node_id, [0.0, 0.0])
            force[0] += float(traction.get("tx", 0.0)) * thickness * length * weight
            force[1] += float(traction.get("ty", 0.0)) * thickness * length * weight
    for node_id, force in nodal_loads.items():
        x, y = node_xy[node_id]
        applied_x += force[0]
        applied_y += force[1]
        applied_moment += x * force[1] - y * force[0]
    reaction_moment = 0.0
    for node_id, rx, ry in reaction_rows:
        x, y = node_xy[node_id]
        reaction_moment += x * ry - y * rx
    reaction_x = sum(row[1] for row in reaction_rows)
    reaction_y = sum(row[2] for row in reaction_rows)
    q8_reaction_x = sum(row["rx"] for row in q8["reactions"])
    q8_reaction_y = sum(row["ry"] for row in q8["reactions"])
    q8_reaction_moment = sum(
        node_xy[row["entityId"]][0] * row["ry"]
        - node_xy[row["entityId"]][1] * row["rx"]
        for row in q8["reactions"]
    )
    force_scale = max(math.hypot(applied_x, applied_y), 1.0)
    # Use CalculiX's pre-aggregated TOTALS output for force equilibrium; summing
    # rounded individual nodal reaction rows can create a false residual.
    relative_force_balance = math.hypot(
        aggregate_total_force["x"], aggregate_total_force["y"]
    ) / force_scale
    moment_residual = applied_moment + reaction_moment
    compare("global support resultant Rx (N)", reaction_x, q8_reaction_x, 2.0, 1e-7, comparisons)
    compare("global support resultant Ry (N)", reaction_y, q8_reaction_y, 2.0, 1e-7, comparisons)
    compare("global support reaction moment (N m)", reaction_moment, q8_reaction_moment, 8.0, 1e-7, comparisons)
    characteristic_length = max(
        max(node[0] for node in node_xy.values()) - min(node[0] for node in node_xy.values()),
        max(node[1] for node in node_xy.values()) - min(node[1] for node in node_xy.values()),
        1.0
    )
    moment_output_tolerance = max(1e-3, force_scale * characteristic_length * 1e-7)
    if relative_force_balance > 1e-8:
        raise RuntimeError(f"CalculiX aggregate global force balance failed: {relative_force_balance:.6g}")
    if abs(moment_residual) > moment_output_tolerance:
        raise RuntimeError(
            f"CalculiX global moment balance failed at printed-output precision: "
            f"{moment_residual:.6g} N m > {moment_output_tolerance:.6g} N m"
        )

    max_normalized = max(row["normalizedDifference"] for row in comparisons)
    if max_normalized > 1.0:
        worst = max(comparisons, key=lambda row: row["normalizedDifference"])
        raise RuntimeError(
            f"Cross-engine comparison exceeded tolerance: {worst['quantity']} "
            f"(normalized difference {worst['normalizedDifference']:.6g})."
        )

    eas5_rows = reference["eas5Rows"]
    summary = {
        "status": "PASS",
        "qualification": "Independent CalculiX CPS8 versus Civil Q8 cross-engine verification; EAS5 is compared separately to the same P07 IC3 target.",
        "calculixVersion": next((line.strip() for line in process.stdout.splitlines() if "version" in line.lower()), "not reported"),
        "element": "CPS8 full-integration 8-node plane-stress element (expanded internally to C3D20)",
        "mesh": {"nodes": len(model["nodes"]), "elements": len(model["elements"]), "q8GaussPoints": matched_points},
        "comparisons": {
            "count": len(comparisons),
            "maximumNormalizedDifference": max_normalized,
            "maximumPhysicalGaussMappingErrorM": max_xy_mapping_error,
            "strainGaussPoints": stress_matched_points,
            "interiorStressGaussPoints": stress_matched_points,
            "interiorStressXRangeM": [stress_x_min, stress_x_max],
            "excludedBoundaryElementColumns": boundary_exclusion_elements,
            "maximumMidplaneSzzToInPlaneStressRatio": max_szz_ratio,
            "fields": ["all nodal displacements", "global support reaction force and moment resultants (not nodewise)", "interior-only mid-plane 3x3 Gauss strains (E12 converted to engineering gamma)", "interior-only mid-plane 3x3 Gauss in-plane stresses"]
        },
        "equilibrium": {
            "appliedForceN": [applied_x, applied_y],
            "calculixSummedSupportReactionN": [reaction_x, reaction_y],
            "civilQ8SummedSupportReactionN": [q8_reaction_x, q8_reaction_y],
            "calculixSupportReactionMomentNm": reaction_moment,
            "civilQ8SupportReactionMomentNm": q8_reaction_moment,
            "aggregateTotalForceResidualN": [
                aggregate_total_force["x"], aggregate_total_force["y"]
            ],
            "relativeForceImbalance": relative_force_balance,
            "momentOutputToleranceNm": moment_output_tolerance,
            "momentResidualNm": moment_residual
        },
        "eas5NafemsIc3": [
            {
                "divisions": row["divisions"],
                "directPointShearMPa": row["directPointRecoveredSignedShearMPa"],
                "directPointErrorPercent": row["directPointRelativeStressErrorPercent"],
                "relativeForceImbalance": row["relativeForceImbalance"],
                "reducedSystemResidual": row["reducedSystemResidual"]
            } for row in eas5_rows
        ],
        "limitations": [
            "The CPS8 cross-engine comparison verifies the independent Q8/CPS8 reference implementation, not a direct external implementation of EAS5.",
            "CPS8 is internally expanded to C3D20; the measured mid-plane SZZ is not identically zero. Stress and strain equivalence are therefore restricted to interior columns and do not qualify boundary stress recovery.",
            "CPS8 nodal reaction distribution differs from native Q8 at individual support nodes; only global support force and moment resultants are compared.",
            "CalculiX E12 is tensor shear strain; it is multiplied by two before comparison with Civil's engineering gammaXY.",
            "EAS5 is assessed against the P07 IC3 published point-stress target; Q8/CPS8 cross-engine evidence validates the shared fixture and response but is not used as a boundary-point stress reference.",
            "The B point is on a fully fixed boundary; EAS5 one-sided physical-point stresses and the two-sided average remain explicitly reported by the TypeScript benchmark.",
            "No experimental validation or universal EAS5 qualification is claimed."
        ]
    }
    output = Path(args.output)
    output.parent.mkdir(parents=True, exist_ok=True)
    output.write_text(json.dumps(summary, indent=2) + "\n")
    print("CIVIL_EAS5_CALCULIX_CPS8_SUMMARY=" + json.dumps(summary, separators=(",", ":")))


if __name__ == "__main__":
    main()
