# BEAN LYF M4 — Windows / Godot 4.7.2 verification handoff

**Purpose:** verify the current assigned-branch M4 source on Windows. This is a test handoff only; it changes no M4 implementation and makes no runtime-pass claim.

## 1. Source identity and working tree

- Repository: `jon0471-dot/BEAN-LYF`
- Branch: `arena/7fd2f066-bean-lyf`
- Local `HEAD`: `979011e1f640374733fb36a7aeefcda98c242d55`
- `HEAD` is the merged M3 baseline; M4 is present as local working-tree changes, not as a commit.
- No branch switch, commit, push, or PR was made for this handoff.

### Modified tracked files

- `app/run_checks.py`
- `app/scripts/core/config.gd`
- `app/scripts/data/life_store.gd`
- `app/scripts/data/repository.gd`
- `app/scripts/life/life_core.gd`
- `app/scripts/main.gd`

### Untracked files

- `BEAN_INTELLIGENCE_STABILIZATION_AUDIT.md` — pre-existing audit; preserved and not edited.
- `app/scripts/life/simulation_engine.gd`
- `app/tests/life_core_checks.gd`
- `docs/M4_IMPLEMENTATION_REPORT.md`
- `docs/M4_LIFE_CORE_ARCHITECTURE.md`
- `docs/M4_WINDOWS_VERIFICATION_HANDOFF.md` — this handoff.

### Ignored files present at handoff

`git status --short --ignored` showed these ignored groups; they are not M4 source changes:

- `references/` (specifically `references/awesome-gamedev-agent-skills/`): 321 files, approximately 15 MB.
- Python bytecode cache files (7):
  - `app/__pycache__/build_windows.cpython-311.pyc`
  - `app/__pycache__/run_checks.cpython-311.pyc`
  - `app/tests/__pycache__/test_build_windows.cpython-311.pyc`
  - `app/tests/__pycache__/test_run_checks.cpython-311.pyc`
  - `tests/__pycache__/test_summarize_frames.cpython-311.pyc`
  - `tests/__pycache__/test_verify_backup.cpython-311.pyc`
  - `tools/__pycache__/summarize_frames.cpython-311.pyc`

The ignored `references/` content and audit file were preserved. Recheck the actual checkout on the Windows machine: ignored/cache inventory can differ by machine.

## 2. Required Windows setup

1. Use the assigned branch/source above. Transfer the full current working tree, including **all untracked source/test/doc files**; a normal commit-only checkout does not contain these M4 changes.
2. Install/use the official **Godot 4.7.2 Stable** Windows build. Prefer its console executable for headless checks, typically named `Godot_v4.7.2-stable_win64_console.exe`; confirm the exact downloaded filename and official version string before testing.
3. Install Python 3 on PATH (`python --version`). The existing runner uses Python to isolate test user data and orchestrate Godot processes.
4. Do not point the test runner at personal/live Godot user data. The runner creates temporary isolated data and removes it after the run. For manual UI testing, use a separate temporary `%APPDATA%` as described below.

## 3. Exact import and automated test commands

Run these in **PowerShell**, from the repository root. Set the paths to the actual local checkout and Godot executable:

```powershell
$Repo = (Get-Location).Path
$Project = Join-Path $Repo 'app'
$Godot = 'C:\Godot\Godot_v4.7.2-stable_win64_console.exe'

# Confirm the requested engine build (must report 4.7.2.stable).
& $Godot --version

# Import the project, scan resources/scripts, and exit without opening the GUI.
& $Godot --headless --path $Project --editor --quit
if ($LASTEXITCODE -ne 0) { throw "Godot headless import failed: $LASTEXITCODE" }

# Run the repository's full isolated headless suite, including M4, Forge and Studio.
python app\run_checks.py $Godot
if ($LASTEXITCODE -ne 0) { throw "BEAN LYF headless suite failed: $LASTEXITCODE" }
```

