"""Unit tests for the independent EAS5 validation report and its failure sensitivity."""
import unittest

from verify_eas5_independent_validation import build_report


class IndependentEAS5ValidationTests(unittest.TestCase):
    def test_rigid_modes_rotation_invariance_and_mutation_sensitivity(self):
        report = build_report()
        self.assertTrue(report["passed"], report)
        self.assertEqual(report["caseCount"], 3)
        for geometry in report["cases"]:
            self.assertTrue(geometry["passed"], geometry)
            self.assertEqual(set(geometry["cases"]), {"plane-stress", "plane-strain"})
            for result in geometry["cases"].values():
                self.assertTrue(all(result["checks"].values()), result)
                self.assertGreater(result["mutatedRigidModeRelativeResidual"], 1e-6)


if __name__ == "__main__":
    unittest.main()
