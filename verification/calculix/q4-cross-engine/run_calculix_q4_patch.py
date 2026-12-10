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


def build_deck(reference, plane_stress_compliant=False):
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
        *(
            [
                "*ELASTIC, TYPE=ENGINEERING CONSTANTS",
                f"{material['E']:.16g}, {material['E']:.16g}, {material['E']:.16g}, {material['nu']:.16g}, 1e-6, 1e-6, {material['E'] / (2 * (1 + material['nu'])):.16g}, 1e-4",
                "1e-4",
            ] if plane_stress_compliant else [
                "*ELASTIC",
                f"{material['E']:.16g}, {material['nu']:.16g}",
            ]
        ),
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
        "*NODE PRINT, NSET=NALL, TOTALS=YES",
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


def parse_dat_total_forces(path, nset):
    """Parse CalculiX's pre-aggregated TOTALS force vector."""
    header_pattern = re.compile(
        rf"^\\s*total forces\\s*\\(fx,fy,fz\\)\\s+for set\\s+{re.escape(nset)}\\b",
        re.IGNORECASE,
    )
    lines = path.read_text(errors="replace").splitlines()
    header = next((i for i, line in enumerate(lines) if header_pattern.search(line)), None)
    if header is None:
        raise RuntimeError(f"{path.name}: total forces heading for set {nset} not found")
    number = re.compile(r"^[+-]?(?:\\d+(?:\\.\\d*)?|\\.\\d+)(?:[EeDd][+-]?\\d+)?$")
    for line in lines[header + 1:]:
        fields = line.split()
        if len(fields) >= 3 and all(number.match(value) for value in fields[:3]):
            values = [float(value.replace("D", "E").replace("d", "e")) for value in fields[:3]]
            return {"x": values[0], "y": values[1], "z": values[2]}
    raise RuntimeError(f"{path.name}: total force vector for set {nset} not found")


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
    # Keep collecting the full field even when one quantity is outside tolerance.
    # The caller writes a diagnostic summary before returning a failed exit code.


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--typescript-reference", required=True)
    parser.add_argument("--job-name", default="civil_q4_cps4_uniaxial_patch")
    parser.add_argument("--plane-stress-compliant", action="store_true")
    args = parser.parse_args()
    if not re.fullmatch(r"[a-z0-9_]+", args.job_name):
        raise SystemExit("--job-name must contain only lowercase letters, digits and underscores")
    reference_path = Path(args.typescript_reference)
    reference = json.loads(reference_path.read_text())
    job = args.job_name
    (HERE / f"{job}_typescript_reference.json").write_text(json.dumps(reference, indent=2) + "\n")
    deck, node_ids = build_deck(reference, plane_stress_compliant=args.plane_stress_compliant)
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
    # Use CalculiX's aggregate TOTALS row for equilibrium. Summing individually
    # printed nodal RF rows can accumulate their text-rounding error.
    total_force = parse_dat_total_forces(dat_path, "NALL")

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

    model = reference["model"]
    coordinate_rows = parse_dat_table(dat_path, "coordinates", COORD_KEYS)
    stress_rows = parse_dat_table(dat_path, "stresses", STRESS_KEYS)
    strain_rows = parse_dat_table(dat_path, "strains", STRAIN_KEYS)
    expected_integration_records = 8 * len(model["elements"])
    if not (
        len(coordinate_rows) == len(stress_rows) == len(strain_rows) == expected_integration_records
    ):
        raise RuntimeError(
            f"Expected {expected_integration_records} CalculiX CPS4 records for COORD/S/E; got "
            f"{len(coordinate_rows)} coordinates, {len(stress_rows)} stress and {len(strain_rows)} strain rows"
        )

    civil_points = civil["gaussPoints"]
    if len(civil_points) != 4 * len(model["elements"]):
        raise RuntimeError(
            f"Expected four Civil Q4 Gauss points per element; got {len(civil_points)}"
        )
    element_ids = {
        element["id"]: index + 1 for index, element in enumerate(model["elements"])
    }
    element_by_calc_id = {
        number: next(element for element in model["elements"] if element_ids[element["id"]] == number)
        for number in element_ids.values()
    }
    material_by_id = {material["id"]: material for material in model["materials"]}
    civil_points_by_element = {}
    for point in civil_points:
        civil_points_by_element.setdefault(point["elementId"], []).append(point)
    if any(len(civil_points_by_element.get(element["id"], [])) != 4 for element in model["elements"]):
        raise RuntimeError("Every Civil Q4 element must provide exactly four Gauss-point records")

    # CPS4 expands to C3D8: two through-thickness points for each of the
    # four in-plane Q4 Gauss points. Use COORD to map physical locations;
    # do not rely on DAT row order or compare only element averages.
    coordinate_tolerance = 5e-7 * max(
        1.0,
        max(node["x"] for node in model["nodes"]) - min(node["x"] for node in model["nodes"]),
        max(node["y"] for node in model["nodes"]) - min(node["y"] for node in model["nodes"]),
    )
    point_counts = {
        (element["id"], index): 0
        for element in model["elements"] for index in range(4)
    }
    coordinate_to_civil = {}
    for coordinate in coordinate_rows:
        calc_element = element_by_calc_id.get(coordinate["element"])
        if calc_element is None:
            raise RuntimeError(f"CalculiX returned unknown element number {coordinate['element']}")
        material = material_by_id[calc_element["material"]]
        candidates = []
        for index, civil_point in enumerate(civil_points_by_element[calc_element["id"]]):
            x, y = q4_gauss_position(
                model, calc_element, civil_point["xi"], civil_point["eta"]
            )
            distance = math.hypot(coordinate["X"] - x, coordinate["Y"] - y)
            candidates.append((distance, index, civil_point))
        distance, index, civil_point = min(candidates, key=lambda item: item[0])
        if distance > coordinate_tolerance:
            raise RuntimeError(
                f"CalculiX element {coordinate['element']} IP {coordinate['integrationPoint']} "
                f"does not map to a Civil Q4 Gauss point; xy distance={distance:.3e}"
            )
        expected_z = material["thickness"] / (2 * math.sqrt(3))
        if abs(abs(coordinate["Z"]) - expected_z) > coordinate_tolerance:
            raise RuntimeError(
                f"Unexpected CPS4 through-thickness coordinate {coordinate['Z']} "
                f"for element {calc_element['id']}; expected +/-{expected_z}"
            )
        key = (coordinate["element"], coordinate["integrationPoint"])
        if key in coordinate_to_civil:
            raise RuntimeError(f"Duplicate CalculiX COORD record for integration point {key}")
        coordinate_to_civil[key] = civil_point
        point_counts[(calc_element["id"], index)] += 1

    if any(count != 2 for count in point_counts.values()):
        raise RuntimeError(
            "Each in-plane Q4 Gauss point must map to two CPS4 through-thickness points; "
            f"observed counts={point_counts}"
        )

    stress_by_key = {
        (row["element"], row["integrationPoint"]): row for row in stress_rows
    }
    strain_by_key = {
        (row["element"], row["integrationPoint"]): row for row in strain_rows
    }
    if len(stress_by_key) != expected_integration_records or len(strain_by_key) != expected_integration_records:
        raise RuntimeError("Duplicate CalculiX element/integration-point result keys")

    # CPS4 expands to C3D8: compare thickness-averaged in-plane results to 2D Q4.
    # Preserve raw per-layer S/E and SZZ in the summary as diagnostics.
    records_by_civil_point = {}
    for coordinate in coordinate_rows:
        key = (coordinate["element"], coordinate["integrationPoint"])
        civil_point = coordinate_to_civil[key]
        stress_point = stress_by_key.get(key)
        strain_point = strain_by_key.get(key)
        if stress_point is None or strain_point is None:
            raise RuntimeError(f"Missing CalculiX S/E record for integration point {key}")
        bucket_key = (civil_point["elementId"], civil_point["xi"], civil_point["eta"])
        bucket = records_by_civil_point.setdefault(
            bucket_key, {"civil": civil_point, "stress": [], "strain": []}
        )
        bucket["stress"].append(stress_point)
        bucket["strain"].append(strain_point)

    max_abs_szz = 0.0
    for bucket_key, bucket in records_by_civil_point.items():
        civil_point = bucket["civil"]
        if len(bucket["stress"]) != 2 or len(bucket["strain"]) != 2:
            raise RuntimeError(f"Expected two thickness records for {bucket_key}")
        avg_stress = {
            component: sum(row[component] for row in bucket["stress"]) / 2.0
            for component in ("SXX", "SYY", "SZZ", "SXY")
        }
        avg_strain = {
            component: sum(row[component] for row in bucket["strain"]) / 2.0
            for component in ("E11", "E22", "E12")
        }
        max_abs_szz = max(max_abs_szz, *(abs(row["SZZ"]) for row in bucket["stress"]))
        element_number = element_ids[civil_point["elementId"]]
        point_number = civil_points_by_element[civil_point["elementId"]].index(civil_point) + 1
        for output_key, component in (("SXX", "xx"), ("SYY", "yy"), ("SXY", "xy")):
            compare(
                f"element {element_number} in-plane IP {point_number} {output_key} (Pa)",
                avg_stress[output_key], civil_point["stress"][component],
                1.0, 1e-6, comparisons
            )
        vm_calculix = math.sqrt(max(
            0.0, avg_stress["SXX"] ** 2 - avg_stress["SXX"] * avg_stress["SYY"]
            + avg_stress["SYY"] ** 2 + 3.0 * avg_stress["SXY"] ** 2
        ))
        vm_civil = math.sqrt(max(
            0.0, civil_point["stress"]["xx"] ** 2
            - civil_point["stress"]["xx"] * civil_point["stress"]["yy"]
            + civil_point["stress"]["yy"] ** 2
            + 3.0 * civil_point["stress"]["xy"] ** 2
        ))
        compare(
            f"element {element_number} in-plane IP {point_number} von Mises (Pa)",
            vm_calculix, vm_civil, 1.0, 1e-6, comparisons
        )
        for output_key, component in (("E11", "xx"), ("E22", "yy"), ("E12", "gammaXY")):
            civil_value = civil_point["strain"][component] / (2.0 if output_key == "E12" else 1.0)
            compare(
                f"element {element_number} in-plane IP {point_number} {output_key}",
                avg_strain[output_key], civil_value, 1e-12, 1e-6, comparisons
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

    # Retain the sum of individually rounded nodal rows as a diagnostic only.
    # The acceptance metric uses CalculiX's internally aggregated TOTALS row.
    support_force_x = sum(row["rx"] for row in reaction_rows)
    support_force_y = sum(row["ry"] for row in reaction_rows)
    applied_force_x = sum(load["fx"] for load in applied_loads)
    applied_force_y = sum(load["fy"] for load in applied_loads)
    row_force_residual_x = support_force_x + applied_force_x
    row_force_residual_y = support_force_y + applied_force_y
    calculix_force_x = total_force["x"]
    calculix_force_y = total_force["y"]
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
    row_sum_relative_force_balance = math.hypot(row_force_residual_x, row_force_residual_y) / max(total_force_scale, 1e-30)
    force_balance_passed = relative_force_balance <= 1e-8

    summary = {
        "status": "PASS" if (
            all(row["normalizedDifference"] <= 1.0 for row in comparisons)
            and force_balance_passed
        ) else "FAIL",
        "forceBalanceCriterionPassed": force_balance_passed,
        "qualification": "matched multi-element Q4/CPS4 plane-stress differential check",
        "civilEngine": "TypeScript solveQ4_2D standard Q4, full 2x2 Gauss integration",
        "externalEngine": "CalculiX CPS4 plane-stress, full integration",
        "model": reference["model"],
        "sameGeometryMaterialLoadsSupports": True,
        "sameIntegration": "Civil standard Q4 uses 2x2 in-plane Gauss integration; CalculiX CPS4 expands to C3D8 and reports 2x2x2 points per element. COORD maps each through-thickness pair to the matching Civil in-plane Gauss point; the two thickness records are averaged for in-plane stress, von Mises and strain. Raw per-layer values remain in the summary.",
        "planeStressCompliantOrthotropicWorkaround": args.plane_stress_compliant,
        "maxAbsoluteCalculixSzzPa": max_abs_szz,
        "calculixMaterialMode": "orthotropic plane-stress-compliant diagnostic" if args.plane_stress_compliant else "isotropic CPS4 baseline",
        "calculixVersion": next(
            (line.strip() for line in process.stdout.splitlines() if "version" in line.lower()),
            "version not reported",
        ),
        "calculixIntegrationPointRecordCount": len(stress_rows),
        "integrationPointCoordinates": coordinate_rows,
        "integrationPointStressRows": stress_rows,
        "integrationPointStrainRows": strain_rows,
        "calculixSupportReactions": reaction_rows,
        "calculixAggregateNodalForceTotalN": total_force,
        "calculixNodalRowSumForceResidualN": {
            "x": row_force_residual_x,
            "y": row_force_residual_y,
        },
        "calculixRelativeForceBalanceFromNodalRows": row_sum_relative_force_balance,
        "forceBalanceSource": "CalculiX NODE PRINT TOTALS=YES aggregate over NALL; individual row sum is diagnostic only because printed rows are rounded.",
        "calculixExternalWorkJ": calculix_external_work,
        "calculixRelativeForceBalance": relative_force_balance,
        "maxDisplacementAbsoluteDifferenceM": max_displacement_difference,
        "comparisons": comparisons,
        "maximumNormalizedDifference": max(row["normalizedDifference"] for row in comparisons),
        "interpretation": "This is a matched linear-elastic patch differential check, not experimental validation or broad commercial-solver qualification.",
    }
    summary_path = HERE / f"{job}_summary.json"
    summary_path.write_text(json.dumps(summary, indent=2) + "\n")
    print(json.dumps(summary, indent=2))
    if not force_balance_passed:
        raise RuntimeError(
            f"CalculiX relative force balance {relative_force_balance:.3e} exceeds 1e-8"
        )
    failed = [row for row in comparisons if row["normalizedDifference"] > 1.0]
    if failed:
        worst = max(failed, key=lambda row: row["normalizedDifference"])
        raise RuntimeError(
            f"{len(failed)} of {len(comparisons)} comparisons exceeded tolerance; "
            f"worst: {worst['quantity']} normalized difference={worst['normalizedDifference']:.6g}"
        )


if __name__ == "__main__":
    main()