The import step can be run again after fixes. It is not by itself a test pass. The runner repeats its own import step, checks the scripts with Godot `--check-only`, runs the suites and restart checks, and verifies outcomes. It creates fresh temporary user data and rejects unsafe user-data paths. Preserve the full console output and exit code as verification evidence.

### Optional focused M4 run

Use the full runner above first. If a focused M4 rerun is needed, run the test script with isolated user data (do not use the ordinary personal `%APPDATA%`):

```powershell
$Data = Join-Path $env:TEMP 'bean-lyf-m4-focused'
New-Item -ItemType Directory -Force $Data | Out-Null
$OldAppData = $env:APPDATA
$OldLocalAppData = $env:LOCALAPPDATA
$OldHome = $env:HOME
$OldTestRoot = $env:BEAN_LYF_TEST_ROOT
try {
    $env:APPDATA = $Data
    $env:LOCALAPPDATA = $Data
    $env:HOME = $Data
    $env:BEAN_LYF_TEST_ROOT = $Data
    & $Godot --headless --path $Project --script res://tests/life_core_checks.gd
    $M4Exit = $LASTEXITCODE
} finally {
    $env:APPDATA = $OldAppData
    $env:LOCALAPPDATA = $OldLocalAppData
    $env:HOME = $OldHome
    $env:BEAN_LYF_TEST_ROOT = $OldTestRoot
}
if ($M4Exit -ne 0) { throw "M4 GDScript suite failed: $M4Exit" }
```

This focused invocation uses a dedicated temporary data root. The suite verifies its `user://` location is below `BEAN_LYF_TEST_ROOT` before it writes. Close Godot before removing `$Data` if the test process did not exit cleanly. Do not run this against a path containing real user saves.

## 4. GDScript test entry points

### M4-specific

- `app/tests/life_core_checks.gd` (`res://tests/life_core_checks.gd`) — registered in `app/run_checks.py`; direct `--script` entry point shown above. It exercises profile/identity, blueprint migration compatibility, need updates and configurable rules, goal selection/progress/completion/cancellation, behavior selection, seeded replay, memory append/retrieval/consultation, fixed-step/pause/resume/speed, save/reload, v1 life-profile migration, and invalid-state rejection.

### Existing regression suites that must remain green

- Forge: `res://tests/forge_checks.gd`
- Forge snapshot restart: `res://tests/forge_restart.gd` with `write` then `read` arguments.
- Creature Studio: `res://tests/creature_studio_checks.gd`
- The complete runner also includes foundation, M2, foundation/repository, restart/settings, concurrent-save, renderer and `--check-only` checks. Use the full `app/run_checks.py` runner so those are not inadvertently omitted.

### Expected terminal evidence for every runner stage

