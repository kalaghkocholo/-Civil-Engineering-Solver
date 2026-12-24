import math
import unittest

import numpy as np

from verify_eas5_element_reference import independent_element
from run_eas5_mesh_quadrature_study import assess_error_ratio, assess_study_gate
from verify_eas5_mesh_gauss9_fields import (
    apply_component_scaled_errors,
    component_error_csv_values,
    component_reference_scales,
    compare_point,
    parse_json_line,
    point_values,
    summarize_component_scaled_errors,
    validate_loaded_case,
)


class EAS5VerificationGateTests(unittest.TestCase):
    def test_rejects_nan_in_json_and_reference_fields(self):
        with self.assertRaises(ValueError):
            parse_json_line('{"strain": NaN}')
        with self.assertRaises(ValueError):
            parse_json_line('{"stress": Infinity}')
        invalid = {
            "determinantJ": 1.0,
            "strain": {"ex": math.nan, "ey": 0.0, "gammaXY": 0.0},
            "stress": {"sx": 0.0, "sy": 0.0, "txy": 0.0, "sz": 0.0},
            "vonMises": 0.0,
        }
        point = point_values(invalid)
        self.assertFalse(all(np.isfinite(value) for value in point["strain"].values()))
        valid = {
            "determinantJ": 1.0,
            "strain": {"ex": 0.0, "ey": 0.0, "gammaXY": 0.0},
            "stress": {"sx": 0.0, "sy": 0.0, "txy": 0.0, "sz": 0.0},
            "vonMises": 0.0,
        }
        with self.assertRaisesRegex(RuntimeError, "Non-finite"):
            compare_point(valid, invalid, "pointwise", "Q1")
        with self.assertRaisesRegex(RuntimeError, "Non-finite"):
            compare_point(invalid, valid, "pointwise", "Q1")

    def test_rejects_missing_required_stress_keys(self):
        missing_sz = {
            "determinantJ": 1.0,
            "strain": {"ex": 0.0, "ey": 0.0, "gammaXY": 0.0},
            "stress": {"sx": 0.0, "sy": 0.0, "txy": 0.0},
            "vonMises": 0.0,
        }
        with self.assertRaises(KeyError):
            point_values(missing_sz)
        missing_vm = {key: value for key, value in missing_sz.items() if key != "vonMises"}
        missing_vm["stress"] = {**missing_vm["stress"], "sz": 0.0}
        with self.assertRaises(KeyError):
            point_values(missing_vm)

    def test_rejects_all_zero_loaded_displacement_payload(self):
        case = {"caseId": "loaded", "elements": [{"displacement": [0.0] * 8}]}
        with self.assertRaisesRegex(RuntimeError, "zero"):
            validate_loaded_case(case)

    def test_rejects_concave_corner_jacobian_in_numpy_reference(self):
        nodes = np.array([[0.0, 0.0], [2.0, 0.0], [2.0, 2.0], [1.0, 0.8]])
        material = {"E": 210e9, "nu": 0.3, "thickness": 0.2}
        with self.assertRaisesRegex(ValueError, "Jacobian"):
            independent_element(nodes, material, "plane-stress", np.ones(8))

    def test_report_gate_uses_the_same_component_scaled_errors_as_each_point(self):
        def point(sx):
            return {
                "determinantJ": 1.0,
                "strain": {"ex": 0.0, "ey": 0.0, "gammaXY": 0.0},
                "stress": {"sx": sx, "sy": 0.0, "txy": 0.0, "sz": 0.0},
                "vonMises": abs(sx),
            }

        records = []
        for ref_sx, ts_sx in ((10.0, 11.0), (100.0, 100.0)):
            compared = compare_point(point(ts_sx), point(ref_sx), "reporting2x2", "Q1")
            records.append({**compared, "caseId": "case", "quadrature": "reporting2x2"})
        scales = component_reference_scales(records)
        for record in records:
            apply_component_scaled_errors(record, scales)
        case_summary = summarize_component_scaled_errors(records)
        first = records[0]
        self.assertEqual(first["componentErrors"]["stress.sx"], 0.01)
        self.assertEqual(case_summary["maximumComponentScaledError"], 0.01)
        csv_values = component_error_csv_values(first)
        component_index = list(first["componentErrors"]).index("stress.sx")
        self.assertEqual(csv_values[1 + component_index], case_summary["maximumComponentScaledError"])
        self.assertEqual(first["pointwiseRelativeErrors"]["stress.sx"], 0.1)

    def test_gate_is_fail_closed_and_allows_only_finest_level_exclusions(self):
        self.assertEqual(assess_error_ratio(0.009, 0.1)["status"], "PASS")
        self.assertEqual(assess_error_ratio(0.011, 0.1)["status"], "FAIL")
        self.assertEqual(assess_error_ratio(math.inf, 0.1)["status"], "NOT_EVALUABLE")
        self.assertEqual(assess_error_ratio(0.0, 0.0)["status"], "NOT_EVALUABLE")
        # Empty and missing required comparison inputs cannot pass coverage.
        self.assertFalse(assess_study_gate([], [])["passed"])
        self.assertFalse(assess_study_gate([{"status": "PASS"}], [])["passed"])

        from run_eas5_mesh_quadrature_study import (
            GATED_QUADRATURE_ORDERS, MESH_LEVELS, QUANTITY_OF_INTERESTS,
        )
        comparisons = [
            {"geometry": geometry, "nx": nx, "quadratureOrder": order,
             "quantityOfInterest": quantity, "status": "PASS"}
            for geometry in ("affine-regular", "smoothly-distorted")
            for nx in MESH_LEVELS[:-1]
            for order in GATED_QUADRATURE_ORDERS
            for quantity in QUANTITY_OF_INTERESTS
        ]
        exclusions = [
            {"geometry": geometry, "nx": MESH_LEVELS[-1], "quadratureOrder": order,
             "quantityOfInterest": quantity, "reason": "no-next-refinement-level"}
            for geometry in ("affine-regular", "smoothly-distorted")
            for order in GATED_QUADRATURE_ORDERS
            for quantity in QUANTITY_OF_INTERESTS
        ]
        self.assertTrue(assess_study_gate(comparisons, exclusions)["passed"])
        comparisons[0]["status"] = "NOT_EVALUABLE"
        self.assertFalse(assess_study_gate(comparisons, exclusions)["passed"])
        self.assertFalse(assess_study_gate(comparisons[1:], exclusions)["passed"])
        exclusions.pop()
        self.assertFalse(assess_study_gate(comparisons, exclusions)["passed"])


if __name__ == "__main__":
    unittest.main()
