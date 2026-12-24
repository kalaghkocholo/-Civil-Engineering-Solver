import math
import unittest

import numpy as np

from verify_eas5_element_reference import independent_element
from run_eas5_mesh_quadrature_study import assess_comparisons
from verify_eas5_mesh_gauss9_fields import compare_point, parse_json_line, point_values, validate_loaded_case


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

    def test_rejects_missing_required_stress_keys(self):
        missing_sz = {
            "determinantJ": 1.0,
            "strain": {"ex": 0.0, "ey": 0.0, "gammaXY": 0.0},
            "stress": {"sx": 0.0, "sy": 0.0, "txy": 0.0},
            "vonMises": 0.0,
        }
        with self.assertRaises(KeyError):
            point_values(missing_sz)
        missing_vm = {**missing_sz, "stress": {**missing_sz["stress"], "sz": 0.0}}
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
        reference = {
            "determinantJ": 1.0,
            "strain": {"ex": 0.0, "ey": 0.0, "gammaXY": 0.0},
            "stress": {"sx": 0.0, "sy": 0.0, "txy": 0.0, "sz": 0.0},
            "vonMises": 0.0,
        }
        observed = {
            "determinantJ": 1.0,
            "strain": {"ex": 0.0, "ey": 0.0, "gammaXY": 0.0},
            "stress": {"sx": 2.0, "sy": 0.0, "txy": 0.0, "sz": 0.0},
            "vonMises": 0.0,
        }
        result = compare_point(observed, reference, "reporting2x2", "Q1")
        self.assertEqual(result["maximumComponentScaledError"], 2.0)
        self.assertEqual(result["componentErrors"]["stress.sx"], result["maximumComponentScaledError"])

    def test_enforces_ten_percent_rule_and_reports_non_evaluable_cases(self):
        passing = assess_comparisons([
            {"meshLevel": "4x2", "quantityOfInterest": "energy", "quadratureError": 0.009, "meshRefinementError": 0.1},
            {"meshLevel": "8x4", "quantityOfInterest": "tipUy", "quadratureError": 0.0, "meshRefinementError": 0.0},
        ])
        self.assertTrue(passing["passed"])
        self.assertEqual(passing["notEvaluableCount"], 1)
        failing = assess_comparisons([
            {"meshLevel": "16x8", "quantityOfInterest": "energy", "quadratureError": 0.011, "meshRefinementError": 0.1},
        ])
        self.assertFalse(failing["passed"])
        self.assertEqual(failing["failedComparisons"], ["16x8/energy"])
        nonfinite = assess_comparisons([
            {"meshLevel": "32x16", "quantityOfInterest": "energy", "quadratureError": math.inf, "meshRefinementError": 0.1},
        ])
        self.assertFalse(nonfinite["passed"])
        self.assertEqual(nonfinite["comparisons"][0]["status"], "NOT_EVALUABLE")


if __name__ == "__main__":
    unittest.main()
