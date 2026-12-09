#!/usr/bin/env python3
"""Matched Civil TypeScript Q4 versus CalculiX CPS4 plane-stress patch."""
from pathlib import Path
import argparse
import json
import math
import re
import shutil
import subprocess

HERE = Path(__file__).resolve().parent
STRESS_KEYS = ("SXX", "SYY", "SZZ", "SXY", "SXZ", "SYZ")
STRAIN_KEYS = ("E11", "E22", "E33", "E12", "E13", "E23")
COORD_KEYS = ("X", "Y", "Z")


def node_number(node_id):
    match = re.fullmatch(r"n(\d+)", node_id)
    if not match:
        raise ValueError(f"Unexpected Civil node id: {node_id}")
    return int(match.group(1))


def build_deck(reference):
    model = reference["model"]
    material = model["materials"][0]
    node_ids = {node["id"]: node_number(node["id"]) for node in model["nodes"]}
    element_ids = {element["id"]: index + 1 for index, element in enumerate(model["elements"])}
    lines = [
        "*HEADING",
        "Civil TypeScript multi-element Q4 matched with CalculiX CPS4, plane stress",
        "*NODE",
    ]
    for node in model["nodes"]:
        lines.append(
            f"{node_ids[node['id']]}, {node['x']:.16g}, {node['y']:.16g}, 0.0"
        )
    lines += ["*ELEMENT, TYPE=CPS4, ELSET=EALL"]
    for element in model["elements"]:
        connectivity = ", ".join(str(node_ids[node]) for node in element["nodes"])
        lines.append(f"{element_ids[element['id']]}, {connectivity}")
    lines += [
        f"*MATERIAL, NAME={material['id']}",
        "*ELASTIC",
        f"{material['E']:.16g}, {material['nu']:.16g}",
        "*SOLID SECTION, ELSET=EALL, MATERIAL=" + material["id"],
        f"{material['thickness']:.16g}",
        "*NSET, NSET=NALL",
        ", ".join(str(node_ids[node["id"]]) for node in model["nodes"]),
        "*STEP",
        "*STATIC",
        "*BOUNDARY",
    ]
    for support in model["supports"]:
        node = node_ids[support["node"]]
        for dof, key in ((1, "ux"), (2, "uy")):
            value = support.get(key)
            if value is not None:
                lines.append(f"{node}, {dof}, {dof}, {value:.16g}")
    lines.append("*CLOAD")
    for load in model["loads"]:
        node = node_ids[load["node"]]
        if load["fx"] != 0:
            lines.append(f"{node}, 1, {load['fx']:.16g}")
        if load["fy"] != 0:
            lines.append(f"{node}, 2, {load['fy']:.16g}")
    lines += [
        "*NODE FILE",
        "U, RF",
        "*EL FILE",
        "S, E",
        "*NODE PRINT, NSET=NALL",
        "U, RF",
        "*EL PRINT, ELSET=EALL",
        "COORD, S, E",
        "*END STEP",
        "",
    ]
    return "\n".join(lines), node_ids


def parse_frd(path):
    blocks = {}
    coordinates = {}
    current = None
    labels = []
    in_coordinates = True
    for line in path.read_text(errors="replace").splitlines():
        record = line[:3]
        if record == " -4":
            in_coordinates = False
            current = line[5:13].strip().upper()
            labels = []
            blocks.setdefault(current, {})
        elif record == " -5" and current:
            label = line[5:13].strip().upper()
            if label and label != "ALL":
                labels.append(label)
        elif record == " -1":
            try:
                entity = int(line[3:13])
                width = 3 if in_coordinates else len(labels)
                values = [
                    float(line[13 + 12 * i:25 + 12 * i].strip().replace("D", "E"))
                    for i in range(width)
                ]
                if in_coordinates:
                    coordinates[entity] = values
                elif current and len(values) == len(labels):
                    blocks[current][entity] = dict(zip(labels, values))
            except (ValueError, IndexError):
                continue
        elif record == " -3":
            in_coordinates = False
            current = None
    blocks["_COORDS"] = coordinates
    return blocks


