"""PyInstaller entry point; imports the same private desktop protocol as development."""
from bean_ai.desktop_ipc import main

if __name__ == "__main__":
    raise SystemExit(main())
