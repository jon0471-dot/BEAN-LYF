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

On Windows use the exact Godot console executable and `python` in PowerShell. The check runner isolates its user data in a temporary directory, checks project import, the headless suite, separate persistence and stale-write processes, ten two-process save races on disposable data, disposable settings backup/restore and headless startup. It returns failure for unexpected engine errors even when Godot exits zero. The export-wrapper and runner Python tests use simulated subprocess results and do not test Godot export. A headless test is not a visual or Windows test. Inspect all output, not just exit codes. The export preset is present but not verified; no packaged build is claimed.

## Storage and safety

The Godot project uses the engine's platform-specific `user://` directory under `BEAN LYF` (on Windows normally `%APPDATA%\\BEAN LYF`; verify on the target system). It stores versioned settings snapshots in `settings/` and event-code-only session logs in `logs/`, separate from application files. The settings store is **only for UI preferences**, not the intended SQLite entity store. Snapshots are written to a temporary file then renamed to a new numbered file; earlier snapshots are retained and startup falls back to a previous valid snapshot on corruption. Unsupported future schemas disable saving. A new save uses a directory lock and compares the caller's loaded revision before promoting a snapshot. A conflicting save leaves the newer snapshot and the unsaved controls intact; use **Discard unsaved edits & reload** to intentionally reload before saving. The lock is cooperative: older versions or external tools that ignore it can still conflict, and filesystem/power-failure durability and Windows concurrency remain unverified; avoid mixed versions and prefer one running instance. Logs intentionally contain fixed event codes rather than user-provided data; log-open failures are displayed. Never delete the user-data folder on upgrade or uninstall without explicit user authorization.

If the settings directory cannot be opened for reading, saving is disabled rather than treating the directory as empty. The warning reports the failure without deleting existing snapshots. This failure mode was exercised with actual unprivileged Linux directory permissions, not Windows ACLs.

The **Local data** page displays the actual user-data path, current settings snapshot count, and log count; refresh reads the filesystem again. A successful load does not verify write permissions. It does not create or manage a database or implement backup/restore.

### Recovering an interrupted settings lock

If a save says the lock is busy, wait for any other save to finish. If the warning persists, **close every BEAN LYF instance and ensure no save is running**. Back up the complete user-data directory first; then inspect `settings/.settings-save-lock`. Only after confirming that all instances have exited, remove that empty lock directory, not any snapshots or `pending_*.tmp` files. Reopen and inspect settings. If the lock is not an empty directory or its origin is unclear, preserve it and investigate instead. Lock recovery is manual and has not been validated on Windows.

## Manual acceptance still required

On a real Windows test machine, record OS, CPU/RAM/GPU/driver, official binary and template hashes. Import and run, inspect layout at common resolutions and 100/110/125% text sizes, use all navigation, change settings, quit and restart, verify settings recovery and warning paths, inspect logs, test backup/restore on a disposable data copy, and capture actual screenshots. Test with network disconnected and monitor listeners and attempted outbound traffic. Follow the [M1-specific Windows visual and control protocol](M1_WINDOWS_VISUAL_VERIFICATION.md) and the [M0.2 technical protocol](WINDOWS_VERIFICATION.md). Graphical appearance, packaging, SQLite binding, performance, offline behavior, and clean Windows launch are **not verified** here.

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

## Fresh M1 continuation — 28 November 2026

Starting from the then-current main at `f8ba7cb0d4a1e35cd320bfd15059f80ee1fc13ff`, this continuation adds local-data inspection, explicit settings reload, revision conflict detection and cooperative serialized snapshot writes. No original source documents or M0.2 status were changed.

