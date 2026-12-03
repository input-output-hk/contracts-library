"""Compare the frozen UP-005 vesting statements with the legacy generator and Lean parity tests."""
from pathlib import Path
import re
import subprocess
import sys
import tempfile
import unittest

UNIVERSAL = Path(__file__).resolve().parents[1]
BLUEPRINT = UNIVERSAL.parents[2] / "onchain/plutus.json"
TESTS = UNIVERSAL / "Properties/UP005/Tests"
CASES = {
    "wrongForm_int", "wrongForm_bytes", "wrongForm_list", "wrongForm_map",
    "unknownIndex2", "unknownIndex3", "Claim_extraField", "Cancel_extraField",
}
PREFIX = "malformedRedeemer_spend_"


def theorem_types(source):
    """Read the simple theorem signatures in these fixtures, ignoring whitespace."""
    types = {}
    for declaration in re.split(r"^theorem ", source, flags=re.MULTILINE)[1:]:
        name, _, tail = declaration.partition(":")
        proposition, assignment, _ = tail.partition(":=")
        name = name.strip()
        if not assignment or name in types:
            raise ValueError(f"Missing proof or duplicate theorem: {name}")
        types[name] = " ".join(proposition.split())
    return types


class VestingParityTests(unittest.TestCase):
    def test_generated_cases_match_standalone_and_parity(self):
        with tempfile.TemporaryDirectory() as directory:
            subprocess.run(
                [sys.executable, "-I", "-B", str(UNIVERSAL / "scripts/process_blueprint.py"),
                 str(BLUEPRINT), "linear_vesting.linear_vesting", "--out", "Formal/Vesting",
                 "--check", "malformedRedeemer"],
                cwd=directory, stdout=subprocess.DEVNULL, check=True, timeout=30,
            )
            generated = theorem_types((Path(directory) / "Formal/Vesting/Checks.lean").read_text())

        standalone = theorem_types((TESTS / "Standalone/Checks.lean").read_text())
        parity = theorem_types((TESTS / "Parity.lean").read_text())
        self.assertEqual(generated.keys(), {PREFIX + case for case in CASES})
        self.assertEqual(standalone.keys(), generated.keys())
        for case in sorted(CASES):
            expected = generated[PREFIX + case]
            with self.subTest(case=case, source="Standalone/Checks.lean"):
                self.assertEqual(standalone[PREFIX + case], expected)
            with self.subTest(case=case, source="Parity.lean"):
                expanded, arrow, _ = parity[case].partition("↔")
                self.assertEqual(arrow, "↔")
                self.assertEqual(expanded.strip(), f"({expected})")


if __name__ == "__main__":
    unittest.main()
