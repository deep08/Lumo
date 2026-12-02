import unittest
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
MOBILE = ROOT / "mobile"
SKIP = {"node_modules", ".expo", "dist", "web-build"}
SECRET_MARKERS = (
    "ANTHROPIC_API_KEY",
    "SUPABASE_KEY",
    "SUPABASE_URL",
    "service_role",
    "sk-ant-",
)


def source_files():
    for path in MOBILE.rglob("*"):
        if not path.is_file():
            continue
        if any(part in SKIP for part in path.parts):
            continue
        if path.suffix.lower() not in {".ts", ".tsx", ".js", ".json"}:
            continue
        yield path


class WebBuildSecretTests(unittest.TestCase):
    def test_mobile_source_does_not_reference_private_credentials(self):
        matches = []
        for path in source_files():
            text = path.read_text(encoding="utf-8", errors="ignore")
            for marker in SECRET_MARKERS:
                if marker in text:
                    matches.append(f"{path.relative_to(ROOT)} contains {marker}")
        self.assertEqual(matches, [])

    def test_only_public_expo_env_is_read(self):
        readers = []
        for path in source_files():
            text = path.read_text(encoding="utf-8", errors="ignore")
            if "process.env." not in text:
                continue
            for line in text.splitlines():
                if "process.env." in line:
                    readers.append(line.strip())
        self.assertTrue(readers)
        for line in readers:
            self.assertIn("EXPO_PUBLIC_API_URL", line)
            self.assertNotIn("SUPABASE", line)
            self.assertNotIn("ANTHROPIC", line)


if __name__ == "__main__":
    unittest.main()
