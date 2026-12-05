# BEAN LYF

BEAN LYF is a Windows-first, local-first digital-life platform in development. Its intended center is a creature and its persistent life—not a generic chatbot. The project remains incomplete and unreleased; local care and deterministic simulation do not require model inference, cloud AI, or an account.

## Playable meadow (new first-launch experience; graphical verification pending)

The project now opens into a **2D meadow** with creature naming, appearance/trait choices, live Life Core simulation, tap-to-guide movement, feed/play/rest/water/greeting interactions, and local checkpoint saves. The older Forge, Studio, 3D viewer and other existing tools remain accessible through **Open Studio**. This is an implementation candidate, **not** a Windows build or a verified gameplay acceptance result: this sandbox cannot download the checksum-verified Godot 4.7.2 release asset, and Windows/graphics validation must still be performed by the owner.

On Windows, unpack the official Godot 4.7.2 standard editor, open `app/project.godot`, then press F6 to run the currently selected scene or F5 to run the project (default `res://scenes/playable.tscn`). With the Godot executable on PATH, from the repository root:

```powershell
Godot_v4.7.2-stable_win64.exe --path app
python app/run_checks.py C:\path\to\Godot_v4.7.2-stable_win64.exe
```

Choose a name, colour, personality and shape, then select **Welcome to the meadow**. Click the habitat to guide your creature; use the care actions on the right. **Save progress**, close and reopen, and choose the creature in **My creatures**. Data remains in the existing Godot `user://` stores; the optional Python cognitive service is not required for this deterministic first-play loop. Test with disposable user-data on development systems; do not move or delete an owner's `user://` directory. A graphical launch/restart test and screenshots have **not** been run in this environment.

## Current status: M5.2.3 Imagination Studio in progress; headless Godot verification passed; visual acceptance pending

The Godot app includes the earlier M5.2 creature-care slice and M5.2.2 persistent living-creature work. M5.2.3 integrates typed imagination drafts, structured editing, bounded anatomy, synchronized Forge/3D previews, draft history and explicit approval. The built-in parser is deterministic and offline; it is not model inference, and no configured natural-language provider is claimed. Official Godot 4.7.2 headless verification and the Windows/Pester/Python workflow passed on the current branch (run `46576508213`). Headless verification exercises the 3D meshes, but its framebuffer is unavailable: six screenshot captures were skipped, so graphical UI review and visual sign-off remain pending. A separate graphical run and full restart acceptance are also outstanding. This is not a release or Windows-readiness claim. See the [M5.2.3 Studio report](docs/M5_2_3_IMAGINATION_STUDIO.md), [M5.2.2 living-creature report](docs/M5_2_2_LIVING_CREATURES.md), [M5.2 implementation report](docs/M5_2_CREATURE_CENTRIC_PLATFORM.md), [RIISHE boundary report](docs/RIISHE_WORKING_REPORT.md), [SQLite evaluation](docs/SQLITE_EVALUATION.md), and [renderer architecture](docs/RENDERER_ARCHITECTURE.md).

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
- [M5.2 creature-centric care, memory and learning vertical slice](docs/M5_2_CREATURE_CENTRIC_PLATFORM.md)
- [M5.1-C pinned llama.cpp source audit](docs/M5_1_C_LLAMA_CPP_SOURCE_AUDIT.md)
- [Testing and gate status](TESTING_STRATEGY.md)
- [Roadmap](MILESTONE_ROADMAP.md)
- [Development-agent rules](AI_DEVELOPMENT_GUIDE.md)
