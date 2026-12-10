#!/usr/bin/env python3
"""Diagnostic nodal/energy comparison for CalculiX CPS4R versus Civil Q4.

CPS4R expands to a reduced-integration 3D brick. This diagnostic intentionally
compares only nodal response, support reactions, external work, and equilibrium.
It does not compare the single reduced integration point to four full-integration
Civil Q4 Gauss points and is not a production or qualification path.
"""
from pathlib import Path
import argparse
import json
import math
import shutil
import subprocess

from run_calculix_q4_patch import (
    HERE,
    build_deck,
    compare,
    parse_dat_nodal_table,
    parse_dat_total_forces,
    parse_dat_table,
    COORD_KEYS,
    STRESS_KEYS,
)


def apply_plane_stress_equivalent_scaling(deck, material, scale):
    """Scale thickness by s and E by 1/s, preserving 2D plane-stress Et stiffness."""
    original_e = float(material["E"])
    original_t = float(material["thickness"])
    scaled_e = original_e / scale
    scaled_t = original_t * scale
    lines = deck.splitlines()
    elastic_indices = [i for i, line in enumerate(lines) if line.strip().upper() == "*ELASTIC"]
    section_indices = [i for i, line in enumerate(lines) if line.strip().upper().startswith("*SOLID SECTION")]
    if len(elastic_indices) != 1 or len(section_indices) != 1:
        raise RuntimeError("Expected exactly one isotropic *ELASTIC and one *SOLID SECTION card")
    elastic_values = [value.strip() for value in lines[elastic_indices[0] + 1].split(",")]
    if len(elastic_values) != 2:
        raise RuntimeError("Unexpected isotropic *ELASTIC data line")
    elastic_values[0] = f"{scaled_e:.16g}"
    lines[elastic_indices[0] + 1] = ", ".join(elastic_values)
    lines[section_indices[0] + 1] = f"{scaled_t:.16g}"
    return "\n".join(lines) + "\n", {
        "scale": scale,
        "originalE_Pa": original_e,
        "scaledE_Pa": scaled_e,
        "originalThickness_m": original_t,
        "scaledThickness_m": scaled_t,
        "originalEt_N_per_m": original_e * original_t,
        "scaledEt_N_per_m": scaled_e * scaled_t,
        "EtRelativeDifference": abs(scaled_e * scaled_t - original_e * original_t) / (original_e * original_t),
        "planeStressStiffnessPreserved": True,
    }


