#!/usr/bin/env python3
"""S4 mesh sensitivity study for the Autodesk Robot IC6 RTD reconstruction.

This is an independent convergence study, not a claim of exact NAFEMS P07
reproduction. Boundary conditions are applied to every node on each radial
edge so that the constraints remain geometrically equivalent as the mesh is
refined.
"""
from pathlib import Path
import json, math, re, shutil, subprocess

HERE = Path(__file__).resolve().parent
R0, R1 = 10.0, 11.0
LOAD = -5.0e6 / math.sqrt(2.0)
TARGET = -53.2
LEVELS = [(16, 2), (32, 4), (64, 8), (128, 16)]


def node_id(k, j, nrad):
    return k * (nrad + 1) + j + 1


def append_nset(lines, name, node_ids):
    """Write CalculiX NSET data with no more than 16 entries on any line."""
    lines.append(f"*NSET, NSET={name}")
    for start in range(0, len(node_ids), 16):
        chunk = node_ids[start:start + 16]
        lines.append(", ".join(map(str, chunk)))


def build_mesh(nth, nrad):
    nodes = {}
    for k in range(nth + 1):
        theta = math.radians(45.0 * k / nth)
        for j in range(nrad + 1):
            radius = R0 + (R1 - R0) * j / nrad
            nodes[node_id(k, j, nrad)] = (
                radius * math.cos(theta), radius * math.sin(theta), 0.0
            )
    elements = []
    for k in range(nth):
        for j in range(nrad):
            # Counter-clockwise ordering, consistent with the baseline Q4 mesh.
            elements.append((
                node_id(k + 1, j + 1, nrad),
                node_id(k + 1, j, nrad),
                node_id(k, j, nrad),
                node_id(k, j + 1, nrad),
            ))
    edge0 = [node_id(0, j, nrad) for j in range(nrad + 1)]
    edge45 = [node_id(nth, j, nrad) for j in range(nrad + 1)]
    target = node_id(0, 0, nrad)
    loaded = node_id(nth, nrad, nrad)
    return nodes, elements, edge0, edge45, target, loaded


def area(conn, nodes):
    xy = [nodes[n][:2] for n in conn]
    return 0.5 * sum(
        xy[i][0] * xy[(i + 1) % 4][1] -
        xy[(i + 1) % 4][0] * xy[i][1] for i in range(4)
    )


def make_deck(nth, nrad, job):
    nodes, elements, edge0, edge45, target, loaded = build_mesh(nth, nrad)
    lines = ["*HEADING", f"IC6 S4 mesh sensitivity {nth}x{nrad}", "*NODE"]
    for nid, xyz in sorted(nodes.items()):
        lines.append(f"{nid}, {xyz[0]:.12f}, {xyz[1]:.12f}, {xyz[2]:.12f}")
    lines.append("*ELEMENT, TYPE=S4, ELSET=EALL")
    for eid, conn in enumerate(elements, 1):
        lines.append(f"{eid}, " + ", ".join(map(str, conn)))
    lines += ["*MATERIAL, NAME=STEEL", "*ELASTIC", "2.10E11, 0.3",
              "*SHELL SECTION, ELSET=EALL, MATERIAL=STEEL", "1.0",
              ]
    append_nset(lines, "EDGE0", edge0)
    append_nset(lines, "EDGE45", edge45)
    lines += ["*BOUNDARY", "EDGE0, 2, 3, 0.0", "EDGE0, 4, 6, 0.0",
              "EDGE45, 3, 6, 0.0"]
    for n in edge45:
        lines += ["*EQUATION", "2", f"{n}, 1, 1.0, {n}, 2, -1.0"]
    lines += ["*STEP", "*STATIC", "*CLOAD",
              f"{loaded}, 1, {LOAD:.12f}", f"{loaded}, 2, {LOAD:.12f}",
              "*NODE FILE", "U, RF", "*EL FILE", "S, E",
              "*EL PRINT, ELSET=EALL", "S", "*END STEP", ""]
    (HERE / f"{job}.inp").write_text("\n".join(lines))
    return nodes, elements, edge0, edge45, target, loaded


