#!/usr/bin/env python3
"""Independent 2D plane-stress Q4 reference using OpenSeesPy FourNodeQuad."""

from __future__ import annotations

import argparse
import hashlib
import json
import math
from pathlib import Path

import openseespy.opensees as ops


GAUSS = (
    (-1.0 / math.sqrt(3.0), -1.0 / math.sqrt(3.0)),
    (1.0 / math.sqrt(3.0), -1.0 / math.sqrt(3.0)),
    (1.0 / math.sqrt(3.0), 1.0 / math.sqrt(3.0)),
    (-1.0 / math.sqrt(3.0), 1.0 / math.sqrt(3.0)),
)


def compare(name: str, actual: float, expected: float, abs_tol: float, rel_tol: float, rows: list[dict]) -> None:
    absolute = abs(actual - expected)
    allowed = abs_tol + rel_tol * max(abs(actual), abs(expected))
    rows.append(
        {
            "quantity": name,
            "opensees": actual,
            "typescript": expected,
            "absoluteDifference": absolute,
            "allowedDifference": allowed,
            "normalizedDifference": absolute / max(allowed, 1e-300),
        }
    )


def von_mises_plane_stress(sxx: float, syy: float, sxy: float) -> float:
    return math.sqrt(max(0.0, sxx * sxx - sxx * syy + syy * syy + 3.0 * sxy * sxy))


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--typescript-reference", required=True)
    parser.add_argument("--output", required=True)
    args = parser.parse_args()

    reference_path = Path(args.typescript_reference)
    reference_bytes = reference_path.read_bytes()
    reference = json.loads(reference_bytes)
    model = reference["model"]
    results = reference["results"]

    materials = model["materials"]
    if len(materials) != 1:
        raise SystemExit("OpenSees Q4 reference currently requires exactly one isotropic material.")
    material = materials[0]
    if any(load.get("fx", 0.0) != 0.0 or load.get("fy", 0.0) == 0.0 for load in model["loads"]):
        raise SystemExit("This reference fixture currently expects nonzero vertical nodal loads only.")
    if any(support.get("ux", 0.0) != 0.0 or support.get("uy", 0.0) != 0.0 for support in model["supports"]):
        raise SystemExit("This reference fixture currently expects zero-displacement supports.")

    node_tags = {node["id"]: index + 1 for index, node in enumerate(model["nodes"])}
    element_tags = {element["id"]: index + 1 for index, element in enumerate(model["elements"])}
    reference_displacements = {row["entityId"]: row for row in results["displacements"]}
    reference_reactions = {row["entityId"]: row for row in results["reactions"]}
    reference_gauss = {
        (row["elementId"], round(row["xi"], 10), round(row["eta"], 10)): row
        for row in results["gaussPoints"]
    }

    comparisons: list[dict] = []
    node_output: list[dict] = []
    reaction_output: list[dict] = []
    gauss_output: list[dict] = []

    ops.wipe()
    try:
        ops.model("basic", "-ndm", 2, "-ndf", 2)
        for node in model["nodes"]:
            ops.node(node_tags[node["id"]], float(node["x"]), float(node["y"]))

        ops.nDMaterial("ElasticIsotropic", 1, float(material["E"]), float(material["nu"]))
        for element in model["elements"]:
            tags = [node_tags[node_id] for node_id in element["nodes"]]
            if len(tags) != 4:
                raise RuntimeError(f"Element {element['id']} is not a four-node quadrilateral.")
            ops.element(
                "quad",
                element_tags[element["id"]],
                *tags,
                float(material["thickness"]),
                "PlaneStress",
                1,
            )

        for support in model["supports"]:
            ops.fix(node_tags[support["node"]], 1, 1)

        ops.timeSeries("Linear", 1)
        ops.pattern("Plain", 1, 1)
        for load in model["loads"]:
            ops.load(
                node_tags[load["node"]],
                float(load.get("fx", 0.0)),
                float(load.get("fy", 0.0)),
            )

        ops.constraints("Plain")
        ops.numberer("RCM")
        ops.system("BandGeneral")
        ops.test("NormDispIncr", 1e-12, 10)
        ops.algorithm("Linear")
        ops.integrator("LoadControl", 1.0)
        ops.analysis("Static")
        analysis_status = int(ops.analyze(1))
        if analysis_status != 0:
            raise RuntimeError(f"OpenSees static analysis failed with status {analysis_status}.")

        ops.reactions()

        for node in model["nodes"]:
            node_id = node["id"]
            tag = node_tags[node_id]
            ux = float(ops.nodeDisp(tag, 1))
            uy = float(ops.nodeDisp(tag, 2))
            node_output.append({"entityId": node_id, "ux": ux, "uy": uy})
            expected = reference_displacements[node_id]
            compare(f"node {node_id} ux (m)", ux, float(expected["ux"]), 1e-13, 1e-8, comparisons)
            compare(f"node {node_id} uy (m)", uy, float(expected["uy"]), 1e-13, 1e-8, comparisons)

        for support in model["supports"]:
            node_id = support["node"]
            tag = node_tags[node_id]
            rx = float(ops.nodeReaction(tag, 1))
            ry = float(ops.nodeReaction(tag, 2))
            reaction_output.append({"entityId": node_id, "rx": rx, "ry": ry})
            expected = reference_reactions[node_id]
            compare(f"support {node_id} rx (N)", rx, float(expected["rx"]), 1e-6, 1e-8, comparisons)
            compare(f"support {node_id} ry (N)", ry, float(expected["ry"]), 1e-6, 1e-8, comparisons)

        for element in model["elements"]:
            element_id = element["id"]
            tag = element_tags[element_id]
            stress_values = ops.eleResponse(tag, "stresses")
            strain_values = ops.eleResponse(tag, "strains")
            if stress_values is None or strain_values is None:
                raise RuntimeError(f"OpenSees returned no Gauss-point stresses/strains for {element_id}.")
            stress_values = [float(value) for value in stress_values]
            strain_values = [float(value) for value in strain_values]
            if len(stress_values) != 12 or len(strain_values) != 12:
                raise RuntimeError(
                    f"Expected 12 stress and strain values (4 Gauss points x 3 components) "
                    f"for {element_id}; received {len(stress_values)} and {len(strain_values)}."
                )

            for point_index, (xi, eta) in enumerate(GAUSS):
                offset = 3 * point_index
                sxx, syy, sxy = stress_values[offset : offset + 3]
                exx, eyy, gamma_xy = strain_values[offset : offset + 3]
                key = (element_id, round(xi, 10), round(eta, 10))
                expected = reference_gauss.get(key)
                if expected is None:
                    raise RuntimeError(f"No TypeScript Gauss-point record matches {key}.")

                compare(
                    f"element {element_id} GP({xi:.6f},{eta:.6f}) SXX (Pa)",
                    sxx,
                    float(expected["stress"]["xx"]),
                    1e-3,
                    1e-8,
                    comparisons,
                )
                compare(
                    f"element {element_id} GP({xi:.6f},{eta:.6f}) SYY (Pa)",
                    syy,
                    float(expected["stress"]["yy"]),
                    1e-3,
                    1e-8,
                    comparisons,
                )
                compare(
                    f"element {element_id} GP({xi:.6f},{eta:.6f}) SXY (Pa)",
                    sxy,
                    float(expected["stress"]["xy"]),
                    1e-3,
                    1e-8,
                    comparisons,
                )
                compare(
                    f"element {element_id} GP({xi:.6f},{eta:.6f}) E11",
                    exx,
                    float(expected["strain"]["xx"]),
                    1e-14,
                    1e-8,
                    comparisons,
                )
                compare(
                    f"element {element_id} GP({xi:.6f},{eta:.6f}) E22",
                    eyy,
                    float(expected["strain"]["yy"]),
                    1e-14,
                    1e-8,
                    comparisons,
                )
                compare(
                    f"element {element_id} GP({xi:.6f},{eta:.6f}) GAMMA12",
                    gamma_xy,
                    float(expected["strain"]["gammaXY"]),
                    1e-14,
                    1e-8,
                    comparisons,
                )
                vm = von_mises_plane_stress(sxx, syy, sxy)
                expected_vm = von_mises_plane_stress(
                    float(expected["stress"]["xx"]),
                    float(expected["stress"]["yy"]),
                    float(expected["stress"]["xy"]),
                )
                compare(
                    f"element {element_id} GP({xi:.6f},{eta:.6f}) von Mises (Pa)",
                    vm,
                    expected_vm,
                    1e-3,
                    1e-8,
                    comparisons,
                )
                gauss_output.append(
                    {
                        "elementId": element_id,
                        "xi": xi,
                        "eta": eta,
                        "stress": {"xx": sxx, "yy": syy, "xy": sxy, "vonMises": vm},
                        "strain": {"xx": exx, "yy": eyy, "gammaXY": gamma_xy},
                    }
                )

        displacement_by_node = {row["entityId"]: row for row in node_output}
        external_work = 0.5 * sum(
            float(load.get("fx", 0.0)) * displacement_by_node[load["node"]]["ux"]
            + float(load.get("fy", 0.0)) * displacement_by_node[load["node"]]["uy"]
            for load in model["loads"]
        )
        compare(
            "global strain energy (J)",
            external_work,
            float(results["strainEnergyJ"]),
            1e-12,
            1e-8,
            comparisons,
        )

        applied_fx = sum(float(load.get("fx", 0.0)) for load in model["loads"])
        applied_fy = sum(float(load.get("fy", 0.0)) for load in model["loads"])
        reaction_fx = sum(row["rx"] for row in reaction_output)
        reaction_fy = sum(row["ry"] for row in reaction_output)
        force_balance = {
            "x": reaction_fx + applied_fx,
            "y": reaction_fy + applied_fy,
            "resultant": math.hypot(reaction_fx + applied_fx, reaction_fy + applied_fy),
        }
        node_by_id = {node["id"]: node for node in model["nodes"]}
        applied_moment = sum(
            float(node_by_id[load["node"]]["x"]) * float(load.get("fy", 0.0))
            - float(node_by_id[load["node"]]["y"]) * float(load.get("fx", 0.0))
            for load in model["loads"]
        )
        reaction_moment = sum(
            float(node_by_id[row["entityId"]]["x"]) * row["ry"]
            - float(node_by_id[row["entityId"]]["y"]) * row["rx"]
            for row in reaction_output
        )
        moment_balance = {
            "appliedMoment": applied_moment,
            "reactionMoment": reaction_moment,
            "residual": applied_moment + reaction_moment,
        }
        compare(
            "force balance x (N)",
            force_balance["x"],
            float(results["forceBalance"]["x"]),
            1e-6,
            1e-8,
            comparisons,
        )
        compare(
            "force balance y (N)",
            force_balance["y"],
            float(results["forceBalance"]["y"]),
            1e-6,
            1e-8,
            comparisons,
        )
        compare(
            "moment balance residual (N*m)",
            moment_balance["residual"],
            float(results["momentBalance"]["residual"]),
            1e-8,
            1e-8,
            comparisons,
        )

        maximum_normalized = max(row["normalizedDifference"] for row in comparisons)
        summary = {
            "status": "PASS" if maximum_normalized <= 1.0 else "FAIL",
            "referenceEngine": "Civil TypeScript Q4 plane stress",
            "comparisonEngine": "OpenSeesPy FourNodeQuad PlaneStress",
            "openseesVersion": str(ops.version()),
            "analysisStatus": analysis_status,
            "elementFormulation": "bilinear isoparametric 4-node quadrilateral; 2x2 Gauss integration",
            "materialFormulation": "ElasticIsotropic with PlaneStress element wrapper",
            "geometryAndLoadsCopiedFromReference": True,
            "referenceSha256": hashlib.sha256(reference_bytes).hexdigest(),
            "tolerances": {
                "relative": 1e-8,
                "displacementAbsolute_m": 1e-13,
                "reactionAbsolute_N": 1e-6,
                "stressAbsolute_Pa": 1e-3,
                "strainAbsolute": 1e-14,
                "energyAbsolute_J": 1e-12,
                "forceBalanceAbsolute_N": 1e-6,
                "momentBalanceAbsolute_Nm": 1e-8,
            },
            "comparisonCount": len(comparisons),
            "maximumNormalizedDifference": maximum_normalized,
            "failedComparisonCount": sum(row["normalizedDifference"] > 1.0 for row in comparisons),
            "maxDisplacementAbsoluteDifferenceM": max(
                row["absoluteDifference"]
                for row in comparisons
                if row["quantity"].startswith("node ")
            ),
            "maxReactionAbsoluteDifferenceN": max(
                row["absoluteDifference"]
                for row in comparisons
                if row["quantity"].startswith("support ")
            ),
            "strainEnergyJ": external_work,
            "forceBalance": force_balance,
            "momentBalance": moment_balance,
            "nodes": node_output,
            "supportReactions": reaction_output,
            "gaussPointResults": gauss_output,
            "comparisons": comparisons,
        }
        output_path = Path(args.output)
        output_path.parent.mkdir(parents=True, exist_ok=True)
        output_path.write_text(json.dumps(summary, indent=2) + "\n")
        print(json.dumps(summary, indent=2))
        if summary["status"] != "PASS":
            raise SystemExit(1)
    finally:
        ops.wipe()


if __name__ == "__main__":
    main()
