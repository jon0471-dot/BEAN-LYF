import tempfile
import unittest
from pathlib import Path

from bean.codecheck import check


class CheckGeneratedPython(unittest.TestCase):
    def test_execute_real_examples(self):
        result = check("""
def square(x: float) -> float:
    return x ** 2

def distance_squared(x, y):
    value = square(x) + square(y)
    if value > 0:
        return value
    else:
        return 0

assert distance_squared(3, 4) == 25
assert distance_squared(0, 0) == 0
assert 1 < round(distance_squared(-1.0, 2), 3) <= 5.0
""")
        self.assertTrue(result["ok"], result)
        self.assertTrue(result["executed"])
        self.assertEqual(result["passed"], 3)

    def test_failure_retains_evidence(self):
        result = check("def add(x,y): return x+y\nassert add(2,3) == 5\nassert add(1,1) == 3")
        self.assertFalse(result["ok"])
        self.assertTrue(result["executed"])
        self.assertEqual(result["passed"], 1)
        self.assertEqual(result["total"], 2)
        self.assertIn("line 3", result["message"])

    def test_short_circuit_and_conditionals(self):
        result = check("""
def ratio(x, y):
    return x / y if y != 0 else False
def clamp(x):
    return min(10, max(0, abs(x)))
assert not ratio(9, 0)
assert ratio(10, 2) == 5 and clamp(-15) == 10
assert clamp(-5) == 5 or (5 / 0)
""")
        self.assertTrue(result["ok"], result)

    def test_unsupported_code_never_runs(self):
        with tempfile.TemporaryDirectory() as directory:
            destination = Path(directory) / "must-not-exist"
            text = f"open({str(destination)!r},'w').write('modified')"
            for source in (
                text, "import os\n" + text,
                "def f(x):\n    if x: return 1\n    return " + text + "\nassert f(1)",
                "def f(x): return __import__('os')\nassert f(1)",
                "def f(x): return x.__class__\nassert f(1)",
                "def f(x): return [x] * 1000000000\nassert f(1)",
                "def f(x):\n    while x: x += 1\nassert f(1)",
                "def f(x): return 2 * x",
            ):
                result = check(source)
                self.assertTrue(result["syntax_ok"], result)
                self.assertFalse(result["executed"], source)
                self.assertFalse(result["ok"])
            self.assertFalse(destination.exists())

    def test_resource_and_runtime_limits(self):
        for expression in ("2 ** x", "f(x - 1)", "1 / 0", "round(1, x)", "x ** 64 ** 64"):
            result = check(f"def f(x): return {expression}\nassert f(9999999)")
            self.assertFalse(result["ok"], result)
            self.assertTrue(result["executed"], result)
        chain = ["def f0(x): return x"]
        for index in range(1, 12):
            chain.append(f"def f{index}(x): return f{index-1}(x) + f{index-1}(x)")
        result = check("\n".join(chain) + "\nassert f11(1)")
        self.assertIn("step budget", result["message"])

    def test_invalid_and_vacuous_examples(self):
        for source in ("def wrong(: pass", "return 4", "\x00", "", "a" * 16385):
            self.assertFalse(check(source)["syntax_ok"])
        for assertion in ("True", "True or f(9)", "min(1, 2)"):
            result = check(f"def f(x): return x\nassert {assertion}")
            self.assertFalse(result["ok"])
            self.assertEqual(result["passed"], 0)
            self.assertFalse(result["executed"])


if __name__ == "__main__":
    unittest.main()
