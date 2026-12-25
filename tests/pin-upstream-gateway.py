"""Exercise release matching and table updates without gh or Nix."""
import importlib.util
import json
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

scripts = Path(sys.argv.pop(1)) if len(sys.argv) > 1 else Path(__file__).resolve().parents[1] / "scripts"
spec = importlib.util.spec_from_file_location("pin", scripts / "pin-upstream-gateway.py")
pin = importlib.util.module_from_spec(spec)
spec.loader.exec_module(pin)

VERSION = "2026.10.10-1"
REV = "a" * 40
SOURCE = f'  releaseVersion = "{VERSION}";\n  rev = "{REV}";\n'
OTHER = SOURCE.replace(VERSION, "2026.10.10")
ENTRY = f'''  "{VERSION}" = {{
    rev = "{REV}";
    sourceHash = "sha256-source";
    buildTimestamp = "2026-10-01T01:02:03Z";
    sessionIconPicker = false;
  }};
'''
TABLE = "{\n" + ENTRY + "\n" + ENTRY.replace(VERSION, "2026.10.10") + "}\n"


class PinTest(unittest.TestCase):
    def test_newest(self):
        history = [("next", OTHER), ("fix", SOURCE), ("bump", SOURCE)]
        self.assertEqual(pin.newest_match(VERSION, REV, history), "fix")
        self.assertIsNone(pin.newest_match(VERSION, REV, history[:1]))

    def test_main_only(self):
        page = [{"sha": "merge", "parents": [{"sha": "fix"}, {"sha": "side"}]},
                {"sha": "side", "parents": []}, {"sha": "fix", "parents": []}]
        with patch.object(pin, "run", side_effect=[json.dumps(page), OTHER, SOURCE]) as run:
            self.assertEqual(pin.newest_match(VERSION, REV, pin.candidates("2026-10-01T01:02:03Z")), "fix")
            self.assertNotIn("path=", run.call_args_list[0].args[-1])
            self.assertTrue(run.call_args_list[-1].args[-1].endswith("?ref=fix"))

    def test_mismatch(self):
        with self.assertRaisesRegex(ValueError, "expected " + REV):
            pin.newest_match(VERSION, REV, [("wrong", SOURCE.replace(REV, "b" * 40)), ("old", SOURCE)])
        with self.assertRaises(ValueError):
            pin.newest_match(VERSION, REV, [("bad", "")])

    def test_pin(self):
        with tempfile.TemporaryDirectory() as root, patch.object(pin, "run") as run:
            table = Path(root) / "releases.nix"
            table.write_text(TABLE)
            run.return_value = "[]"
            self.assertEqual(pin.pin(VERSION, table), 3)
            self.assertEqual(table.read_text(), TABLE)
            for sha in ["b" * 40, "b" * 40, "c" * 40]:
                nar = "sha256-" + "A" * 43 + "="
                run.side_effect = [json.dumps([{"sha": sha, "parents": []}]), SOURCE,
                                   json.dumps({"locked": {"rev": sha, "narHash": nar}})]
                self.assertEqual(pin.pin(VERSION, table), 0)
                result = table.read_text()
                self.assertEqual(pin.PIN.sub("", result), TABLE)
                self.assertEqual(result.count("upstreamGateway"), 1)
                self.assertIn(f'      rev = "{sha}";', result)
                self.assertIn(f'      narHash = "{nar}";', result)


if __name__ == "__main__":
    unittest.main()