| Runner stage | Required success evidence |
|---|---|
| `--version` | Version text identifies `4.7.2.stable` (confirm the official distribution/version string). |
| Editor import (`--editor --quit`) | Exit code 0; no import/script error. The runner records import failure and fails the overall run even if independent checks continue. |
| Each registered `--check-only --script` target | Exit code 0 and no `ERROR:` or `SCRIPT ERROR:` lines. This includes the changed `main.gd`, `life_core.gd`, `simulation_engine.gd`, `life_store.gd`, `repository.gd`, plus all Forge, Studio, renderer and test scripts in the runner list. |
| `foundation_checks.gd` | `RESULT ... passed, 0 failed`, exit 0. The runner expects exactly two known blocked-directory diagnostics, prints `EXPECTED DIAGNOSTICS`, and rejects any extra/missing diagnostics. |
| `forge_checks.gd` | `FORGE RESULT ... passed, 0 failed`, exit 0. |
| `m2_checks.gd` | `M2 RESULT ... passed, 0 failed`, exit 0. |
| `foundation2_checks.gd` | `FOUNDATION2 RESULT ... passed, 0 failed`, exit 0. |
| `creature_studio_checks.gd` | `M3 CREATURE STUDIO: ... passed, 0 failed`, exit 0. |
| `life_core_checks.gd` | Expected `M4 LIFE CORE: 94 passed, 0 failed`, exit 0. The expected count is the current test script's 60 assertion call sites plus 3 extra loop iterations for the four-tick goal case and 31 extra paired-step iterations for the 32-tick replay. If source changes before testing, recalculate from the actual test file rather than relying on 94. |
| `forge_restart.gd write` then `read` | Write exits 0; reader prints `FORGE_RESTART_READ PASS`, exits 0. |
| `restart_check.gd write`, `stale`, then `read` | Each exits 0 and prints `RESTART_WRITE`, `RESTART_STALE PASS`, and `RESTART_READ PASS` respectively. Windows does not run the POSIX unreadable-directory case. |
| Ten concurrent-save rounds | Ten `CONCURRENT ... one saved, one rejected, snapshot verified` lines; exactly one writer wins per round. |
| Ten-second app process smoke check | Exit 0 with no unexpected engine/script errors. |
| Backup/restore | `BACKUP/RESTORE: settings copy SHA-256 matched ... file(s)` and restored `restart_check.gd read` passes. |
| Windows permission-specific runner stage | `PERMISSIONS: actual chmod check skipped (requires unprivileged Linux)` is expected on Windows; this POSIX-only test is skipped by design, not failed. |
| Overall runner | Exit code 0 and all rows above satisfied. Any other nonzero exit, timeout, unexpected `ERROR:`/`SCRIPT ERROR:`, or nonzero failures is a failed run. |

Do not treat `--check-only` as running test assertions: it checks engine script loading/parsing. The `--script` executions are what run the assertions. The `94` M4 count is an expected count derived from the current source, not evidence that the suite has run.

## 5. Runtime/UI verification walkthrough

Run the automated suite before the manual pass. For a clean manual pass, use a separate temporary app-data location rather than the focused test folder:

```powershell
$ManualData = Join-Path $env:TEMP 'bean-lyf-m4-manual'
New-Item -ItemType Directory -Force $ManualData | Out-Null
$OldAppData = $env:APPDATA
$OldLocalAppData = $env:LOCALAPPDATA
$OldHome = $env:HOME
$GodotGui = 'C:\Godot\Godot_v4.7.2-stable_win64.exe'
try {
    $env:APPDATA = $ManualData
    $env:LOCALAPPDATA = $ManualData
    $env:HOME = $ManualData
    & $GodotGui --path $Project
} finally {
    $env:APPDATA = $OldAppData
    $env:LOCALAPPDATA = $OldLocalAppData
    $env:HOME = $OldHome
}
```

In the application:

1. Open **Forge**, create a minimal creature with a body, save it, then return to the main shell. This ensures the existing repository has a saved creature for Life Core to select.
2. Open **Life Core / Profiles**, select the saved creature, verify that its profile loads and the status shows its revision/identity. Optionally stage an identity attribute and save; verify it remains after restarting the app.
3. Record the displayed initial tick, seed, needs, current behavior/goal and memory panel. Use an isolated creature/profile so previous state does not confuse the observation.

### Start, pause, resume, and single-step

- With a saved creature selected, click **Start simulation**. Expect the button/status to change to pause/running and the tick to advance at one tick per simulation second at 1× (render-frame timing may make the wall-clock observation approximate).
- Click **Pause simulation**. Expect a paused status and unchanged tick/needs/behavior while waiting several seconds.
- Click **Resume simulation**. Expect ticks to continue from the prior tick, not restart at zero.
- When paused, click **Step one tick**. Expect exactly one tick of simulation state to advance. The control should be disabled while running.
- Select another supported speed (0.25×, 0.5×, 1×, 2× or 4×). The speed and tick rate should reflect the selected multiplier. Unsupported speeds are rejected by the engine tests.

### Fixed-step determinism

