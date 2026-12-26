"""Unit tests for the independent EAS5 validation report and its failure sensitivity."""
import unittest

from verify_eas5_independent_validation import build_report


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
                self.assertTrue(all(result["checks"].values()), result)
                self.assertEqual(result["rigidEigenvalueCount"], 3)
                self.assertEqual(result["positiveDeformationalEigenvalueCount"], 5)
                self.assertEqual(len(result["rotationCases"]), 4)
                self.assertEqual(len(result["translationCases"]), 2)
                self.assertEqual(len(result["scaleCases"]), 2)
                self.assertGreater(result["mutation"]["mutatedRigidModeRelativeResidual"], 1e-6)

    def test_typescript_matrix_input_fails_closed(self):
        with self.assertRaisesRegex(ValueError, "must not be empty"):
            build_report([])
        with self.assertRaisesRegex(ValueError, "missing, duplicated, or unexpected"):
            build_report([{"id": "rectangle-plane-stress", "stiffness": [[0.0] * 8 for _ in range(8)]}])
        invalid = [{"id": "rectangle-plane-stress", "stiffness": [[float("nan")]]}]
        with self.assertRaisesRegex(ValueError, "non-finite"):
            build_report(invalid)


if __name__ == "__main__":
    unittest.main()