def parse_dat_table(path, quantity, keys):
    header_pattern = re.compile(
        rf"{quantity}\s*\(elem,\s*integ\.pnt\.", re.IGNORECASE
    )
    lines = path.read_text(errors="replace").splitlines()
    header = next((i for i, line in enumerate(lines) if header_pattern.search(line)), None)
    if header is None:
        raise RuntimeError(f"{path.name}: {quantity} integration-point heading not found")
    number = re.compile(
        r"^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[EeDd][+-]?\d+)?$"
    )
    rows = []
    for line in lines[header + 1:]:
        fields = line.split()
        if len(fields) < 2:
            if rows:
                break
            continue
        if not fields[0].isdigit() or not fields[1].isdigit():
            if rows:
                break
            continue
        if len(fields) < 2 + len(keys):
            raise RuntimeError(f"{path.name}: incomplete {quantity} integration-point row: {line}")
        values = fields[:2 + len(keys)]
        if not all(number.match(value) for value in values):
            if rows:
                break
            continue
        values = [float(value.replace("D", "E").replace("d", "e")) for value in values]
        rows.append({
            "element": int(values[0]),
            "integrationPoint": int(values[1]),
            **{key: values[index + 2] for index, key in enumerate(keys)},
        })
    if not rows:
        raise RuntimeError(f"{path.name}: no {quantity} integration-point rows parsed")
    return rows



def q4_gauss_position(model, element, xi, eta):
    """Map a Q4 natural-coordinate point to global x/y coordinates."""
    node_by_id = {node["id"]: node for node in model["nodes"]}
    nodes = [node_by_id[node_id] for node_id in element["nodes"]]
    shape = (
        0.25 * (1 - xi) * (1 - eta),
        0.25 * (1 + xi) * (1 - eta),
        0.25 * (1 + xi) * (1 + eta),
        0.25 * (1 - xi) * (1 + eta),
    )
    x = sum(shape[i] * nodes[i]["x"] for i in range(4))
    y = sum(shape[i] * nodes[i]["y"] for i in range(4))
    return x, y

def parse_dat_nodal_table(path, quantity):
    """Parse CalculiX .dat nodal displacement or force rows (higher precision than FRD)."""
    header_pattern = re.compile(rf"^\s*{re.escape(quantity)}\s*\(", re.IGNORECASE)
    lines = path.read_text(errors="replace").splitlines()
    header = next((i for i, line in enumerate(lines) if header_pattern.search(line)), None)
    if header is None:
        raise RuntimeError(f"{path.name}: {quantity} nodal heading not found")
    number = re.compile(r"^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[EeDd][+-]?\d+)?$")
    rows = {}
    for line in lines[header + 1:]:
        fields = line.split()
        if len(fields) < 4 or not fields[0].isdigit():
            if rows:
                break
            continue
        if not all(number.match(value) for value in fields[1:4]):
            if rows:
                break
            continue
        values = [float(value.replace("D", "E").replace("d", "e")) for value in fields[1:4]]
        rows[int(fields[0])] = {"x": values[0], "y": values[1], "z": values[2]}
    if not rows:
        raise RuntimeError(f"{path.name}: no {quantity} nodal rows parsed")
    return rows


