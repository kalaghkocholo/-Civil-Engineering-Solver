#!/usr/bin/env python3
"""Independent CalculiX CPS8 cross-engine verification for the Cook membrane."""

from __future__ import annotations

import argparse
import hashlib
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
        rows[int(fields[0])] = dict(zip(("x", "y", "z"), map(numeric, fields[1:4])))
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
            values = list(map(numeric, fields[:3]))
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
        rows[(int(fields[0]), int(fields[1]))] = dict(zip(keys, map(numeric, fields[2:needed])))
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
    nodes, elements, material = model["nodes"], model["elements"], model["materials"][0]
    node_ids = {node["id"]: index + 1 for index, node in enumerate(nodes)}
    element_ids = {element["id"]: index + 1 for index, element in enumerate(elements)}
    reverse_elements = {value: key for key, value in element_ids.items()}
    node_xy = {node["id"]: (float(node["x"]), float(node["y"])) for node in nodes}
    lines = [
        "*HEADING",
        "Civil Cook membrane Q8 / CalculiX CPS8 independent cross-engine verification",
        "*NODE",
    ]
    for node in nodes:
        lines.append(f"{node_ids[node['id']]}, {node['x']:.16g}, {node['y']:.16g}, 0.0")
    lines.append("*ELEMENT, TYPE=CPS8, ELSET=EALL")
    for element in elements:
        lines.append(f"{element_ids[element['id']]}, " + ", ".join(str(node_ids[node]) for node in element["nodes"]))
    lines.extend([
        "*MATERIAL, NAME=COOK",
        "*ELASTIC",
        f"{material['E']:.16g}, {material['nu']:.16g}",
        "*SOLID SECTION, ELSET=EALL, MATERIAL=COOK",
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

    # Exact consistent load for a uniform quadratic edge traction:
    # corner / midside / corner = 1/6 / 2/3 / 1/6.
    edge_nodes = ((0, 1, 4), (1, 2, 5), (2, 3, 6), (3, 0, 7))
    nodal_loads: dict[tuple[str, int], float] = {}
    for traction in model.get("edgeTractions", []):
        element = next((item for item in elements if item["id"] == traction["element"]), None)
        if element is None:
            raise RuntimeError(f"Missing element for edge traction {traction['id']}")
        edge = int(traction["edge"])
        if edge not in range(4):
            raise RuntimeError(f"Invalid edge index for {traction['id']}")
        first, second, middle = (element["nodes"][index] for index in edge_nodes[edge])
        length = math.dist(node_xy[first], node_xy[second])
        if not math.isfinite(length) or length <= 0:
            raise RuntimeError(f"Invalid loaded edge length for {traction['id']}")
        thickness = float(material["thickness"])
        for node_id, weight in ((first, 1 / 6), (middle, 2 / 3), (second, 1 / 6)):
            nodal_loads[(node_id, 1)] = nodal_loads.get((node_id, 1), 0.0) + float(traction.get("tx", 0.0)) * thickness * length * weight
            nodal_loads[(node_id, 2)] = nodal_loads.get((node_id, 2), 0.0) + float(traction.get("ty", 0.0)) * thickness * length * weight
    lines.append("*CLOAD")
    for (node_id, dof), value in sorted(nodal_loads.items()):
        if value:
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
    if reference.get("schemaVersion") != 1 or reference.get("benchmark") != "Cook membrane":
        raise SystemExit("Unsupported or mismatched Cook TypeScript reference schema.")
    convention = reference["convention"]
    if convention != {
        "geometry": [[0, 0], [48, 44], [48, 60], [0, 44]],
        "formulation": "plane-stress", "E": 1, "nu": 1 / 3, "thickness": 1,
        "leftEdge": "ux=uy=0", "rightEdgeTraction": [0, 1 / 16],
        "totalVerticalResultant": 1, "literatureTipUy": 23.9642, "literatureValueIsExact": False
    }:
        raise SystemExit("Cook material/geometry/load convention differs from the predeclared fixture.")
    workdir = Path(args.workdir)
    workdir.mkdir(parents=True, exist_ok=True)
    job = "civil_cook_membrane_cps8"
    deck, node_ids, reverse_elements, node_xy = build_deck(reference)
    deck_path = workdir / f"{job}.inp"
    deck_path.write_text(deck)
    ccx = shutil.which("ccx")
    if not ccx:
        raise SystemExit("CalculiX ccx is not installed.")
    process = subprocess.run(
        [ccx, "-i", job], cwd=workdir, text=True,
        stdout=subprocess.PIPE, stderr=subprocess.STDOUT, timeout=600
    )
    (workdir / f"{job}.log").write_text(process.stdout)
    if process.returncode != 0 or "job finished" not in process.stdout.lower():
        raise RuntimeError("CalculiX Cook CPS8 did not finish; inspect the saved log.")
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
    displacement_error_sq = displacement_reference_sq = 0.0
    max_nodal_vector_error = max_reference_vector = 0.0
    for row in q8["displacements"]:
        tag = node_ids[row["entityId"]]
        actual = displacement.get(tag)
        if actual is None:
            raise RuntimeError(f"CalculiX output missing displacement for node {tag}.")
        dx = actual["x"] - float(row["ux"])
        dy = actual["y"] - float(row["uy"])
        displacement_error_sq += dx * dx + dy * dy
        reference_vector = math.hypot(float(row["ux"]), float(row["uy"]))
        max_reference_vector = max(max_reference_vector, reference_vector)
        max_nodal_vector_error = max(max_nodal_vector_error, math.hypot(dx, dy))
        displacement_reference_sq += reference_vector * reference_vector
    displacement_relative_l2 = math.sqrt(displacement_error_sq / max(displacement_reference_sq, 1e-300))

    reaction_rows = []
    for row in q8["reactions"]:
        tag = node_ids[row["entityId"]]
        actual = reactions.get(tag)
        if actual is None:
            raise RuntimeError(f"CalculiX output missing support reaction for node {tag}.")
        reaction_rows.append((row["entityId"], actual["x"], actual["y"]))

    # CPS8 is internally expanded by CalculiX; retain only the z=0 integration layer.
    midplane_by_element: dict[int, list[tuple[int, dict[str, float], dict[str, float], dict[str, float]]]] = {}
    for (element_tag, ip), coord in coordinates.items():
        if abs(coord["Z"]) <= 1e-8 * float(convention["thickness"]):
            stress, strain = stresses.get((element_tag, ip)), strains.get((element_tag, ip))
            if stress is None or strain is None:
                raise RuntimeError(f"Missing mid-plane stress/strain for element {element_tag}, point {ip}.")
            midplane_by_element.setdefault(element_tag, []).append((ip, coord, stress, strain))

    expected_by_element: dict[str, list[dict]] = {}
    for point in q8["gaussPoints"]:
        expected_by_element.setdefault(point["elementId"], []).append(point)
    model = reference["model"]
    element_by_id = {element["id"]: element for element in model["elements"]}
    domain_min_x = min(x for x, _ in node_xy.values())
    domain_max_x = max(x for x, _ in node_xy.values())
    widths = [
        max(node_xy[node][0] for node in element["nodes"]) - min(node_xy[node][0] for node in element["nodes"])
        for element in model["elements"]
    ]
    minimum_element_width = min(widths)
    # Predeclared: omit two element columns next to each vertical boundary from
    # stress comparison; displacement and global equilibrium remain full-domain.
    boundary_exclusion_columns = 2
    stress_x_min = domain_min_x + boundary_exclusion_columns * minimum_element_width
    stress_x_max = domain_max_x - boundary_exclusion_columns * minimum_element_width
    matched_points = stress_points = 0
    max_mapping_error = max_szz_ratio = max_interior_szz_ratio = 0.0
    stress_error_sq = stress_reference_sq = 0.0
    strain_error_sq = strain_reference_sq = 0.0
    max_abs_stress_error = max_reference_stress = 0.0
    max_abs_strain_error = max_reference_strain = 0.0
    for element_id, expected_rows in expected_by_element.items():
        tag = next((key for key, value in reverse_elements.items() if value == element_id), None)
        if tag is None:
            raise RuntimeError(f"Missing CalculiX element tag for {element_id}")
        actual_rows = midplane_by_element.get(tag, [])
        if len(actual_rows) != 9:
            raise RuntimeError(f"Expected 9 CPS8 mid-plane integration points for {element_id}; got {len(actual_rows)}")
        element = element_by_id[element_id]
        ex_min = min(node_xy[node][0] for node in element["nodes"])
        ex_max = max(node_xy[node][0] for node in element["nodes"])
        compare_stress = ex_min >= stress_x_min - 1e-10 and ex_max <= stress_x_max + 1e-10
        unused = set(range(len(actual_rows)))
        for expected in expected_rows:
            best = min(unused, key=lambda index: math.hypot(
                actual_rows[index][1]["X"] - float(expected["x"]),
                actual_rows[index][1]["Y"] - float(expected["y"])
            ))
            ip, coord, stress, strain = actual_rows[best]
            distance = math.hypot(coord["X"] - float(expected["x"]), coord["Y"] - float(expected["y"]))
            max_mapping_error = max(max_mapping_error, distance)
            # .dat COORD values are text-rounded; this is a point-identity tolerance only.
            # It does not alter or relax any displacement, stress, strain, force or moment tolerance.
            if distance > 1e-5:
                raise RuntimeError(f"Physical Gauss-point mismatch in {element_id}: {distance:.6g}")
            unused.remove(best)
            in_plane_scale = max(abs(stress["SXX"]), abs(stress["SYY"]), abs(stress["SXY"]), 1e-12)
            max_szz_ratio = max(max_szz_ratio, abs(stress["SZZ"]) / in_plane_scale)
            if compare_stress:
                max_interior_szz_ratio = max(max_interior_szz_ratio, abs(stress["SZZ"]) / in_plane_scale)
                for key, ckey in (("xx", "SXX"), ("yy", "SYY"), ("xy", "SXY")):
                    actual_value = stress[ckey]
                    expected_value = float(expected["stress"][key])
                    difference = actual_value - expected_value
                    stress_error_sq += difference * difference
                    stress_reference_sq += expected_value * expected_value
                    max_abs_stress_error = max(max_abs_stress_error, abs(difference))
                    max_reference_stress = max(max_reference_stress, abs(expected_value))
                for key, ckey, factor in (("xx", "E11", 1.0), ("yy", "E22", 1.0), ("gammaXY", "E12", 2.0)):
                    actual_value = factor * strain[ckey]
                    expected_value = float(expected["strain"][key])
                    difference = actual_value - expected_value
                    strain_error_sq += difference * difference
                    strain_reference_sq += expected_value * expected_value
                    max_abs_strain_error = max(max_abs_strain_error, abs(difference))
                    max_reference_strain = max(max_reference_strain, abs(expected_value))
                stress_points += 1
            matched_points += 1
        if unused:
            raise RuntimeError(f"Unmatched CPS8 integration points remain in {element_id}")
    if matched_points != sum(map(len, expected_by_element.values())) or stress_points == 0:
        raise RuntimeError("Not all expected Gauss points were matched or no interior stress points were compared.")

    stress_relative_l2 = math.sqrt(stress_error_sq / max(stress_reference_sq, 1e-300))
    strain_relative_l2 = math.sqrt(strain_error_sq / max(strain_reference_sq, 1e-300))
    max_nodal_vector_error_relative = max_nodal_vector_error / max(max_reference_vector, 1e-300)
    # Componentwise relative errors are ill-conditioned for near-zero components.
    # Compare complete fields in L2, while retaining maximum absolute deviations as diagnostics.
    if displacement_relative_l2 > 5e-3 or max_nodal_vector_error_relative > 5e-4:
        raise RuntimeError(
            f"Displacement field comparison failed: L2={displacement_relative_l2:.6g}, "
            f"max-vector/global={max_nodal_vector_error_relative:.6g}"
        )
    if stress_relative_l2 > 3e-2:
        raise RuntimeError(f"Interior stress-field relative L2 error failed: {stress_relative_l2:.6g}")
    if strain_relative_l2 > 2e-2:
        raise RuntimeError(f"Interior strain-field relative L2 error failed: {strain_relative_l2:.6g}")
    if max_mapping_error > 1e-5:
        raise RuntimeError(f"Physical Gauss-point identity tolerance failed: {max_mapping_error:.6g} > 1e-5")

    # Independently integrate the consistent nodal loads and their moment.
    edge_nodes = ((0, 1, 4), (1, 2, 5), (2, 3, 6), (3, 0, 7))
    nodal_loads: dict[str, list[float]] = {}
    for traction in model.get("edgeTractions", []):
        element = next(item for item in model["elements"] if item["id"] == traction["element"])
        first, second, middle = (element["nodes"][index] for index in edge_nodes[int(traction["edge"])])
        length = math.dist(node_xy[first], node_xy[second])
        for node_id, weight in ((first, 1 / 6), (middle, 2 / 3), (second, 1 / 6)):
            force = nodal_loads.setdefault(node_id, [0.0, 0.0])
            force[0] += float(traction.get("tx", 0.0)) * convention["thickness"] * length * weight
            force[1] += float(traction.get("ty", 0.0)) * convention["thickness"] * length * weight
    applied_x = applied_y = applied_moment = 0.0
    for node_id, force in nodal_loads.items():
        x, y = node_xy[node_id]
        applied_x += force[0]
        applied_y += force[1]
        applied_moment += x * force[1] - y * force[0]
    reaction_x = sum(row[1] for row in reaction_rows)
    reaction_y = sum(row[2] for row in reaction_rows)
    reaction_moment = sum(node_xy[node][0] * ry - node_xy[node][1] * rx for node, rx, ry in reaction_rows)
    q8_reaction_x = sum(row["rx"] for row in q8["reactions"])
    q8_reaction_y = sum(row["ry"] for row in q8["reactions"])
    q8_reaction_moment = sum(node_xy[row["entityId"]][0] * row["ry"] - node_xy[row["entityId"]][1] * row["rx"] for row in q8["reactions"])
    force_scale = max(math.hypot(applied_x, applied_y), 1.0)
    relative_force_imbalance = math.hypot(aggregate_total_force["x"], aggregate_total_force["y"]) / force_scale
    moment_residual = applied_moment + reaction_moment
    compare("global support resultant Rx", reaction_x, q8_reaction_x, 1e-7, 1e-5, comparisons)
    compare("global support resultant Ry", reaction_y, q8_reaction_y, 1e-7, 1e-5, comparisons)
    compare("global support reaction moment", reaction_moment, q8_reaction_moment, 1e-5, 1e-5, comparisons)
    if abs(applied_x) > 1e-10 or abs(applied_y - 1.0) > 1e-10:
        raise RuntimeError(f"Independent load resultant is not (0,1): {(applied_x, applied_y)}")
    if relative_force_imbalance > 1e-7:
        raise RuntimeError(f"CalculiX global force balance failed: {relative_force_imbalance:.6g}")
    moment_tolerance = max(1e-7, force_scale * 48.0 * 1e-6)
    if abs(moment_residual) > moment_tolerance:
        raise RuntimeError(f"CalculiX global moment balance failed: {moment_residual:.6g} > {moment_tolerance:.6g}")

    max_normalized = max(row["normalizedDifference"] for row in comparisons)
    if max_normalized > 1.0:
        worst = max(comparisons, key=lambda row: row["normalizedDifference"])
        raise RuntimeError(f"Comparison exceeded predeclared tolerance: {worst['quantity']} ({max_normalized:.6g})")

    tip_error = abs(float(q8["tipUy"]) - float(convention["literatureTipUy"])) / abs(float(convention["literatureTipUy"]))
    summary = {
        "schemaVersion": 1,
        "status": "PASS",
        "qualification": "Independent CalculiX CPS8 versus Civil Q8 cross-engine verification for the declared Cook fixture; not a direct EAS5 implementation.",
        "calculixVersion": next((line.strip() for line in process.stdout.splitlines() if "version" in line.lower()), "not reported"),
        "element": "CPS8 plane-stress element; CalculiX section/through-thickness realization recorded in solver output",
        "fixtureSha256": hashlib.sha256(reference_bytes).hexdigest(),
        "inputDeckSha256": hashlib.sha256(deck_path.read_bytes()).hexdigest(),
        "mesh": {"nodes": len(model["nodes"]), "elements": len(model["elements"]), "gaussPoints": matched_points},
        "fieldComparisons": {
            "displacement": {
                "relativeL2": displacement_relative_l2,
                "maximumNodalVectorDifference": max_nodal_vector_error,
                "maximumNodalVectorDifferenceRelativeToMaximumReference": max_nodal_vector_error_relative,
                "maximumReferenceNodalVectorMagnitude": max_reference_vector
            },
            "interiorStress": {
                "relativeL2": stress_relative_l2,
                "maximumAbsoluteComponentDifference": max_abs_stress_error,
                "maximumReferenceComponentMagnitude": max_reference_stress,
                "maximumAbsoluteDifferenceRelativeToMaximumReference": max_abs_stress_error / max(max_reference_stress, 1e-300)
            },
            "interiorStrain": {
                "relativeL2": strain_relative_l2,
                "maximumAbsoluteComponentDifference": max_abs_strain_error,
                "maximumReferenceComponentMagnitude": max_reference_strain,
                "maximumAbsoluteDifferenceRelativeToMaximumReference": max_abs_strain_error / max(max_reference_strain, 1e-300)
            }
        },
        "comparisons": {
            "count": len(comparisons),
            "maximumNormalizedDifference": max_normalized,
            "maximumPhysicalGaussMappingError": max_mapping_error,
            "interiorStressGaussPoints": stress_points,
            "excludedBoundaryElementColumns": boundary_exclusion_columns,
            "interiorStressXRange": [stress_x_min, stress_x_max],
            "maximumMidplaneSzzToInPlaneStressRatioAllDomain": max_szz_ratio,
            "maximumMidplaneSzzToInPlaneStressRatioInterior": max_interior_szz_ratio,
            "tolerances": {
                "physicalGaussPointIdentityAbsolute": 1e-5,
                "displacementField": {"relativeL2": 5e-3, "maximumNodalVectorDifferenceRelativeToMaximumReference": 5e-4},
                "interiorStressField": {"relativeL2": 3e-2},
                "interiorStrainField": {"relativeL2": 2e-2},
                "globalReactionResultants": {"absolute": 1e-7, "relative": 1e-5},
                "globalReactionMoment": {"absolute": 1e-5, "relative": 1e-5}
            }
        },
        "equilibrium": {
            "appliedForce": [applied_x, applied_y],
            "calculixSummedSupportReaction": [reaction_x, reaction_y],
            "civilQ8SummedSupportReaction": [q8_reaction_x, q8_reaction_y],
            "appliedMoment": applied_moment,
            "calculixSupportReactionMoment": reaction_moment,
            "civilQ8SupportReactionMoment": q8_reaction_moment,
            "aggregateTotalForceResidual": [aggregate_total_force["x"], aggregate_total_force["y"]],
            "relativeForceImbalance": relative_force_imbalance,
            "momentResidual": moment_residual,
            "momentTolerance": moment_tolerance
        },
        "literatureTarget": {
            "tipUyReference": convention["literatureTipUy"],
            "civilQ8TipUy": q8["tipUy"],
            "relativeDifference": tip_error,
            "isExactAnalyticalSolution": False
        },
        "limitations": [
            "CPS8/C3D20 cross-engine comparison is not a direct external EAS5 implementation.",
            "The literature tip displacement is a numerical reference, not an analytical exact solution.",
            "Stress and strain comparisons exclude two element columns near each vertical boundary; all nodal displacements and global force/moment resultants are still compared over the complete model.",
            "CalculiX tensor shear strain E12 is multiplied by two before comparison with engineering gammaXY.",
            "No experimental validation or universal EAS5 qualification is claimed."
        ]
    }
    output = Path(args.output)
    output.parent.mkdir(parents=True, exist_ok=True)
    output.write_text(json.dumps(summary, indent=2) + "\n")
    print("CIVIL_COOK_CALCULIX_CPS8_SUMMARY=" + json.dumps(summary, separators=(",", ":")))


if __name__ == "__main__":
    main()
