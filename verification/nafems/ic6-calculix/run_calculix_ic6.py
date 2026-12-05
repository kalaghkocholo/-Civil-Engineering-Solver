#!/usr/bin/env python3
"""Exploratory CalculiX reproduction of the Autodesk Robot IC6 RTD interpretation.

This is not asserted to be the original NAFEMS P07 disk model. Keep the Autodesk
S4 shell interpretation separate from the SOFiSTiK disk report until the original
P07 input and formulation are obtained.
"""
from pathlib import Path
import json, math, re, shutil, subprocess, tempfile

HERE = Path(__file__).resolve().parent
R0, RM, R1 = 10.0, 10.5, 11.0
NTH = 16
LOAD = -5.0e6 / math.sqrt(2.0)
TARGET = -53.2
SUPPORTS = {1, 2, 36, 33, 34, 68}
NODES = {}
for k in range(NTH + 1):
    theta = math.radians(45.0 * k / NTH)
    for nid, radius in ((1 + 2*k, R0), (2 + 2*k, RM), (36 + 2*k, R1)):
        NODES[nid] = (radius * math.cos(theta), radius * math.sin(theta), 0.0)

ELEMENTS = []
for k in range(NTH):
    ELEMENTS.append((2 + 2*(k+1), 1 + 2*(k+1), 1 + 2*k, 2 + 2*k))
    ELEMENTS.append((36 + 2*(k+1), 2 + 2*(k+1), 2 + 2*k, 36 + 2*k))

def signed_area(conn):
    xy = [NODES[n][:2] for n in conn]
    return 0.5 * sum(xy[i][0]*xy[(i+1)%4][1] - xy[(i+1)%4][0]*xy[i][1] for i in range(4))

def preflight():
    areas = [signed_area(e) for e in ELEMENTS]
    assert len(NODES) == 51 and len(ELEMENTS) == 32
    assert min(areas) > 0.0
    assert abs(math.hypot(*NODES[68][:2]) - 11.0) < 1e-10
    assert abs(NODES[1][0] - 10.0) < 1e-10 and abs(NODES[1][1]) < 1e-10
    return {"nodes": len(NODES), "elements": len(ELEMENTS),
            "signed_area_min_m2": min(areas), "signed_area_max_m2": max(areas),
            "support_nodes": sorted(SUPPORTS), "status": "PASS"}

def deck(kind):
    lines = ["*HEADING", "Autodesk Robot IC6 RTD interpretation - CalculiX exploratory run",
             "*NODE"]
    for n, xyz in sorted(NODES.items()):
        lines.append(f"{n}, {xyz[0]:.12f}, {xyz[1]:.12f}, {xyz[2]:.12f}")
    etype = "S4" if kind == "S4" else "CPS4"
    lines.append(f"*ELEMENT, TYPE={etype}, ELSET=EALL")
    for eid, conn in enumerate(ELEMENTS, 1):
        lines.append(f"{eid}, " + ", ".join(map(str, conn)))
    lines += ["*MATERIAL, NAME=STEEL", "*ELASTIC", "2.10E11, 0.3"]
    if kind == "S4":
        lines += ["*SHELL SECTION, ELSET=EALL, MATERIAL=STEEL", "1.0"]
    else:
        lines += ["*SOLID SECTION, ELSET=EALL, MATERIAL=STEEL", "1.0"]
    lines += ["*NSET, NSET=EDGE0", "1, 2, 36",
              "*NSET, NSET=EDGE45", "33, 34, 68", "*BOUNDARY"]
    if kind == "S4":
        lines += ["EDGE0, 2, 3, 0.0", "EDGE0, 4, 6, 0.0",
                  "EDGE45, 3, 6, 0.0"]
    else:
        lines += ["EDGE0, 2, 2, 0.0"]
    for n in (33, 34, 68):
        lines += ["*EQUATION", "2", f"{n}, 1, 1.0, {n}, 2, -1.0"]
    lines += ["*STEP", "*STATIC", "*CLOAD",
              f"68, 1, {LOAD:.12f}", f"68, 2, {LOAD:.12f}",
              "*NODE FILE", "U, RF", "*EL FILE", "S, E",
              "*EL PRINT, ELSET=EALL", "S", "*END STEP", ""]
    return "\n".join(lines)

def parse_frd(path):
    """Read FRD coordinates and result blocks; ignore the synthetic ALL field."""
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
            # FRD's ALL entry is a bookkeeping field, not a fourth vector component.
            if label and label != "ALL":
                labels.append(label)
        elif rec == " -1":
            try:
                node = int(line[3:13])
                if in_coordinates:
                    values = [float(line[13+12*i:25+12*i].strip().replace("D", "E"))
                              for i in range(3)]
                    coords[node] = tuple(values)
                elif current:
                    values = [float(line[13+12*i:25+12*i].strip().replace("D", "E"))
                              for i in range(len(labels))]
                    if len(values) == len(labels):
                        blocks[current][node] = dict(zip(labels, values))
            except (ValueError, IndexError):
                continue
        elif rec == " -3":
            if in_coordinates:
                in_coordinates = False
            current = None
    blocks["_COORDS"] = coords
    return blocks