- The custom graphics-disabled Linux engine identified above ran the updated strict runner. **Exit 1**: the editor import again emitted ten fontconfig errors and two theme warnings. Seven script checks, **33/33** functional assertions, separate-process write/stale rejection/read, headless startup, ten paired-process same-revision save exercises (one snapshot, one rejected per round), and disposable one-snapshot copy/hash/read succeeded. Two directory creation errors were intentionally triggered by the negative test. [Sanitized transcript](reports/M1-fresh-headless-checks-2026-11-28.txt).
- Python tests: 10/10 runner/export-wrapper tests (simulated subprocesses) and 6/6 existing frame analyzer tests passed. No real export was performed.
- No graphical Godot, X server or GPU device is available here. The official release API still redirects its binary to a host inaccessible from this sandbox. No screenshot or Windows build is claimed. Test actual Windows rendering, controls and text-size layout, manual stale-lock recovery and concurrent saves on the target filesystem. Validate offline/no-listener behavior, performance, backup/restore, and SQLite integration separately. M1 and M0.2 gates remain unpassed.

## M1.2 hardening — 28 November 2026

- A fresh continuation of the merged PR #3 started from live main `edb0add078b44d5587420c20c3871dc27c14802c`; the original workspace was left untouched. The settings store now fails closed if the snapshot directory cannot be opened; Local data reports an unavailable count rather than zero. Tests cover all nine settings combinations, all four navigation entries, simulated log/save failures and the future-schema warning. Signal-driven headless tests do not verify mouse, keyboard or visual rendering.
- Two graphics-disabled **custom source builds**, not official binaries, were tested on Debian 12 x86-64 using Godot source tag `4.7.2-stable`, commit `ed1daf0bf001b61586d9930840f2f1394092c079`. The original `fontconfig=no` build SHA-256 `01c0871722a5862d020b262d3c8267608e884e05be2824e4686974515a5ff591` produced 10 fontconfig import errors; strict runner exited **1**. Its [full sanitized output](reports/M1.2-stripped-headless-2026-11-28.txt) retains errors and warnings.
- Rebuilt a separate copy of the same source and options documented in [headless build notes](HEADLESS_BUILD.md), except `fontconfig=yes` (Godot's `use_sowrap` default is enabled), using the system fontconfig runtime (Debian `libfontconfig1` 2.14.1-4). The new custom binary SHA-256 is `9bfd979551f8d7e17de67f8abece610ace2edb201820389579190bc60b5539eb`; version `4.7.2.stable.custom_build.ed1daf0bf`. The rebuild completed with SCons 4.8.1 and `-j2` (23m59s reported). This is not graphical, official, a Windows build, or independently reproduced. With this build the identical runner exited **0** and the ten fontconfig errors did not recur. The import still emitted **two editor theme warnings**, retained in the [full sanitized output](reports/M1.2-font-enabled-headless-2026-11-28.txt); their cause is not resolved. The deliberate blocked-directory negative test emitted two expected errors, which remain visible and must match exactly in count; any additional engine errors still fail the runner.
- Font-enabled run: **43/43** functional assertions, seven script checks, headless startup, separate-process write/stale/read, ten bounded two-process save attempts, and a disposable snapshot copy/hash/read succeeded. An actual unprivileged Linux `chmod 000` settings-directory test blocked reads/saves and preserved snapshot hashes; this does not verify Windows ACLs. Python suites: 11/11 simulated runner/export-wrapper tests and 6/6 frame analyzer tests. No actual Windows export was attempted.
- Official release asset downloads still redirect to `release-assets.githubusercontent.com`, which this environment cannot reach (`SSL_ERROR_SYSCALL`). No display server, graphical Godot, GPU device, Windows runtime, or actual screenshots were available. `unshare -n` failed with `Operation not permitted`. A static search of application scripts found no named socket/HTTP APIs but is not proof of offline operation or absence of network activity. Low-spec hardware performance, Windows launch/export and SQLite binding remain unverified; the [owner-side M1 protocol](M1_WINDOWS_VISUAL_VERIFICATION.md) lists exact next steps. No creature creation or Life Engine was implemented. M0.2 and M1 gates remain **not passed**.