def parse_frd(path):
    blocks, current, labels = {}, None, []
    coords = {}
    in_coordinates = True
    for line in path.read_text(errors="replace").splitlines():
        rec = line[:3]
        if rec == " -4":
            in_coordinates = False
            current = line[5:13].strip().upper()
            labels = []
            blocks.setdefault(current, {})
        elif rec == " -5" and current:
            label = line[5:13].strip().upper()
            if label and label != "ALL":
                labels.append(label)
        elif rec == " -1":
            try:
                nid = int(line[3:13])
                values = [float(line[13 + 12*i:25 + 12*i].strip().replace("D", "E"))
                          for i in range(3 if in_coordinates else len(labels))]
                if in_coordinates:
                    coords[nid] = tuple(values)
                elif current and len(values) == len(labels):
                    blocks[current][nid] = dict(zip(labels, values))
            except (ValueError, IndexError):
                continue
        elif rec == " -3":
            in_coordinates = False
            current = None
    blocks["_COORDS"] = coords
    return blocks


def map_xy(coords, point):
    x, y = point[:2]
    return [nid for nid, xyz in coords.items()
            if abs(xyz[0] - x) < 2e-5 and abs(xyz[1] - y) < 2e-5]


def summed_force(force_block, node_ids):
    rows = [force_block[n] for n in node_ids if n in force_block]
    return [sum(row.get(k, 0.0) for row in rows) for k in ("F1", "F2")]


def parse_dat_integration_stresses(path):
    """Parse CalculiX *EL PRINT S rows: element, integration point, six stresses."""
    lines = path.read_text(errors="replace").splitlines()
    header = next((i for i, line in enumerate(lines)
                   if re.search(r"stresses\s*\(elem,\s*integ\.pnt\.", line, re.I)), None)
    if header is None:
        raise RuntimeError(str(path.name) + ": integration-point stress heading not found")
    rows = []
    number = re.compile(r"^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[EeDd][+-]?\d+)?$")
    for line in lines[header + 1:]:
        fields = line.split()
        if len(fields) < 8:
            if rows and (not fields or not fields[0].lstrip("+-").isdigit()):
                break
            continue
        if not fields[0].isdigit() or not fields[1].isdigit():
            if rows:
                break
            continue
        vals = fields[:8]
        if not all(number.match(v) for v in vals):
            continue
        vals = [v.replace("D", "E").replace("d", "e") for v in vals]
        rows.append({"element": int(vals[0]), "integration_point": int(vals[1]),
                     "SXX": float(vals[2]), "SYY": float(vals[3]),
                     "SZZ": float(vals[4]), "SXY": float(vals[5]),
                     "SXZ": float(vals[6]), "SYZ": float(vals[7])})
    if not rows:
        raise RuntimeError(str(path.name) + ": no integration-point stress rows parsed")
    return rows