def section_resultant_diagnostic(reference, coordinate_rows, stress_rows, thickness):
    """Compare one-point stress resultants with applied shear and bending moment."""
    model = reference["model"]
    elements = model["elements"]
    nodes = {node["id"]: node for node in model["nodes"]}
    element_by_number = {index + 1: element for index, element in enumerate(elements)}
    stress_by_key = {(row["element"], row["integrationPoint"]): row for row in stress_rows}
    coordinate_by_key = {(row["element"], row["integrationPoint"]): row for row in coordinate_rows}
    y_min = min(node["y"] for node in model["nodes"])
    y_max = max(node["y"] for node in model["nodes"])
    y_neutral = 0.5 * (y_min + y_max)
    sections = {}
    if len(coordinate_rows) != len(elements) or len(stress_rows) != len(elements):
        return {"available": False, "reason": "Expected one integration-point record per CPS4R element"}
    for number, element in element_by_number.items():
        key = (number, 1)
        if key not in coordinate_by_key or key not in stress_by_key:
            return {"available": False, "reason": f"Missing one-point record for element {number}"}
        element_nodes = [nodes[node_id] for node_id in element["nodes"]]
        element_dy = max(node["y"] for node in element_nodes) - min(node["y"] for node in element_nodes)
        if element_dy <= 0:
            raise RuntimeError(f"Invalid element height for section diagnostic: {number}")
        x_center = sum(node["x"] for node in element_nodes) / 4.0
        y_center = sum(node["y"] for node in element_nodes) / 4.0
        stress = stress_by_key[key]
        section = sections.setdefault(x_center, {"x_m": x_center, "momentFromSxx_Nm": 0.0, "shearFromSxy_N": 0.0})
        section["momentFromSxx_Nm"] += stress["SXX"] * (y_center - y_neutral) * element_dy * thickness
        section["shearFromSxy_N"] += stress["SXY"] * element_dy * thickness
    loads = model["loads"]
    result = []
    for x_center in sorted(sections):
        section = sections[x_center]
        right_loads = []
        for load in loads:
            load_node = nodes[load["node"]]
            if load_node["x"] >= x_center:
                right_loads.append((load_node, load))
        expected_shear = sum(load["fy"] for _, load in right_loads)
        expected_moment = sum((load_node["x"] - x_center) * load["fy"] for load_node, load in right_loads)
        section.update({
            "expectedShearFromLoads_N": expected_shear,
            "expectedMomentFromLoads_Nm": expected_moment,
            "shearResultantRatio": abs(section["shearFromSxy_N"]) / max(abs(expected_shear), 1e-30),
            "bendingResultantRatio": abs(section["momentFromSxx_Nm"]) / max(abs(expected_moment), 1e-30),
        })
        result.append(section)
    return {
        "available": True,
        "method": "one-point element stress integrated over each element's vertical section strip; diagnostic only",
        "sections": result,
    }


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--typescript-reference", required=True)
    parser.add_argument("--job-name", default="civil_q4_cps4r_cantilever_diagnostic")
    parser.add_argument(
        "--plane-stress-equivalent-scale",
        type=float,
        default=1.0,
        help="Scale thickness by s and E by 1/s, preserving the 2D plane-stress Et stiffness.",
    )
    args = parser.parse_args()
    if not math.isfinite(args.plane_stress_equivalent_scale) or args.plane_stress_equivalent_scale <= 0:
        raise SystemExit("--plane-stress-equivalent-scale must be finite and positive")
    if not args.job_name.replace("_", "").isalnum() or args.job_name.lower() != args.job_name:
        raise SystemExit("--job-name must contain lowercase letters, digits and underscores")

    reference = json.loads(Path(args.typescript_reference).read_text())
    material = reference["model"]["materials"][0]
    deck, node_ids = build_deck(reference, plane_stress_compliant=False)
    deck = deck.replace("TYPE=CPS4,", "TYPE=CPS4R,", 1)
    if "TYPE=CPS4R," not in deck:
        raise RuntimeError("Could not switch generated CPS4 deck to CPS4R")
    deck, scale_metadata = apply_plane_stress_equivalent_scaling(
        deck, material, args.plane_stress_equivalent_scale
    )
    job = args.job_name
    (HERE / f"{job}_typescript_reference.json").write_text(json.dumps(reference, indent=2) + "\n")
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
        raise RuntimeError(f"CalculiX CPS4R job did not finish; inspect {job}.log")
    dat_path = HERE / f"{job}.dat"
    for path in (dat_path, HERE / f"{job}.frd", HERE / f"{job}.sta"):
        if not path.exists() or path.stat().st_size == 0:
            raise RuntimeError(f"Missing or empty CalculiX output {path.name}")

    displacement_block = parse_dat_nodal_table(dat_path, "displacements")
    force_block = parse_dat_nodal_table(dat_path, "forces")
    total_force = parse_dat_total_forces(dat_path, "NALL")
    coordinate_rows = parse_dat_table(dat_path, "coordinates", COORD_KEYS)
    stress_rows = parse_dat_table(dat_path, "stresses", STRESS_KEYS)
    stress_resultants = section_resultant_diagnostic(
        reference, coordinate_rows, stress_rows, scale_metadata["scaledThickness_m"]
    )
    civil = reference["results"]
    comparisons = []

    for value in civil["displacements"]:
        node = node_ids[value["entityId"]]
        row = displacement_block.get(node)
        if row is None:
            raise RuntimeError(f"CalculiX CPS4R DAT missing displacement for node {node}")
        compare(f"node {value['entityId']} ux (m)", row["x"], value["ux"], 1e-12, 1e-6, comparisons)
        compare(f"node {value['entityId']} uy (m)", row["y"], value["uy"], 1e-12, 1e-6, comparisons)

    reaction_rows = []
    for value in civil["reactions"]:
        node = node_ids[value["entityId"]]
        row = force_block.get(node)
        if row is None:
            raise RuntimeError(f"CalculiX CPS4R DAT missing reaction for node {node}")
        compare(f"support {value['entityId']} rx (N)", row["x"], value["rx"], 1e-3, 1e-6, comparisons)
        compare(f"support {value['entityId']} ry (N)", row["y"], value["ry"], 1e-3, 1e-6, comparisons)
        reaction_rows.append({"entityId": value["entityId"], "rx": row["x"], "ry": row["y"]})

    loads = reference["model"]["loads"]
    external_work = 0.5 * sum(
        load["fx"] * displacement_block[node_ids[load["node"]]]["x"]
        + load["fy"] * displacement_block[node_ids[load["node"]]]["y"]
        for load in loads
    )
    compare("global strain energy (J)", external_work, civil["strainEnergyJ"], 1e-12, 1e-6, comparisons)

    applied_x = sum(load["fx"] for load in loads)
    applied_y = sum(load["fy"] for load in loads)
    compare("global force residual x (N)", total_force["x"], civil["forceBalance"]["x"], 1e-5, 1e-7, comparisons)
    compare("global force residual y (N)", total_force["y"], civil["forceBalance"]["y"], 1e-5, 1e-7, comparisons)

    coordinates = {node["id"]: (node["x"], node["y"]) for node in reference["model"]["nodes"]}
    moment = 0.0
    for load in loads:
        x, y = coordinates[load["node"]]
        moment += x * load["fy"] - y * load["fx"]
    for reaction in reaction_rows:
        x, y = coordinates[reaction["entityId"]]
        moment += x * reaction["ry"] - y * reaction["rx"]
    compare("global moment residual (N m)", moment, civil["momentBalance"]["residual"], 1e-7, 1e-7, comparisons)

    force_scale = math.hypot(applied_x, applied_y)
    relative_force_balance = math.hypot(total_force["x"], total_force["y"]) / max(force_scale, 1e-30)
    summary = {
        "status": "PASS" if (
            all(row["normalizedDifference"] <= 1.0 for row in comparisons)
            and relative_force_balance <= 1e-8
        ) else "FAIL",
        "qualification": "diagnostic CPS4R nodal/energy comparison only",
        "civilEngine": "TypeScript standard Q4 with full 2x2 Gauss integration",
        "externalEngine": "CalculiX 2.21 CPS4R reduced-integration plane-stress element",
        "calculixVersion": next(
            (line.strip() for line in process.stdout.splitlines() if "version" in line.lower()),
            "version not reported",
        ),
        "sameGeometryLoadsSupports": True,
        "planeStressEquivalentScaling": scale_metadata,
        "stressResultantDiagnostic": stress_resultants,
        "stressAndStrainPointComparison": "intentionally omitted: CPS4R reduced integration is not pointwise comparable to four full-integration Civil Q4 Gauss points",
        "calculixSupportReactions": reaction_rows,
        "calculixAggregateNodalForceTotalN": total_force,
        "calculixRelativeForceBalance": relative_force_balance,
        "calculixExternalWorkJ": external_work,
        "comparisons": comparisons,
        "maximumNormalizedDifference": max(row["normalizedDifference"] for row in comparisons),
        "interpretation": "Diagnostic only. A PASS would not qualify CPS4R or establish experimental validation; inspect mesh stability and hourglass behavior separately.",
    }
    summary_path = HERE / f"{job}_summary.json"
    summary_path.write_text(json.dumps(summary, indent=2) + "\n")
    print(json.dumps(summary, indent=2))
    if summary["status"] != "PASS":
        failed = [row for row in comparisons if row["normalizedDifference"] > 1.0]
        worst = max(failed, key=lambda row: row["normalizedDifference"]) if failed else None
        raise RuntimeError(
            f"CPS4R diagnostic failed: max normalized difference={summary['maximumNormalizedDifference']:.6g}; "
            f"worst={worst['quantity'] if worst else 'force balance'}"
        )


if __name__ == "__main__":
    main()
