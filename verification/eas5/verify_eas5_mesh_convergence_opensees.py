#!/usr/bin/env python3
"""OpenSeesPy reference for regular/distorted Q4 cantilever mesh convergence.

OpenSeesPy FourNodeQuad is the independent, fully integrated bilinear Q4
reference. TypeScript standard Q4 must match it on identical meshes and loads.
EAS5 is compared as a different element formulation; no pointwise equality or
automatic superiority is assumed. The finest OpenSees mesh is a numerical
convergence reference, not a closed-form exact solution.
"""
from __future__ import annotations

import argparse
import csv
import json
import math
from pathlib import Path
import sys

import openseespy.opensees as ops
import numpy as np


def norm_error(actual, reference):
    a = np.asarray(actual, dtype=float)
    b = np.asarray(reference, dtype=float)
    return float(np.linalg.norm(a - b) / max(float(np.linalg.norm(b)), 1e-14))


def scalar_error(actual, reference):
    return abs(float(actual) - float(reference)) / max(abs(float(reference)), 1e-14)


def minimum_corner_jacobian(model):
    node_by_id = {node["id"]: node for node in model["nodes"]}
    minimum = math.inf
    for element in model["elements"]:
        points = [node_by_id[node_id] for node_id in element["nodes"]]
        for xi in (-1.0, 1.0):
            for eta in (-1.0, 1.0):
                dxi = np.array([-(1 - eta), (1 - eta), (1 + eta), -(1 + eta)], dtype=float) / 4.0
                deta = np.array([-(1 - xi), -(1 + xi), (1 + xi), (1 - xi)], dtype=float) / 4.0
                x = np.array([point["x"] for point in points], dtype=float)
                y = np.array([point["y"] for point in points], dtype=float)
                x_xi, y_xi = float(dxi @ x), float(dxi @ y)
                x_eta, y_eta = float(deta @ x), float(deta @ y)
                determinant = x_xi * y_eta - x_eta * y_xi
                minimum = min(minimum, determinant)
    return minimum