- The authoritative deterministic proof is the M4 script: it binds two profiles with identical state and injected seed `1234567` to the same world, advances each 32 single ticks, and compares serialized simulation and memory state for equality.
- It also checks the clock contract: 0.5 seconds at 1× yields 0 ticks; pause blocks advancement; resume preserves the half-second accumulator; another 0.5 seconds yields one tick; 2× advances one tick for the next 0.5 seconds.
- In the UI, compare only broad behavior (tick and selected speed). Do not expect identical wall-clock tick counts across runs with different frame scheduling. The UI does not expose a seed editor; controlled seed replay is covered in the headless M4 test.

### Needs and goal transitions

- The M4 test creates a local fixture with hunger at 0.98 and food at the creature's start position. Expect `seek_resources`, hunger reduction, one simulation tick and a resource event. It separately checks that low energy selects `rest`, high curiosity selects `explore`, a nearby placed creature permits `interact`, and unsuitable conditions with shelter select an environmental response.
- The goal fixture supplies an `Explore the habitat` goal with priority 1.0. Expect it to win selection, progress to 100% over four one-tick steps, and transition to `complete`. A second goal is explicitly cancelled and must become `cancelled`.
- The UI can display/edit goals and cancel them; the automated fixture controls needs/world precisely. The current Environment Studio UI creates named environments but does not offer object/placement/condition editing, so food/shelter/social scenarios are established by the test fixture, not by UI setup.

### Memory recording and retrieval

- With the food fixture, expect a resource experience to be appended. The test then queries `LifeCore.retrieve_memories(..., "food resource", 4)` and requires a matching result; the decision selector must report that it consulted relevant memories.
- The replay test compares the complete memory arrays across two same-seed runs. The UI's Life Core panel should list the most recent experiences after ticks; the Memory overview should show persisted records after refresh.
- Memory is a bounded local event log (512 entries); it does not represent subjective experience or learning. Retrieval is rule-based relevance/recentness, not AI or semantic inference.

### Save/load and schema-v1 migration

- Automated save/reload: save a profile with tick 17 and identity attributes, instantiate a fresh store, load it, and verify tick, stable creature ID/name and attributes.
- Automated v1 migration: write a schema-v1 life-profile fixture, load it as schema v2 while preserving previous memory and identity, then save revision 2. Verify the original revision-1 snapshot remains and the migrated state is written as a new snapshot.
- UI check: click **Save life profile**, note the new revision, close and reopen the app under the same manual data root, reselect the same creature and confirm identity/profile/tick/memory. A saved `running` flag resumes when a profile is opened; the application does not simulate elapsed offline time.
- The migration fixture is generated by the M4 automated test; the existing UI does not provide a v1 import/migration button. Do not manually edit a real profile to create the fixture.

### Forge regression

- The full runner executes `forge_checks.gd` and the two-process `forge_restart.gd write/read` check. Expect process exit code 0, no unexpected `ERROR:`/`SCRIPT ERROR:` output, Forge checks reporting zero failures, and the restart reader reporting `FORGE_RESTART_READ PASS`.
- For manual smoke verification, open Forge, edit a creature, save, navigate away and back; confirm its saved identity and parts remain available. The automated suite is the stronger coverage for editing, undo/redo, validation, snapshots, import/export and migration.

### Creature Studio regression

- The full runner executes `creature_studio_checks.gd`. Expect process exit code 0, a `M3 CREATURE STUDIO: ... passed, 0 failed` summary and no engine/script errors. It checks local prompt parsing/specification, stable identity, project persistence/export/import, actual generated mesh surfaces and preview controls without a network/model call.
- For manual smoke verification, open the existing Studio page, create/load a local procedural project, inspect the 3D preview and controls, then return to Life Core. Do not infer remote generation/audio/video capabilities from this offline regression suite.

## 6. Windows operator checklist

Record each row as PASS/FAIL with console output or UI notes. Do not mark a row PASS based on source inspection alone.