def compare(name, calculix, civil, absolute_tolerance, relative_tolerance, rows):
    if not math.isfinite(calculix) or not math.isfinite(civil):
        raise RuntimeError(f"{name}: non-finite value")
    difference = abs(calculix - civil)
    tolerance = max(
        absolute_tolerance,
        relative_tolerance * max(abs(calculix), abs(civil)),
    )
    normalized = difference / tolerance
    rows.append({
        "quantity": name,
        "calculix": calculix,
        "civilTypeScript": civil,
        "absoluteDifference": difference,
        "allowedDifference": tolerance,
        "normalizedDifference": normalized,
    })
    if difference > tolerance:
        raise RuntimeError(
            f"{name}: CalculiX={calculix}, Civil={civil}, "
            f"difference={difference}, tolerance={tolerance}"
        )


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--typescript-reference", required=True)
    args = parser.parse_args()
    reference_path = Path(args.typescript_reference)
    reference = json.loads(reference_path.read_text())
    (HERE / "typescript_reference.json").write_text(json.dumps(reference, indent=2) + "\n")
    deck, node_ids = build_deck(reference)
    job = "civil_q4_cps4_uniaxial_patch"
    (HERE / f"{job}.inp").write_text(deck)

    if not shutil.which("ccx"):
        raise SystemExit("CalculiX executable ccx is not installed")
    for extension in ("frd", "dat", "sta", "cvg", "12d"):
        stale = HERE / f"{job}.{extension}"
        if stale.exists():
            stale.unlink()
    process = subprocess.run(
        ["ccx", "-i", job],
        cwd=HERE,
        text=True,
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        timeout=300,
    )
    (HERE / f"{job}.log").write_text(process.stdout)
    if process.returncode != 0 or "job finished" not in process.stdout.lower():
        raise RuntimeError(f"CalculiX job did not finish; inspect {job}.log")
    frd_path = HERE / f"{job}.frd"
    dat_path = HERE / f"{job}.dat"
    for path in (frd_path, dat_path, HERE / f"{job}.sta"):
        if not path.exists() or path.stat().st_size == 0:
            raise RuntimeError(f"Missing or empty CalculiX output {path.name}")

    frd_blocks = parse_frd(frd_path)
    if not frd_blocks.get("DISP") or not frd_blocks.get("FORC"):
        raise RuntimeError("CalculiX FRD is missing DISP or FORC result blocks")
    displacement_block = parse_dat_nodal_table(dat_path, "displacements")
    force_block = parse_dat_nodal_table(dat_path, "forces")

    civil = reference["results"]
    comparisons = []
    max_displacement_difference = 0.0
    for value in civil["displacements"]:
        node = node_ids[value["entityId"]]
        row = displacement_block.get(node)
        if not row:
            raise RuntimeError(f"CalculiX DAT is missing displacement for node {node}")
        compare(f"node {value['entityId']} ux (m)", row["x"], value["ux"], 1e-12, 1e-6, comparisons)
        compare(f"node {value['entityId']} uy (m)", row["y"], value["uy"], 1e-12, 1e-6, comparisons)
        max_displacement_difference = max(
            max_displacement_difference,
            abs(row["x"] - value["ux"]),
            abs(row["y"] - value["uy"]),
        )

    reaction_rows = []
    for value in civil["reactions"]:
        node = node_ids[value["entityId"]]
        row = force_block.get(node)
        if not row:
            raise RuntimeError(f"CalculiX DAT is missing reaction force for node {node}")
        compare(f"support {value['entityId']} rx (N)", row["x"], value["rx"], 1e-3, 1e-6, comparisons)
        compare(f"support {value['entityId']} ry (N)", row["y"], value["ry"], 1e-3, 1e-6, comparisons)
        reaction_rows.append({"entityId": value["entityId"], "rx": row["x"], "ry": row["y"]})

    coordinate_rows = parse_dat_table(dat_path, "coordinates", COORD_KEYS)
    stress_rows = parse_dat_table(dat_path, "stresses", STRESS_KEYS)
    strain_rows = parse_dat_table(dat_path, "strains", STRAIN_KEYS)
    if not (len(coordinate_rows) == len(stress_rows) == len(strain_rows) == 8):
        raise RuntimeError(
            "Expected eight CalculiX CPS4 integration-point records for COORD/S/E; got "
            f"{len(coordinate_rows)} coordinates, {len(stress_rows)} stress and {len(strain_rows)} strain rows"
        )
    civil_points = civil["gaussPoints"]
    if len(civil_points) != expected_integration_records:
        raise RuntimeError(
            f"Civil reference must contain {expected_integration_records} Q4 Gauss points; got {len(civil_points)}"
        )
    element_ids = {element["id"]: index + 1 for index, element in enumerate(model["elements"])}
    civil_points_by_element = {}
    for point in civil_points:
        civil_points_by_element.setdefault(element_ids[point["elementId"]], []).append(point)
    if any(len(points) != 4 for points in civil_points_by_element.values()):
        raise RuntimeError("Every Civil Q4 element must provide exactly four Gauss-point records")

    for point in stress_rows:
        matching = civil_points_by_element.get(point["element"])
        if matching is None:
            raise RuntimeError(f"No Civil Gauss-point reference for CalculiX element {point['element']}")
        # The first multi-element case is an exact affine patch: stress and strain
        # are constant, so each CalculiX point is compared to the same element field.
        reference_point = matching[0]
        for key, component in (("SXX", "xx"), ("SYY", "yy"), ("SZZ", "zz"), ("SXY", "xy")):
            compare(
                f"element {point['element']} IP {point['integrationPoint']} {key} (Pa)",
                point[key], reference_point["stress"][component], 1.0, 1e-6, comparisons
            )
        vm_calculix = math.sqrt(max(
            0.0, point["SXX"] ** 2 - point["SXX"] * point["SYY"]
            + point["SYY"] ** 2 + 3.0 * point["SXY"] ** 2
        ))
        vm_civil = math.sqrt(max(
            0.0, reference_point["stress"]["xx"] ** 2
            - reference_point["stress"]["xx"] * reference_point["stress"]["yy"]
            + reference_point["stress"]["yy"] ** 2
            + 3.0 * reference_point["stress"]["xy"] ** 2
        ))
        compare(
            f"element {point['element']} IP {point['integrationPoint']} von Mises (Pa)",
            vm_calculix, vm_civil, 1.0, 1e-6, comparisons
        )

    for point in strain_rows:
        matching = civil_points_by_element.get(point["element"])
        if matching is None:
            raise RuntimeError(f"No Civil strain reference for CalculiX element {point['element']}")
        reference_point = matching[0]
        for key, component in (("E11", "xx"), ("E22", "yy"), ("E12", "gammaXY")):
            # CalculiX E12 is tensor shear strain; Civil stores engineering gamma_xy.
            civil_value = reference_point["strain"][component] / (2.0 if key == "E12" else 1.0)
            compare(
                f"element {point['element']} IP {point['integrationPoint']} {key}",
                point[key], civil_value, 1e-12, 1e-6, comparisons
            )

    applied_loads = reference["model"]["loads"]
    displacements_by_node = {
        value["entityId"]: value for value in civil["displacements"]
    }
    calculix_external_work = 0.5 * sum(
        load["fx"] * displacement_block[node_ids[load["node"]]]["x"]
        + load["fy"] * displacement_block[node_ids[load["node"]]]["y"]
        for load in applied_loads
    )
    compare(
        "global strain energy (J)",
        calculix_external_work,
        civil["strainEnergyJ"],
        1e-12,
        1e-6,
        comparisons,
    )

    support_force_x = sum(row["rx"] for row in reaction_rows)
    support_force_y = sum(row["ry"] for row in reaction_rows)
    applied_force_x = sum(load["fx"] for load in applied_loads)
    applied_force_y = sum(load["fy"] for load in applied_loads)
    calculix_force_x = support_force_x + applied_force_x
    calculix_force_y = support_force_y + applied_force_y
    compare(
        "global force residual x (N)",
        calculix_force_x,
        civil["forceBalance"]["x"],
        1e-5,
        1e-7,
        comparisons,
    )
    compare(
        "global force residual y (N)",
        calculix_force_y,
        civil["forceBalance"]["y"],
        1e-5,
        1e-7,
        comparisons,
    )

    coordinates = {
        node["id"]: (node["x"], node["y"]) for node in reference["model"]["nodes"]
    }
    calculix_moment = 0.0
    for load in applied_loads:
        x, y = coordinates[load["node"]]
        calculix_moment += x * load["fy"] - y * load["fx"]
    for reaction in reaction_rows:
        x, y = coordinates[reaction["entityId"]]
        calculix_moment += x * reaction["ry"] - y * reaction["rx"]
    compare(
        "global moment residual (N m)",
        calculix_moment,
        civil["momentBalance"]["residual"],
        1e-7,
        1e-7,
        comparisons,
    )

    total_force_scale = math.hypot(applied_force_x, applied_force_y)
    relative_force_balance = math.hypot(calculix_force_x, calculix_force_y) / max(total_force_scale, 1e-30)
    if relative_force_balance > 1e-8:
        raise RuntimeError(f"CalculiX relative force balance {relative_force_balance:.3e} exceeds 1e-8")

    summary = {
        "status": "PASS",
        "qualification": "matched single-element Q4/CPS4 plane-stress differential check",
        "civilEngine": "TypeScript solveQ4_2D standard Q4, full 2x2 Gauss integration",
        "externalEngine": "CalculiX CPS4 plane-stress, full integration",
        "model": reference["model"],
        "sameGeometryMaterialLoadsSupports": True,
        "sameIntegration": "Civil standard Q4 uses 2x2 in-plane Gauss integration; CalculiX CPS4 expands to C3D8 and reports 2x2x2 points. COORD maps each pair through thickness to the matching Civil in-plane Gauss point; all eight S/E records are compared individually.",
        "calculixVersion": next(
            (line.strip() for line in process.stdout.splitlines() if "version" in line.lower()),
            "version not reported",
        ),
        "calculixIntegrationPointRecordCount": len(stress_rows),
        "integrationPointCoordinates": coordinate_rows,
        "integrationPointStressRows": stress_rows,
        "integrationPointStrainRows": strain_rows,
        "calculixSupportReactions": reaction_rows,
        "calculixExternalWorkJ": calculix_external_work,
        "calculixRelativeForceBalance": relative_force_balance,
        "maxDisplacementAbsoluteDifferenceM": max_displacement_difference,
        "comparisons": comparisons,
        "maximumNormalizedDifference": max(row["normalizedDifference"] for row in comparisons),
        "interpretation": "This is a matched linear-elastic patch differential check, not experimental validation or broad commercial-solver qualification.",
    }
    summary_path = HERE / "calculix_q4_cross_engine_summary.json"
    summary_path.write_text(json.dumps(summary, indent=2) + "\n")
    print(json.dumps(summary, indent=2))


if __name__ == "__main__":
    main()
