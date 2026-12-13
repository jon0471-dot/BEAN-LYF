"""Package the private Python child on Windows before Tauri's NSIS build."""
from __future__ import annotations

import os
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


def main() -> int:
    if os.name != "nt":
        print("The Windows worker must be packaged and tested on Windows", file=sys.stderr)
        return 2
    import PyInstaller  # noqa: F401 - fail if this build dependency is absent

    target = ROOT / "app" / "src-tauri"
    command = [sys.executable, "-m", "PyInstaller", "--noconfirm", "--clean", "--onefile",
               "--name", "riishe-worker", "--paths", str(ROOT),
               "--collect-data", "bean_ai", "--distpath", str(target / "resources"),
               "--workpath", str(target / "target" / "pyinstaller" / "work"),
               "--specpath", str(target / "target" / "pyinstaller" / "spec"),
               str(ROOT / "tools" / "riishe_worker_entry.py")]
    return subprocess.call(command, cwd=ROOT)


if __name__ == "__main__":
    raise SystemExit(main())
