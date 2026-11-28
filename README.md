# BEAN LYF

BEAN LYF is planned as a Windows-first, local-first digital-life platform. The Life Engine—not a chatbot or a creature editor—is the intended core. Core use must not require BEAN servers, cloud AI, a network listener, or an account. It does not yet exist as an application in this repository.

## Current status: M0.2 in progress, exit gate blocked

This branch contains the owner's unmodified [master directive](docs/source/BEAN_LYF_MASTER_BUILD_DIRECTIVE.md) and [M0.1 specification](docs/source/BEAN_LYF_M0.1_Final_Development_Specification.md), research, a benchmark-analysis utility, and a Windows verification plan. A separate M0.2-only [Godot spike](feasibility/godot/README.md) is in progress; it is not the product. No product UI, Life Engine, database integration, or Windows build has been implemented or tested. See the [continuation report](docs/reports/M0.2-continuation.md) for the current verification status. See [the feasibility report](docs/reports/M0.2-feasibility.md) and [decision log](DECISION_LOG.md) before starting further work.

## M0.2 progress snapshot

**IN PROGRESS — GATE NOT PASSED.** The owner authorized publication of this incomplete snapshot, not a milestone release. A custom, graphics-disabled Linux source build of Godot 4.7.2 was used for limited headless tests: 12/12 assertions passed, and 6/6 Python analyzer tests passed. The editor import exited 0 but logged 10 fontconfig errors and 2 theme warnings. These results do not demonstrate Windows readiness or Compatibility rendering.

Official binaries and export templates have not been downloaded or checksum-verified. Windows export and clean launch, reference-hardware performance, offline/network monitoring, SQLite binding and license acceptance, graphical rendering and screenshots remain unverified. See the [latest test output](docs/reports/publication-tests-2026-11-28.txt), [requirement matrix and evidence](docs/reports/M0.2-continuation.md), [original feasibility report](docs/reports/M0.2-feasibility.md), [Windows verification and benchmark protocol](docs/WINDOWS_VERIFICATION.md), [official download and checksum instructions](docs/WINDOWS_OFFICIAL_DOWNLOAD.md), [stack and SQLite review](TECH_STACK_AND_LICENSES.md), and [custom headless build notes](docs/HEADLESS_BUILD.md).

**Specification update pending:** The owner indicated both original documents were updated, but no revised files were available in the workspace or uploads at the last check. The copies here preserve the previously supplied originals, not confirmed updated versions. Obtain and compare the revised documents before continuing implementation; do not assume their requirements are unchanged.

## Run the analysis tests

Python 3.11+ is a development-only tool, not a proposed application runtime dependency:

```sh
python3 -m unittest discover -s tests -v
python3 tools/summarize_frames.py path/to/measured_frames.csv
```

The CSV must contain a `frame_ms` column with one positive finite frame duration in milliseconds per row. Other columns are permitted. Remove warm-up frames before analysis. The tool only summarizes data supplied by the operator; it does not capture frames, measure CPU or memory, or validate hardware. See [benchmark protocol](docs/WINDOWS_VERIFICATION.md).

## Documentation map

- [Architecture and contracts](SYSTEM_ARCHITECTURE.md)
- [Stack and licensing evaluation](TECH_STACK_AND_LICENSES.md)
- [Windows verification and benchmark protocol](docs/WINDOWS_VERIFICATION.md)
- [Testing and gate status](TESTING_STRATEGY.md)
- [Roadmap](MILESTONE_ROADMAP.md)
- [Development-agent rules](AI_DEVELOPMENT_GUIDE.md)
