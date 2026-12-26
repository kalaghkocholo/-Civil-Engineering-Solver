"""Unit tests for the independent EAS5 validation report and its failure sensitivity."""
import unittest
import numpy as np

from verify_eas5_independent_validation import GEOMETRIES, TS_CASE_IDS, build_report
from verify_eas5_element_reference import compatible_point, center_engineering_transform


class IndependentEAS5ValidationTests(unittest.TestCase):
    def test_eigenvalues_frame_translation_scale_and_mutation_sensitivity(self):
        report = build_report()
        self.assertTrue(report["passed"], report)
        self.assertEqual(report["caseCount"], 3)
        self.assertEqual(report["formulationCaseCount"], 6)
        for geometry in report["cases"]:
            self.assertTrue(geometry["passed"], geometry)
            self.assertEqual(set(geometry["cases"]), {"plane-stress", "plane-strain"})
            for result in geometry["cases"].values():
                self.assertTrue(all(value is not False for value in result["checks"].values()), result)
                self.assertIsNone(result["checks"]["typescriptTransformedFieldsVerified"])
                self.assertEqual(result["rigidEigenvalueCount"], 3)
                self.assertEqual(result["positiveDeformationalEigenvalueCount"], 5)
                self.assertEqual(len(result["rotationCases"]), 4)
                self.assertEqual(len(result["translationCases"]), 2)
                self.assertEqual(len(result["scaleCases"]), 2)
                self.assertGreater(result["mutation"]["mutatedRigidModeRelativeResidual"], 1e-6)

    def test_independent_reference_mapping_is_stable_under_large_translation(self):
        nodes = GEOMETRIES["distorted_convex"]
        for offset in (np.array([1.0e6, -2.0e6]), np.array([-3.0e6, 1.5e6])):
            moved = nodes + offset
            for xi, eta in ((-0.7745966692414834, -0.7745966692414834), (0.0, 0.0), (0.7745966692414834, 0.7745966692414834)):
                det_base, b_base = compatible_point(nodes, xi, eta)
                det_moved, b_moved = compatible_point(moved, xi, eta)
                self.assertAlmostEqual(det_moved, det_base, delta=1e-9 * abs(det_base))
                np.testing.assert_allclose(b_moved, b_base, rtol=2e-9, atol=2e-10)
            det0_base, f0_base = center_engineering_transform(nodes)
            det0_moved, f0_moved = center_engineering_transform(moved)
            self.assertAlmostEqual(det0_moved, det0_base, delta=1e-9 * abs(det0_base))
            np.testing.assert_allclose(f0_moved, f0_base, rtol=2e-9, atol=2e-10)

    def test_typescript_matrix_input_fails_closed(self):
        with self.assertRaisesRegex(ValueError, "must not be empty"):
            build_report([])
        with self.assertRaisesRegex(ValueError, "missing or unexpected"):
            build_report([{"id": "rectangle-plane-stress", "stiffness": [[0.0] * 8 for _ in range(8)]}])
        invalid = [{"id": "rectangle-plane-stress", "stiffness": [[float("nan")]]}]
        with self.assertRaisesRegex(ValueError, "non-finite"):
            build_report(invalid)

    def test_duplicate_typescript_ids_are_rejected_even_when_all_expected_ids_exist(self):
        expected = [
            {"id": f"{TS_CASE_IDS[name]}-{formulation}", "stiffness": np.eye(8).tolist()}
            for name in GEOMETRIES for formulation in ("plane-stress", "plane-strain")
        ]
        expected.append(dict(expected[0]))
        with self.assertRaisesRegex(ValueError, "Duplicate TypeScript case ID: rectangle-plane-stress"):
            build_report(expected)


if __name__ == "__main__":
    unittest.main()
