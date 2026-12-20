import pathlib
import subprocess
import sys
import tempfile
import unittest


ROOT = pathlib.Path(__file__).resolve().parents[2]
SCRIPT = ROOT / "apk" / "inject_update.py"
SOURCE_INDEX = ROOT / "index.html"


class InjectUpdateTest(unittest.TestCase):
    def test_injects_and_is_idempotent(self):
        with tempfile.TemporaryDirectory() as td:
            tmp = pathlib.Path(td)
            (tmp / "index.html").write_text(
                SOURCE_INDEX.read_text(encoding="utf-8"), encoding="utf-8"
            )
            (tmp / "update").mkdir(parents=True, exist_ok=True)
            (tmp / "app" / "storage").mkdir(parents=True, exist_ok=True)
            (tmp / "app" / "storage" / "config.js").write_text(
                (ROOT / "app" / "storage" / "config.js").read_text(encoding="utf-8"),
                encoding="utf-8",
            )

            subprocess.run(
                [sys.executable, str(SCRIPT), "1.1.4", str(tmp)],
                check=True,
                capture_output=True,
                text=True,
            )

            html = (tmp / "index.html").read_text(encoding="utf-8")
            self.assertIn("connect-src https://api.github.com", html)
            self.assertEqual(html.count('src="update/update.js"'), 1)
            self.assertEqual(html.count('href="update/update.css"'), 1)
            self.assertIn('src="update/update-config.js"', html)
            config = (tmp / "update" / "update-config.js").read_text(encoding="utf-8")
            self.assertIn('"1.1.4"', config)
            self.assertIn('"jabar-reda/adkar"', config)
            app_config = (tmp / "app" / "storage" / "config.js").read_text(encoding="utf-8")
            self.assertIn('version: "1.1.4"', app_config)

            subprocess.run(
                [sys.executable, str(SCRIPT), "1.1.4", str(tmp)],
                check=True,
                capture_output=True,
                text=True,
            )
            html2 = (tmp / "index.html").read_text(encoding="utf-8")
            self.assertEqual(html2, html)


if __name__ == "__main__":
    unittest.main()