| Done | Check | Exact command/action | Expected result and pass/fail rule |
|---|---|---|---|
| [ ] | Godot version + project import | Run the `--version` and `--headless --path $Project --editor --quit` commands in section 3. | Version is Godot 4.7.2 Stable; import returns 0 with no parser/import errors. Any other version, nonzero exit, or engine error = FAIL for this environment. |
| [ ] | Full isolated suite | Run `python app\\run_checks.py $Godot` from the repository root. | Runner exits 0; all expected suite summaries/restart checks and no unexpected engine diagnostics (see expected-output table). Nonzero, timeout, missing output or failures = FAIL. |
| [ ] | M4 core, needs, goals, behavior, memory, deterministic replay | Full suite includes `life_core_checks.gd`; focused command is in section 3. | `M4 LIFE CORE: 94 passed, 0 failed`, exit 0. Checks include need rules and updates, goal priority/progress/completion/cancellation, rest/explore/interact/environment response, memory append/query/consultation, and identical seeded 32-tick state+memory replay. Any failed check or changed unreviewed test count = FAIL/investigate. |
| [ ] | Fixed-step pause/resume/speed | The same M4 entry point executes the controlled clock assertions; additionally perform the UI actions in section 5. | Assertions show no early 0.5-second tick, no paused advance, accumulator preservation on resume, 1×/2× timing and rejection of 3×. UI pause keeps tick stable; resume continues; one-step adds exactly one tick. Any mismatch = FAIL. |
| [ ] | Save/load and v1 life migration | The M4 entry point executes isolated revisioned save/load and legacy-profile fixture migration. | Tick 17, identity and attributes reload; v1 loads as v2 preserving memory; next save creates revision 2 without replacing revision 1. Any data loss, identity mismatch or error = FAIL. |
| [ ] | Forge regression | Full suite invokes `forge_checks.gd` and `forge_restart.gd write/read`. | `FORGE RESULT ... passed, 0 failed`; `FORGE_RESTART_READ PASS`; exit 0. Otherwise FAIL. |
| [ ] | Creature Studio regression | Full suite invokes `creature_studio_checks.gd`. | `M3 CREATURE STUDIO: ... passed, 0 failed`; exit 0. Otherwise FAIL. |
| [ ] | GUI launch + visual inspection | Launch GUI using the isolated `%APPDATA%` command in section 5. Open Forge, save a creature, then Life Core; visually inspect controls, labels, status, needs/goals/memory and navigation. Capture a screenshot and note resolution/scaling. | App launches with no error dialog or script error; existing Forge, Studio and Life Core pages are reachable and readable; observations/screenshots recorded. Missing controls, crash, or unhandled error = FAIL. |
| [ ] | UI restart/persistence | In the same isolated manual data root, save Life Core state, close normally, launch again with the same environment, reselect creature. | Revision/profile/identity and observed state reload; running state behavior matches current code (running flag resumes; no offline elapsed time). Any missing or corrupted save = FAIL. |
| [ ] | Windows-only non-POSIX runner stages | Observe full runner output. | `PERMISSIONS: actual chmod check skipped (requires unprivileged Linux)` is expected on Windows; this platform skip is not a test failure and must not be reported as a Windows permissions pass. |

## 7. Acceptance evidence and expected outcomes

Record the following with the handoff result:

- `& $Godot --version` output identifies Godot 4.7.2 Stable.
- Headless import exit code is 0.
- Full runner exit code is 0; all checks finish; M4, Forge and Studio summaries report zero failures; restart checks pass; no unexpected engine or script diagnostics.
- Manual UI notes include app-data isolation used, creature/profile identity, observed tick/speed before and after pause/resume/step, persistence revision before/after reopen, and any screenshots/logs.
- A test failure, import/parser error, timeout, unexpected diagnostic or save/reload mismatch is a failure to investigate—not a pass to waive. Preserve the complete logs and exact command/environment.

## 8. Known limitations / do not overclaim

