#!/usr/bin/env python3
"""Export a provisional Windows build to a new, empty directory outside Git."""
import argparse
import hashlib
import pathlib
import subprocess
import sys

PROJECT = pathlib.Path(__file__).resolve().parent
REPOSITORY = PROJECT.parent


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('godot', type=pathlib.Path, help='verified official Godot 4.7.2 standard console executable')
    parser.add_argument('output_dir', type=pathlib.Path, help='existing empty output directory outside the repository')
    args = parser.parse_args()
    engine = args.godot.resolve()
    output = args.output_dir.resolve()
    if not engine.is_file():
        parser.error('Godot executable does not exist')
    if not output.is_dir() or any(output.iterdir()):
        parser.error('output directory must exist and be empty')
    if output == REPOSITORY or REPOSITORY in output.parents:
        parser.error('output directory must be outside the repository')
    try:
        version = subprocess.run([str(engine), '--version'], capture_output=True, text=True, check=False)
    except OSError as exc:
        print('Could not start Godot:', exc, file=sys.stderr)
        return 1
    print('Godot version:', version.stdout.strip(), flush=True)
    if version.returncode != 0 or not version.stdout.strip().startswith('4.7.2.stable.official'):
        print('Expected official Godot 4.7.2 standard; stop and verify the download.', file=sys.stderr)
        return 2
    artifact = output / 'BEAN-LYF.exe'
    command = [str(engine), '--headless', '--path', str(PROJECT), '--export-release', 'Windows Desktop', str(artifact)]
    print('Running:', ' '.join(command), flush=True)
    try:
        result = subprocess.run(command, check=False)
    except OSError as exc:
        print('Could not start the export:', exc, file=sys.stderr)
        return 1
    if result.returncode:
        return result.returncode
    if not artifact.is_file() or not artifact.stat().st_size:
        print('Export returned success but produced no executable.', file=sys.stderr)
        return 1
    for item in sorted(output.iterdir()):
        if item.is_file():
            print('SHA256', hashlib.sha256(item.read_bytes()).hexdigest(), item.name)
    return 0


if __name__ == '__main__':
    sys.exit(main())
