"""Unit tests for the independent EAS5 validation report and its failure sensitivity."""
import unittest
import numpy as np

from verify_eas5_independent_validation import GEOMETRIES, TS_CASE_IDS, build_report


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