def nodes_at_xy(coords, original_node, tol=2.0e-5):
    """Map original RTD nodes to CalculiX FRD nodes (S4 creates two z-surface nodes)."""
    x, y = NODES[original_node][:2]
    return [nid for nid, xyz in coords.items()
            if abs(xyz[0]-x) <= tol and abs(xyz[1]-y) <= tol]

def summed_force(force_block, node_ids):
    rows = [force_block[n] for n in node_ids if n in force_block]
    return [sum(row.get(k, 0.0) for row in rows) for k in ("F1", "F2")]

def parser_self_test():
    with tempfile.TemporaryDirectory() as td:
        p = Path(td) / "fixture.frd"
        lines = [" -4  " + "STRESS".ljust(8) + f"{6:5d}{1:5d}"]
        lines += [" -5  " + x.ljust(8) for x in ("SXX", "SYY", "SZZ", "SXY", "SYZ", "SZX")]
        vals = [1.0, -53.2, 0.0, 0.0, 0.0, 0.0]
        lines += [" -1" + f"{1:10d}" + "".join(f"{v:12.5E}" for v in vals), " -3"]
        p.write_text("\n".join(lines) + "\n")
        assert parse_frd(p)["STRESS"][1]["SYY"] == -53.2

def run_one(kind, job):
    (HERE / f"{job}.inp").write_text(deck(kind))
    proc = subprocess.run(["ccx", "-i", job], cwd=HERE, text=True,
                          stdout=subprocess.PIPE, stderr=subprocess.STDOUT, timeout=600)
    (HERE / f"{job}.log").write_text(proc.stdout)
    if proc.returncode != 0 or "job finished" not in proc.stdout.lower():
        raise RuntimeError(f"{job} did not finish; inspect {job}.log")
    for ext in ("frd", "dat", "sta"):
        p = HERE / f"{job}.{ext}"
        if not p.exists() or p.stat().st_size == 0:
            raise RuntimeError(f"missing/empty output: {p.name}")
    blocks = parse_frd(HERE / f"{job}.frd")
    stress = blocks.get("STRESS", {})
    coords = blocks.get("_COORDS", {})
    target_nodes = nodes_at_xy(coords, 1)
    target_values = [stress[n]["SYY"] for n in target_nodes if n in stress]
    target = sum(target_values) / len(target_values) if target_values else None
    result = {"element_type": kind, "job_finished": True,
              "solver_version": next((x.strip() for x in proc.stdout.splitlines()
                                      if "version" in x.lower()), None),
              "target_node": 1, "frd_target_nodes": target_nodes,
              "target_Syy_Pa_extrapolated": target}
    if target is None:
        raise RuntimeError(f"{kind} FRD has no nodal SYY at original target node 1")
    value_mpa = target / 1.0e6
    result["target_Syy_MPa_extrapolated"] = value_mpa
    result["reference_Syy_MPa"] = TARGET
    result["relative_difference_percent"] = abs(value_mpa-TARGET)/abs(TARGET)*100.0

    # CalculiX FORC at the loaded MPC node contains the applied CLOAD plus its
    # constraint contribution. Remove the known applied load before summing
    # support reactions. For S4, sum the two thickness-surface FRD nodes.
    force = blocks.get("FORC", {})
    reaction_sum = [0.0, 0.0]
    reaction_rows = {}
    for original_node in sorted(SUPPORTS):
        mapped = nodes_at_xy(coords, original_node)
        fx, fy = summed_force(force, mapped)
        if original_node == 68:
            fx -= LOAD
            fy -= LOAD
        reaction_rows[str(original_node)] = [fx, fy]
        reaction_sum[0] += fx
        reaction_sum[1] += fy
    if not all(nodes_at_xy(coords, n) for n in SUPPORTS):
        raise RuntimeError(f"{kind} FRD coordinate mapping missed one or more support nodes")
    err = math.hypot(reaction_sum[0]-abs(LOAD), reaction_sum[1]-abs(LOAD)) / math.hypot(LOAD, LOAD)
    result["support_reactions_by_original_node_N"] = reaction_rows
    result["support_reaction_sum_N"] = reaction_sum
    result["relative_force_balance_error"] = err
    if err > 0.02:
        raise RuntimeError(f"{job} reaction balance error {err:.4%} exceeds 2%")
    return result

def main():
    parser_self_test()
    report = {"solver": "CalculiX", "model": "Autodesk Robot IC6 RTD reconstruction",
              "qualification": "EXPERIMENTAL", "preflight": preflight(),
              "parser_fixture": "PASS",
              "model_scope": "Not claimed as exact original NAFEMS P07 disk model",
              "runs": {}}
    if not shutil.which("ccx"):
        raise SystemExit("CalculiX executable ccx is not installed")
    report["runs"]["S4"] = run_one("S4", "ic6_s4_shell")
    report["runs"]["CPS4"] = run_one("CPS4", "ic6_cps4_membrane")
    report["stress_note"] = ("FRD nodal stresses are extrapolated/recovered. "
                             "Inspect .dat integration-point stresses and S4 section-point meaning.")
    (HERE / "calculix_ic6_summary.json").write_text(json.dumps(report, indent=2) + "\n")
    print(json.dumps(report, indent=2))

if __name__ == "__main__":
    main()
