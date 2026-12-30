"""ci builds the Java images from ./Dockerfile, docker compose from backend/*/Dockerfile: same tracing in both.

Run with: python -m unittest discover -s .github/scripts -p "test_*.py"
"""
import pathlib
import re
import unittest

ROOT = pathlib.Path(__file__).resolve().parents[2]


def agent(path):
    text = path.read_text(encoding="utf-8")
    return {
        "add": re.search(r"^ADD (?:.*\\\n)*.*$", text, re.M).group(0).split(),
        "env": dict(re.findall(r"(OTEL_\w+)=(\S+)", text.split("\nENV ", 1)[1])),
        "started": '"-javaagent:/opt/opentelemetry-javaagent.jar"' in re.search(r"^ENTRYPOINT .*$", text, re.M).group(0),
    }


class JavaAgent(unittest.TestCase):
    def test_images_of_ci_have_the_agent_of_the_services(self):
        ci = agent(ROOT / "Dockerfile")
        services = sorted((ROOT / "backend").glob("*/Dockerfile"))
        self.assertEqual(len(services), 9)
        for path in services:
            with self.subTest(service=path.parent.name):
                expected = agent(path)
                self.assertTrue(expected["started"])
                self.assertEqual(expected["env"].pop("OTEL_SERVICE_NAME"), path.parent.name)
                self.assertEqual({**ci, "env": {k: v for k, v in ci["env"].items() if k != "OTEL_SERVICE_NAME"}}, expected)

    def test_each_image_is_named_after_its_service(self):
        text = (ROOT / "Dockerfile").read_text(encoding="utf-8")
        self.assertEqual(agent(ROOT / "Dockerfile")["env"]["OTEL_SERVICE_NAME"], "${service}")
        self.assertLess(text.index("ARG service"), text.index("OTEL_SERVICE_NAME"))


if __name__ == "__main__":
    unittest.main()
