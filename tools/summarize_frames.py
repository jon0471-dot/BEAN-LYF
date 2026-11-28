#!/usr/bin/env python3
"""Summarize measured per-frame durations; this does not capture frames or benchmark Godot."""
import argparse
import csv
import json
import math
import statistics
import sys
from pathlib import Path


def summarize(path: Path) -> dict:
    with path.open(newline='', encoding='utf-8-sig') as stream:
        reader = csv.DictReader(stream, strict=True)
        if not reader.fieldnames or reader.fieldnames.count('frame_ms') != 1:
            raise ValueError('CSV must contain exactly one frame_ms column')
        durations = []
        for row_number, row in enumerate(reader, 2):
            if None in row or any(value is None for value in row.values()):
                raise ValueError(f'row {row_number}: malformed CSV row')
            try:
                value = float(row['frame_ms'])
            except ValueError as exc:
                raise ValueError(f'row {row_number}: frame_ms must be numeric') from exc
            if not math.isfinite(value) or value <= 0 or value > 60000:
                raise ValueError(f'row {row_number}: frame_ms must be finite, > 0 and <= 60000')
            durations.append(value)
    if not durations:
        raise ValueError('CSV must contain at least one frame')
    elapsed_ms = math.fsum(durations)
    tail_count = max(1, math.ceil(len(durations) * 0.01))
    slowest = sorted(durations, reverse=True)[:tail_count]
    return {
        'frames': len(durations),
        'sampled_seconds': elapsed_ms / 1000,
        'average_fps': len(durations) * 1000 / elapsed_ms,
        'one_percent_low_fps': 1000 / statistics.mean(slowest),
        'slowest_frame_count': tail_count,
        'mean_frame_ms': statistics.mean(durations),
        'max_frame_ms': max(durations),
    }


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('csv_file', type=Path, help='CSV with one frame_ms column; warm-up already removed')
    args = parser.parse_args()
    try:
        result = summarize(args.csv_file)
    except (OSError, ValueError, csv.Error, UnicodeError) as exc:
        print(f'error: {exc}', file=sys.stderr)
        return 2
    print(json.dumps(result, indent=2, allow_nan=False))
    return 0


if __name__ == '__main__':
    sys.exit(main())