def run_level(nth, nrad):
    job = f"ic6_s4_mesh_{nth}x{nrad}"
    nodes, elements, edge0, edge45, target_id, loaded_id = make_deck(nth, nrad, job)
    areas = [area(e, nodes) for e in elements]
    if min(areas) <= 0:
        raise RuntimeError(f"{job}: non-positive element area")
    proc = subprocess.run(["ccx", "-i", job], cwd=HERE, text=True,
                          stdout=subprocess.PIPE, stderr=subprocess.STDOUT, timeout=600)
    (HERE / f"{job}.log").write_text(proc.stdout)
    if proc.returncode != 0 or "job finished" not in proc.stdout.lower():
        raise RuntimeError(f"{job} did not finish")
    for ext in ("frd", "dat", "sta"):
        p = HERE / f"{job}.{ext}"
        if not p.exists() or p.stat().st_size == 0:
            raise RuntimeError(f"{job}: missing output {p.name}")
    blocks = parse_frd(HERE / f"{job}.frd")
    coords, stress = blocks["_COORDS"], blocks.get("STRESS", {})
    target_nodes = map_xy(coords, nodes[target_id])
    vals = [stress[n]["SYY"] for n in target_nodes if n in stress and "SYY" in stress[n]]
    if not vals:
        raise RuntimeError(f"{job}: no SYY result mapped to target D")
    target_pa = sum(vals) / len(vals)
    dat_path = HERE / f"{job}.dat"
    dat_rows = parse_dat_integration_stresses(dat_path)
    adjacent_elements = [eid for eid, conn in enumerate(elements, 1) if target_id in conn]
    adjacent_rows = [row for row in dat_rows if row["element"] in adjacent_elements]
    if not adjacent_rows:
        raise RuntimeError(f"{job}: no integration-point stresses found in elements adjacent to D")
    ip_syy = [row["SYY"] for row in adjacent_rows]
    # Recover reactions from FRD and remove the applied CLOAD at the loaded
    # MPC node before checking the support resultant.
    force = blocks.get("FORC", {})
    support_nodes = sorted(set(edge0 + edge45))
    reaction_sum = [0.0, 0.0]
    reaction_rows = {}
    for original_node in support_nodes:
        mapped = map_xy(coords, nodes[original_node])
        if not mapped:
            raise RuntimeError(f"{job}: FRD coordinate mapping missed support node {original_node}")
        fx, fy = summed_force(force, mapped)
        if original_node == loaded_id:
            fx -= LOAD
            fy -= LOAD
        reaction_rows[str(original_node)] = [fx, fy]
        reaction_sum[0] += fx
        reaction_sum[1] += fy
    force_balance_error = math.hypot(
        reaction_sum[0] - abs(LOAD), reaction_sum[1] - abs(LOAD)
    ) / math.hypot(LOAD, LOAD)
    if force_balance_error > 0.02:
        raise RuntimeError(
            f"{job}: support force balance error {force_balance_error:.4%} exceeds 2%"
        )

    dat_info = {
        "file": dat_path.name,
        "bytes": dat_path.stat().st_size,
        "parsed_integration_point_rows": len(dat_rows),
        "elements_adjacent_to_D": adjacent_elements,
        "adjacent_D_integration_points": len(adjacent_rows),
        "adjacent_D_Syy_MPa_min": min(ip_syy) / 1e6,
        "adjacent_D_Syy_MPa_max": max(ip_syy) / 1e6,
        "adjacent_D_Syy_MPa_mean": sum(ip_syy) / len(ip_syy) / 1e6,
        "output_type": "Parsed *EL PRINT S integration-point stresses",
    }
    return {
        "mesh_nth_nrad": [nth, nrad],
        "nodes": len(nodes),
        "elements": len(elements),
        "minimum_signed_area_m2": min(areas),
        "maximum_signed_area_m2": max(areas),
        "target_D_original_node": target_id,
        "target_D_frd_nodes": target_nodes,
        "target_Syy_MPa_FRD_extrapolated": target_pa / 1e6,
        "reference_Syy_MPa": TARGET,
        "relative_difference_percent": abs(target_pa/1e6 - TARGET) / abs(TARGET) * 100,
        "integration_point_output": dat_info,
        "FRD_minus_adjacent_IP_mean_MPa": target_pa / 1e6 - dat_info["adjacent_D_Syy_MPa_mean"],
        "support_reaction_nodes": len(support_nodes),
        "support_reaction_sum_N": reaction_sum,
        "support_reactions_by_node_N": reaction_rows,
        "relative_force_balance_error": force_balance_error,
        "job_finished": True,
    }


def main():
    if not shutil.which("ccx"):
        raise SystemExit("CalculiX executable ccx is not installed")
    report = {
        "solver": "CalculiX",
        "model": "Autodesk Robot IC6 RTD reconstruction",
        "qualification": "EXPERIMENTAL",
        "mesh_study": "S4 shell; uniform angular/radial refinement; all radial-edge nodes constrained",
        "boundary_conditions": {
            "theta_0": "U2=U3=0 and rotations 4..6=0",
            "theta_45": "U3=0 and rotations 4..6=0; equation U1=U2 at every edge node",
            "load": "5 MN radial inward at outer theta=45 degree node",
        },
        "runs": [],
    }
    for nth, nrad in LEVELS:
        report["runs"].append(run_level(nth, nrad))
    (HERE / "calculix_ic6_mesh_sensitivity.json").write_text(
        json.dumps(report, indent=2) + "\n"
    )
    print(json.dumps(report, indent=2))


if __name__ == "__main__":
    main()