def solve_opensees(case):
    model = case["model"]
    nodes = model["nodes"]
    elements = model["elements"]
    material = model["materials"][0]
    node_tag = {node["id"]: index + 1 for index, node in enumerate(nodes)}
    support_ids = [support["node"] for support in model["supports"]]

    ops.wipe()
    ops.model("basic", "-ndm", 2, "-ndf", 2)
    for node in nodes:
        ops.node(node_tag[node["id"]], float(node["x"]), float(node["y"]))
    ops.nDMaterial(
        "ElasticIsotropic", 1, float(material["E"]), float(material["nu"]), 0.0
    )
    for index, element in enumerate(elements, start=1):
        connectivity = [node_tag[node_id] for node_id in element["nodes"]]
        ops.element(
            "quad", index, *connectivity, float(material["thickness"]), "PlaneStress", 1
        )
    for support in model["supports"]:
        ops.fix(node_tag[support["node"]], 1, 1)
    ops.timeSeries("Linear", 1)
    ops.pattern("Plain", 1, 1)
    for load in model["loads"]:
        ops.load(node_tag[load["node"]], float(load["fx"]), float(load["fy"]))

    ops.constraints("Plain")
    ops.numberer("RCM")
    ops.system("BandGeneral")
    ops.algorithm("Linear")
    ops.integrator("LoadControl", 1.0)
    ops.analysis("Static")
    status = ops.analyze(1)
    if status != 0:
        raise RuntimeError(f"OpenSeesPy analysis failed for {case['caseId']}: code {status}")

    displacements = []
    displacement_by_node = {}
    for node in nodes:
        tag = node_tag[node["id"]]
        ux = float(ops.nodeDisp(tag, 1))
        uy = float(ops.nodeDisp(tag, 2))
        displacements.append([ux, uy])
        displacement_by_node[node["id"]] = [ux, uy]

    ops.reactions()
    reactions = []
    reaction_by_node = {}
    for node_id in support_ids:
        tag = node_tag[node_id]
        rx = float(ops.nodeReaction(tag, 1))
        ry = float(ops.nodeReaction(tag, 2))
        reactions.append([rx, ry])
        reaction_by_node[node_id] = [rx, ry]

    applied_fx = sum(float(load["fx"]) for load in model["loads"])
    applied_fy = sum(float(load["fy"]) for load in model["loads"])
    reaction_fx = sum(value[0] for value in reactions)
    reaction_fy = sum(value[1] for value in reactions)
    force_scale = max(sum(abs(float(load["fx"])) + abs(float(load["fy"])) for load in model["loads"]), 1.0)
    force_residual = math.hypot(applied_fx + reaction_fx, applied_fy + reaction_fy) / force_scale

    node_by_id = {node["id"]: node for node in nodes}
    applied_moment = 0.0
    reaction_moment = 0.0
    for load in model["loads"]:
        node = node_by_id[load["node"]]
        applied_moment += float(node["x"]) * float(load["fy"]) - float(node["y"]) * float(load["fx"])
    for node_id, reaction in reaction_by_node.items():
        node = node_by_id[node_id]
        reaction_moment += float(node["x"]) * reaction[1] - float(node["y"]) * reaction[0]
    moment_scale = max(force_scale * float(case["geometry"]["length"]), 1.0)
    moment_residual = abs(applied_moment + reaction_moment) / moment_scale

    work = sum(
        float(load["fx"]) * displacement_by_node[load["node"]][0]
        + float(load["fy"]) * displacement_by_node[load["node"]][1]
        for load in model["loads"]
    )
    target_ids = case["results"]["standard"]["targetNodeIds"]
    target = {
        "midUy": displacement_by_node[target_ids["mid"]][1],
        "topUy": displacement_by_node[target_ids["top"]][1],
        "bottomUy": displacement_by_node[target_ids["bottom"]][1],
    }
    result = {
        "displacements": displacements,
        "reactions": reactions,
        "strainEnergy": 0.5 * work,
        "tip": target,
        "equilibrium": {
            "forceBalanceRelative": force_residual,
            "momentBalanceRelative": moment_residual,
        },
        "supportReactionResultant": [reaction_fx, reaction_fy],
    }
    ops.wipe()
    return result


