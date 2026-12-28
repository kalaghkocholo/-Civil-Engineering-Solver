"""Focused tests for upstream contract extraction without model downloads."""
import tempfile
import unittest
from pathlib import Path

from convert_bina_to_onnx import extract_contract


class ExtractContractTests(unittest.TestCase):
    def test_reads_image_shape_and_transform_pipeline(self):
        config = """Global:\n  model_name: PP-OCRv6_medium_rec\nPreProcess:\n  transform_ops:\n    - DecodeImage:\n        img_mode: BGR\n    - RecResizeImg:\n        image_shape: [3, 48, 320]\nPostProcess:\n  name: CTCLabelDecode\n"""
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "inference.yml"
            path.write_text(config, encoding="utf-8")
            contract = extract_contract(path)
        self.assertEqual(contract["input_shape_nchw_for_single_sample"], [1, 3, 48, 320])
        self.assertEqual(contract["preprocess"][0]["DecodeImage"]["img_mode"], "BGR")
        self.assertEqual(contract["postprocess"]["name"], "CTCLabelDecode")

    def test_refuses_to_guess_missing_shape(self):
        config = "PreProcess:\n  transform_ops:\n    - DecodeImage: {}\n"
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "inference.yml"
            path.write_text(config, encoding="utf-8")
            with self.assertRaisesRegex(RuntimeError, "refusing to guess"):
                extract_contract(path)

    def test_refuses_invalid_dimensions(self):
        config = "PreProcess:\n  transform_ops:\n    - RecResizeImg:\n        image_shape: [3, 0, 320]\n"
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "inference.yml"
            path.write_text(config, encoding="utf-8")
            with self.assertRaisesRegex(RuntimeError, "Unsupported"):
                extract_contract(path)


if __name__ == "__main__":
    unittest.main()
