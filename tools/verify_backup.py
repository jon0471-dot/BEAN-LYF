#!/usr/bin/env python3
"""Verify a copied BEAN LYF user-data directory against a SHA-256 manifest.

Usage:
    python3 tools/verify_backup.py <backup_dir> [--manifest <file>]

Without --manifest, the tool writes a manifest to <backup_dir>/SHA256SUMS.txt
covering every file under the directory (except the manifest itself).
With --manifest, it checks every listed file exists and matches its hash,
and reports any extra files not in the manifest.

This verifies copy fidelity only. It does not prove the backup is restorable;
launch BEAN LYF against a disposable copy to test restoration.
"""
import argparse
import hashlib
import pathlib
import sys


def sha256(path: pathlib.Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for chunk in iter(lambda: handle.read(65536), b""):
            digest.update(chunk)
    return digest.hexdigest()


def collect(root: pathlib.Path, manifest_name: str) -> dict[str, str]:
    result = {}
    for item in sorted(root.rglob("*")):
        if item.is_file() and item.name != manifest_name:
            result[str(item.relative_to(root))] = sha256(item)
    return result


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("backup_dir", type=pathlib.Path)
    parser.add_argument("--manifest", type=pathlib.Path, default=None)
    args = parser.parse_args()
    root = args.backup_dir.resolve()
    if not root.is_dir():
        print("ERROR: backup directory does not exist", file=sys.stderr)
        return 1
    manifest_path = args.manifest.resolve() if args.manifest else root / "SHA256SUMS.txt"
    if args.manifest:
        if not manifest_path.is_file():
            print("ERROR: manifest does not exist", file=sys.stderr)
            return 1
        expected = {}
        for line in manifest_path.read_text(encoding="utf-8").splitlines():
            if not line.strip():
                continue
            parts = line.split("  ", 1)
            if len(parts) != 2:
                print("ERROR: malformed manifest line", file=sys.stderr)
                return 1
            expected[parts[1]] = parts[0]
        actual = collect(root, manifest_path.name)
        missing = [name for name in expected if name not in actual]
        mismatched = [name for name in expected if name in actual and actual[name] != expected[name]]
        extra = [name for name in actual if name not in expected]
        if missing or mismatched:
            for name in missing:
                print("MISSING", name)
            for name in mismatched:
                print("MISMATCH", name)
            return 1
        print("VERIFIED", len(expected), "file(s) match manifest")
        if extra:
            print("EXTRA (not in manifest):", ", ".join(extra))
        return 0
    manifest = collect(root, "SHA256SUMS.txt")
    if not manifest:
        print("ERROR: no files to back up", file=sys.stderr)
        return 1
    manifest_path.write_text(
        "".join(f"{digest}  {name}\n" for name, digest in manifest.items()),
        encoding="utf-8",
    )
    print("WROTE", len(manifest), "file(s) to", manifest_path)
    return 0


if __name__ == "__main__":
    sys.exit(main())