def compare_result(ts, reference):
    ts_u = [[item["ux"], item["uy"]] for item in ts["displacement"]]
    ts_r = [[item["rx"], item["ry"]] for item in ts["reactions"]]
    return {
        "nodalDisplacementL2Relative": norm_error(ts_u, reference["displacements"]),
        "supportReactionL2Relative": norm_error(ts_r, reference["reactions"]),
        "strainEnergyRelative": scalar_error(ts["strainEnergy"], reference["strainEnergy"]),
        "tipMidUyRelative": scalar_error(ts["tip"]["midUy"], reference["tip"]["midUy"]),
        "tipTopUyRelative": scalar_error(ts["tip"]["topUy"], reference["tip"]["topUy"]),
        "tipBottomUyRelative": scalar_error(ts["tip"]["bottomUy"], reference["tip"]["bottomUy"]),
    }


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--typescript-jsonl", required=True, type=Path)
    parser.add_argument("--output", required=True, type=Path)
    parser.add_argument("--csv", required=True, type=Path)
    args = parser.parse_args()

    cases = [
        json.loads(line)
        for line in args.typescript_jsonl.read_text(encoding="utf-8").splitlines()
        if line.strip()
    ]
    if len(cases) != 8:
        raise RuntimeError(f"Expected 8 mesh cases, received {len(cases)}")

    records = []
    for case in cases:
        reference = solve_opensees(case)
        standard_error = compare_result(case["results"]["standard"], reference)
        eas5_error = compare_result(case["results"]["eas5"], reference)
        standard = case["results"]["standard"]
        eas5 = case["results"]["eas5"]
        standard_force = standard["equilibrium"]["forceBalance"]["resultant"]
        eas5_force = eas5["equilibrium"]["forceBalance"]["resultant"]
        standard_moment = abs(float(standard["equilibrium"]["momentResidual"]))
        eas5_moment = abs(float(eas5["equilibrium"]["momentResidual"]))
        load_scale = max(abs(float(case["results"]["standard"]["loadResultant"]["fy"])), 1.0)
        checks = {
            "standardQ4MatchesOpenSeesDisplacements": standard_error["nodalDisplacementL2Relative"] <= 1e-7,
            "standardQ4MatchesOpenSeesReactions": standard_error["supportReactionL2Relative"] <= 1e-6,
            "standardQ4MatchesOpenSeesEnergy": standard_error["strainEnergyRelative"] <= 1e-7,
            "standardQ4ForceEquilibrium": standard_force / load_scale <= 1e-8,
            "eas5ForceEquilibrium": eas5_force / load_scale <= 1e-8,
            "standardQ4MomentEquilibrium": standard_moment / max(load_scale * 2.0, 1.0) <= 1e-8,
            "eas5MomentEquilibrium": eas5_moment / max(load_scale * 2.0, 1.0) <= 1e-8,
            "openSeesForceEquilibrium": reference["equilibrium"]["forceBalanceRelative"] <= 1e-8,
            "openSeesMomentEquilibrium": reference["equilibrium"]["momentBalanceRelative"] <= 1e-8,
            "positiveJacobians": minimum_corner_jacobian(case["model"]) > 0.0,
            "positiveStrainEnergy": standard["strainEnergy"] > 0 and eas5["strainEnergy"] > 0 and reference["strainEnergy"] > 0,
            "finiteEas5ReferenceDifference": all(math.isfinite(value) for value in eas5_error.values()),
        }
        records.append({
            "caseId": case["caseId"],
            "mesh": case["mesh"],
            "nodeCount": len(case["model"]["nodes"]),
            "elementCount": len(case["model"]["elements"]),
            "reference": reference,
            "standardQ4VsOpenSees": standard_error,
            "eas5VsOpenSees": eas5_error,
            "eas5VsStandardQ4": {
                "tipMidUyRelative": scalar_error(eas5["tip"]["midUy"], standard["tip"]["midUy"]),
                "strainEnergyRelative": scalar_error(eas5["strainEnergy"], standard["strainEnergy"]),
                "nodalDisplacementL2Relative": norm_error(
                    [[item["ux"], item["uy"]] for item in eas5["displacement"]],
                    [[item["ux"], item["uy"]] for item in standard["displacement"]],
                ),
            },
            "checks": {key: bool(value) for key, value in checks.items()},
            "passed": all(checks.values()),
        })

    convergence = {}
    for topology in ("regular", "distorted"):
        group = sorted(
            [record for record in records if record["mesh"]["distorted"] == (topology == "distorted")],
            key=lambda item: item["mesh"]["nx"],
        )
        finest = group[-1]["reference"]
        finest_results = {
            "standard": next(item for item in cases if item["caseId"] == group[-1]["caseId"])["results"]["standard"],
            "eas5": next(item for item in cases if item["caseId"] == group[-1]["caseId"])["results"]["eas5"],
        }
        series = []
        for record in group:
            case = next(item for item in cases if item["caseId"] == record["caseId"])
            row = {"caseId": record["caseId"], "nx": record["mesh"]["nx"], "ny": record["mesh"]["ny"]}
            for name in ("standard", "eas5"):
                result = case["results"][name]
                row[name] = {
                    "tipMidUy": result["tip"]["midUy"],
                    "strainEnergy": result["strainEnergy"],
                    "tipMidUyRelativeToFinestOpenSees": scalar_error(
                        result["tip"]["midUy"], finest["tip"]["midUy"]
                    ),
                    "energyRelativeToFinestOpenSees": scalar_error(
                        result["strainEnergy"], finest["strainEnergy"]
                    ),
                    "tipMidUyRelativeToFinestSameFormulation": scalar_error(
                        result["tip"]["midUy"], finest_results[name]["tip"]["midUy"]
                    ),
                    "energyRelativeToFinestSameFormulation": scalar_error(
                        result["strainEnergy"], finest_results[name]["strainEnergy"]
                    ),
                }
            row["openSees"] = {
                "tipMidUy": record["reference"]["tip"]["midUy"],
                "strainEnergy": record["reference"]["strainEnergy"],
                "tipMidUyRelativeToFinestOpenSees": scalar_error(
                    record["reference"]["tip"]["midUy"], finest["tip"]["midUy"]
                ),
                "energyRelativeToFinestOpenSees": scalar_error(
                    record["reference"]["strainEnergy"], finest["strainEnergy"]
                ),
            }
            series.append(row)
        convergence[topology] = {
            "finestOpenSeesReference": {
                "caseId": group[-1]["caseId"],
                "tipMidUy": finest["tip"]["midUy"],
                "strainEnergy": finest["strainEnergy"],
                "isExactAnalyticalSolution": False,
            },
            "series": series,
        }

    summary = {
        "schemaVersion": 1,
        "referenceEngine": "OpenSeesPy FourNodeQuad / ElasticIsotropic / PlaneStress",
        "caseCount": len(records),
        "passed": all(record["passed"] for record in records),
        "scope": {
            "formulation": "linear-elastic plane stress",
            "domain": {"length": 2.0, "height": 1.0, "thickness": 0.02},
            "material": {"E": 210e9, "nu": 0.3},
            "totalVerticalTipLoadN": -39000.0,
            "meshLevels": [[4, 2], [8, 4], [16, 8], [32, 16]],
            "topologies": ["regular", "smoothly-distorted"],
            "comparisonPolicy": "standard Q4 is cross-engine equivalence gate; EAS5 differences are reported without presuming equality or superiority",
        },
        "convergence": convergence,
        "cases": records,
    }
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(summary, indent=2), encoding="utf-8")
    with args.csv.open("w", newline="", encoding="utf-8") as handle:
        writer = csv.writer(handle)
        writer.writerow([
            "caseId", "nx", "ny", "distorted", "elements",
            "OpenSees_tipUy", "Q4_tipUy", "EAS5_tipUy",
            "Q4_tip_rel_error", "EAS5_tip_rel_error",
            "OpenSees_energy", "Q4_energy", "EAS5_energy",
            "Q4_energy_rel_error", "EAS5_energy_rel_error",
            "Q4_nodal_L2_rel_error", "EAS5_nodal_L2_rel_error", "passed"
        ])
        for record in records:
            case = next(item for item in cases if item["caseId"] == record["caseId"])
            writer.writerow([
                record["caseId"], record["mesh"]["nx"], record["mesh"]["ny"], record["mesh"]["distorted"],
                record["elementCount"], record["reference"]["tip"]["midUy"],
                case["results"]["standard"]["tip"]["midUy"], case["results"]["eas5"]["tip"]["midUy"],
                record["standardQ4VsOpenSees"]["tipMidUyRelative"],
                record["eas5VsOpenSees"]["tipMidUyRelative"],
                record["reference"]["strainEnergy"], case["results"]["standard"]["strainEnergy"],
                case["results"]["eas5"]["strainEnergy"],
                record["standardQ4VsOpenSees"]["strainEnergyRelative"],
                record["eas5VsOpenSees"]["strainEnergyRelative"],
                record["standardQ4VsOpenSees"]["nodalDisplacementL2Relative"],
                record["eas5VsOpenSees"]["nodalDisplacementL2Relative"], record["passed"]
            ])

    print(json.dumps({
        "passed": summary["passed"],
        "caseCount": summary["caseCount"],
        "cases": [{
            "caseId": record["caseId"],
            "standardQ4VsOpenSees": record["standardQ4VsOpenSees"],
            "eas5VsOpenSees": record["eas5VsOpenSees"],
            "checks": record["checks"],
            "passed": record["passed"],
        } for record in records],
        "convergence": convergence,
    }, indent=2))
    if not summary["passed"]:
        sys.exit(1)


if __name__ == "__main__":
    main()
