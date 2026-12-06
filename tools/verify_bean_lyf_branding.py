"""Validate the original BEAN LYF brand masters before building the desktop installer."""
from __future__ import annotations

import struct
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
ASSETS = ROOT / "app" / "public" / "branding"
EXPECTED = {
    "bean-lyf-logo-dark.png": (830, 497),
    "bean-lyf-logo-light.png": (435, 132),
    "bean-lyf-app-icon.png": (512, 512),
}
PNG_SIGNATURE = b"\\x89PNG\\r\\n\\x1a\\n"


def dimensions(path: Path) -> tuple[int, int]:
    data = path.read_bytes()
    if len(data) < 24 or data[:8] != PNG_SIGNATURE:
        raise ValueError(f"{path.name} is not a valid PNG file")
    if data[12:16] != b"IHDR":
        raise ValueError(f"{path.name} has no PNG IHDR header")
    return struct.unpack(">II", data[16:24])


def main() -> int:
    problems: list[str] = []
    for name, expected_size in EXPECTED.items():
        path = ASSETS / name
        if not path.is_file():
            problems.append(f"Missing original branding asset: {path.relative_to(ROOT)}")
            continue
        try:
            actual = dimensions(path)
        except (OSError, ValueError) as exc:
            problems.append(f"Invalid branding asset {name}: {exc}")
            continue
        if actual != expected_size:
            problems.append(f"{name}: expected {expected_size[0]}x{expected_size[1]}, found {actual[0]}x{actual[1]}")
        else:
            print(f"OK {name}: {actual[0]}x{actual[1]} ({path.stat().st_size} bytes)")
    if problems:
        print("\\n".join(problems), file=sys.stderr)
        return 1
    print("All original BEAN LYF branding masters verified.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
