# M1 desktop foundation — provisional development instructions

The application in `app/` is a native Godot project. It is not the M0.2 benchmark project. M1 is **in progress**, not a release; the M0.2 technical gate remains **not passed**. The owner authorized starting M1 before that gate, without freezing the provisional stack. Creature Forge, persistent creature collections and the Life Engine are not implemented.

## Prerequisites and running

Obtain Godot 4.7.2 **standard** and matching export templates from official sources, and independently verify archive digests as described in [official download](WINDOWS_OFFICIAL_DOWNLOAD.md). No binary or export templates are bundled. Candidate version, Compatibility renderer and Windows support remain unverified. In a terminal from the repository root:

```sh
godot --path app --editor
godot --path app
python3 app/run_checks.py /absolute/path/to/godot
python3 -m unittest discover -s tests -v
python3 -m unittest discover -s app/tests -p "test_*.py" -v
```

On Windows use the exact Godot console executable and `python` in PowerShell. The check runner isolates its user data in a temporary directory, checks project import, the headless suite, two separate persistence processes, disposable settings backup/restore and headless startup. It returns failure for unexpected engine errors even when Godot exits zero. The export-wrapper and runner Python tests use simulated subprocess results and do not test Godot export. A headless test is not a visual or Windows test. Inspect all output, not just exit codes. Export is not currently configured or verified; no packaged build is claimed.

## Storage and safety

The Godot project uses the engine's platform-specific `user://` directory under `BEAN LYF` (on Windows normally `%APPDATA%\\BEAN LYF`; verify on the target system). It stores versioned settings snapshots in `settings/` and event-code-only session logs in `logs/`, separate from application files. The settings store is **only for UI preferences**, not the intended SQLite entity store. Snapshots are written to a temporary file then renamed to a new numbered file; earlier snapshots are retained and startup falls back to a previous valid snapshot on corruption. Unsupported future schemas disable saving. Full filesystem durability on power failure and simultaneous-instance writes are not verified; avoid running two instances at once. Logs intentionally contain fixed event codes rather than user-provided data; log-open failures are displayed. Never delete the user-data folder on upgrade or uninstall without explicit user authorization.

## Manual acceptance still required

On a real Windows test machine, record OS, CPU/RAM/GPU/driver, official binary and template hashes. Import and run, inspect layout at common resolutions and 100/110/125% text sizes, use all navigation, change settings, quit and restart, verify settings recovery and warning paths, inspect logs, test backup/restore on a disposable data copy, and capture actual screenshots. Test with network disconnected and monitor listeners and attempted outbound traffic. Follow the [Windows protocol](WINDOWS_VERIFICATION.md). Graphical appearance, packaging, SQLite binding, performance, offline behavior, and clean Windows launch are **not verified** here.

## Provisional Windows export procedure

An unverified x86-64 Windows export preset and an export runner are provided for a development machine with the **official** Godot 4.7.2 standard editor and matching standard export templates installed. Confirm the archive hashes independently first; the runner's version-string check alone is not binary provenance. Create a new empty directory outside this repository, then:

```powershell
python app/build_windows.py C:\path\to\Godot_v4.7.2-stable_win64_console.exe C:\path\to\new-empty-output
```

The script refuses a non-empty or in-repository output directory, runs the release export and prints artifact SHA-256 hashes. It must be tested on Windows; this procedure is **not** evidence of a successful export, clean launch, signing, installer, or reproducibility. Retain export logs and follow the Windows verification protocol.

## Backup and restore design (manual verification pending)

Close the application and copy the complete per-user `BEAN LYF` data directory to a new backup location. Verify the copy using an independently generated SHA-256 manifest. For a restore rehearsal, use a disposable user profile, first preserve its existing data separately, copy the backup into that profile's data directory, verify the manifest again, and launch the app to check settings. Never overwrite an existing user data directory without an explicit decision and a verified backup. An in-app backup/restore workflow and installer/uninstaller are not implemented or tested.

## Evidence from 28 November 2026 — Linux sandbox only

- Built a **custom graphics-disabled** Linux Godot editor from official source tag `4.7.2-stable`, source commit `ed1daf0bf001b61586d9930840f2f1394092c079`, using the build approach in [headless build notes](HEADLESS_BUILD.md). It reported `4.7.2.stable.custom_build.ed1daf0bf`; its SHA-256 was `01c0871722a5862d020b262d3c8267608e884e05be2824e4686974515a5ff591`. This is not the official release binary.
- `python3 app/run_checks.py <custom-godot>` returned **1** because the editor import logged errors, despite exit 0 from Godot. The independent checks continued: six script checks, **20/20** foundation assertions, separate-process settings write/read, headless startup, and a copied disposable settings snapshot whose SHA-256 matched and was read by a new process. [Sanitized actual output](reports/M1-headless-checks-2026-11-28.txt). The deliberately invalid-directory case emitted two expected Godot error messages. The editor import exited 0 but emitted **10 fontconfig errors and two theme warnings** in the stripped build; this is not a clean editor verification.
- Earlier attempts exposed a `Logger` class-name conflict and a packed-array comparison error in the restart test; both were fixed before the final run. The first suite attempt timed out because the script-load error prevented the test from exiting; the runner now has a timeout and checks each script first.
- `python3 -m unittest discover -s app/tests -p 'test_*.py' -v`: **10/10** wrapper/runner tests passed using simulated subprocesses. `python3 -m unittest discover -s tests -v`: **6/6** existing Python regression tests passed. Neither is a Windows export.
- No display, graphical Godot build or GPU device was available; no screenshot, rendered layout inspection, Windows build, performance measurement or manual UI smoke test was produced. `unshare -n true` failed with `Operation not permitted`; no comprehensive listener/outbound monitor was available. Offline operation is **not verified**. SQLite is research only and not integrated. M1 and M0.2 remain **in progress**, with their gates unpassed.
