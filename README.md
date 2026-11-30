# BEAN LYF

BEAN LYF is planned as a Windows-first, local-first digital-life platform. The Life Engine—not a chatbot or a creature editor—is the intended core. Core use must not require BEAN servers, cloud AI, a network listener, or an account. A provisional native desktop foundation and an early Creature Forge are in development; the Life Engine is not implemented.

## Current status: foundation built; M1/M2 provisional; M0.2 gate not passed

The owner has [authorized M1](docs/source/BEAN_LYF_M1_Start_Authorization.md) while M0.2 remains open. The native Godot desktop foundation ([architecture](docs/FOUNDATION_ARCHITECTURE.md)) provides a 10-area shell, shared design system, repository layer over versioned local stores, a working 2D renderer, and a separate 3D procedural preview path added in the in-progress M3 increment. It is incomplete and is not a released application. See [M1 development and verification](docs/M1_DEVELOPMENT.md). The [M2 Creature Forge](docs/M2_CREATURE_FORGE.md) provides hierarchical 2D blueprints (schema v2, v1 migration), canvas editing, six animation presets with deterministic playback, reduced-motion mode, and local keyword interpretation. The M3 Creature Studio currently has a deterministic local parser and procedural geometry fallback; it is not a live BEAN AI integration or a complete production pipeline, and runtime/graphical verification remains pending. Environment and Life Core exist as validated data contracts with real profile/environment editing; simulation is not implemented. No Life Engine simulation, SQLite integration, Windows build or release readiness is claimed. See [SQLite evaluation](docs/SQLITE_EVALUATION.md) and [renderer architecture](docs/RENDERER_ARCHITECTURE.md).

Authoritative requirements are the unmodified [master directive v1.1](docs/source/BEAN_LYF_MASTER_BUILD_DIRECTIVE_v1.1.md), [M0.1 v1.1](docs/source/BEAN_LYF_M0.1_Final_Development_Specification_v1.1.md), the later M1 authorization, and the owner's subsequent M2 implementation authorization. Earlier v1.0 copies and reports remain for history. Where old M0.2-only language conflicts with the M1 authorization, the latter governs; no M0.2 gate is waived.

## M0.2 progress snapshot

**IN PROGRESS — GATE NOT PASSED.** The owner authorized publication of this incomplete snapshot, not a milestone release. A custom, graphics-disabled Linux source build of Godot 4.7.2 was used for limited headless tests: 12/12 assertions passed, and 6/6 Python analyzer tests passed. The editor import exited 0 but logged 10 fontconfig errors and 2 theme warnings. These results do not demonstrate Windows readiness or Compatibility rendering.

Official binaries and export templates have not been downloaded or checksum-verified. Windows export and clean launch, reference-hardware performance, offline/network monitoring, SQLite binding and license acceptance, graphical rendering and screenshots remain unverified. See the [latest test output](docs/reports/publication-tests-2026-11-28.txt), [requirement matrix and evidence](docs/reports/M0.2-continuation.md), [original feasibility report](docs/reports/M0.2-feasibility.md), [Windows verification and benchmark protocol](docs/WINDOWS_VERIFICATION.md), [official download and checksum instructions](docs/WINDOWS_OFFICIAL_DOWNLOAD.md), [stack and SQLite review](TECH_STACK_AND_LICENSES.md), and [custom headless build notes](docs/HEADLESS_BUILD.md).

**Updated specifications:** Both v1.1 documents and the owner’s M1 authorization are included unchanged alongside the historical documents. M0.2 reports describe the state at the time recorded and do not imply that Windows or hardware checks have since passed.

## Run the desktop project

```sh
godot --path app
python3 app/run_checks.py /absolute/path/to/godot
```

Godot 4.7.2 standard is a provisional candidate. Check the exact toolchain and see [M1 instructions](docs/M1_DEVELOPMENT.md) before running. No graphical or Windows success is implied by these commands.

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
- [M5.1 RIISHE local chat and llama.cpp adapter](docs/M5_1_RIISHE_LLAMA_CPP.md)
- [M5.1-C pinned llama.cpp source audit](docs/M5_1_C_LLAMA_CPP_SOURCE_AUDIT.md)
- [Testing and gate status](TESTING_STRATEGY.md)
- [Roadmap](MILESTONE_ROADMAP.md)
- [Development-agent rules](AI_DEVELOPMENT_GUIDE.md)
