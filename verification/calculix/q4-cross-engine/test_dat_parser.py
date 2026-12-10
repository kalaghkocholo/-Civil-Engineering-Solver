#!/usr/bin/env python3
"""Regression tests for the CalculiX .dat output parser."""
from pathlib import Path
import tempfile
import unittest

from run_calculix_q4_patch import parse_dat_total_forces


class CalculiXDatParserTests(unittest.TestCase):
    def test_parses_actual_singular_total_force_heading(self):
        content = """  total force (fx,fy,fz) for set NALL and time  0.1000000E+01

       -1.942890E-14 -2.557954E-13 -1.679012E-11

"""
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "sample.dat"
            path.write_text(content)
            self.assertEqual(
                parse_dat_total_forces(path, "NALL"),
                {"x": -1.942890e-14, "y": -2.557954e-13, "z": -1.679012e-11},
            )

    def test_parses_plural_heading_for_compatibility(self):
        content = """total forces (fx,fy,fz) for set NALL and time 1.0

0.0 0.0 0.0
"""
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "sample.dat"
            path.write_text(content)
            self.assertEqual(
                parse_dat_total_forces(path, "NALL"),
                {"x": 0.0, "y": 0.0, "z": 0.0},
            )


if __name__ == "__main__":
    unittest.main()