- **No Godot 4.7.2 import or runtime verification has passed yet.** Previous static `gdparse`, Python tests and whitespace checks do not prove Godot compatibility or execution.
- The fixed-step loop is renderer-independent and seeded, but the visible UI ticks are driven by process frame deltas; exact tick timing can be affected by a slow/frozen app. Do not compare wall-clock timing as the determinism test.
- No creature/world renderer or interactive placement editor is added by M4. The environment screen currently creates named environment records only; deterministic test fixtures supply resource/shelter/other-creature scenarios.
- The UI does not expose a manual seed control. Seed injection/replay is verified in the GDScript test.
- Schema-v1 **life profile** migration is covered by the fixture; blueprint v1/v2 continues through the existing blueprint migration. This is not an assertion that every historical external file has been tested.
- Goal/action balance and memory usefulness still need hands-on tuning after runtime verification. No AI/remote service, multiplayer, hosted dependency, consciousness or genuine-emotion feature is part of this handoff.
- A passing headless suite does not replace a GUI walkthrough and screenshot evidence.

## 9. Transfer patch: extraction/application on Windows

The prepared source transfer is `artifacts/BEAN_LYF_M4_WINDOWS_HANDOFF.patch` with its `.patch.sha256` sidecar. The ZIP bundle `artifacts/BEAN_LYF_M4_WINDOWS_HANDOFF.zip` contains the patch, patch checksum and manifest; its separate `.zip.sha256` sidecar verifies the bundle. The patch contains the 11 intended M4 source/test/documentation paths (six modified tracked files and five intended new files), excludes ignored/generated files, and excludes the unrelated `BEAN_INTELLIGENCE_STABILIZATION_AUDIT.md`.

In PowerShell, extract into a fresh temporary transfer folder (the commands refuse to overwrite an existing folder):

```powershell
$Bundle = 'C:\transfer\BEAN_LYF_M4_WINDOWS_HANDOFF.zip'
$ExpectedZipHash = ((Get-Content ($Bundle + '.sha256') -Raw).Trim() -split '\s+')[0].ToLowerInvariant()
$ActualZipHash = (Get-FileHash -Algorithm SHA256 $Bundle).Hash.ToLowerInvariant()
if ($ActualZipHash -ne $ExpectedZipHash) { throw "Bundle SHA-256 mismatch: $ActualZipHash" }
$TransferDir = Join-Path $env:TEMP 'bean-lyf-m4-transfer-extracted'
if (Test-Path $TransferDir) { throw "Choose a fresh extraction directory: $TransferDir" }
Expand-Archive -LiteralPath $Bundle -DestinationPath $TransferDir
```

From PowerShell in the target checkout already at the expected base revision, verify base and inner patch checksum, check applicability, then apply:

```powershell
$Patch = Join-Path $TransferDir 'BEAN_LYF_M4_WINDOWS_HANDOFF.patch'
$ExpectedBase = '979011e1f640374733fb36a7aeefcda98c242d55'
$ActualBase = (git rev-parse HEAD).Trim()
if ($ActualBase -ne $ExpectedBase) { throw "Wrong base: $ActualBase" }
$ActualHash = (Get-FileHash -Algorithm SHA256 $Patch).Hash.ToLowerInvariant()
$ExpectedHash = ((Get-Content ($Patch + '.sha256') -Raw).Trim() -split '\s+')[0].ToLowerInvariant()
if ($ActualHash -ne $ExpectedHash) { throw "Patch SHA-256 mismatch: $ActualHash" }
git apply --check $Patch
if ($LASTEXITCODE -ne 0) { throw "Patch does not apply cleanly: $LASTEXITCODE" }
git apply $Patch
if ($LASTEXITCODE -ne 0) { throw "Patch application failed: $LASTEXITCODE" }
git status --short --branch
```

Do not switch branches, run `git clean`, reset, stash, commit or push. The patch has been checked against a clean temporary archive of the expected base; the Windows operator should still check the actual base and checksum before applying.

## 10. Do not alter source during this handoff

This handoff made no M4 implementation edits. Preserve the pre-existing untracked audit file. Do not commit, push, publish a PR, change branches, or claim Godot verification passed. If a runtime defect is found, return the exact failing command/log and reproduction steps for a separately authorized fix pass.
