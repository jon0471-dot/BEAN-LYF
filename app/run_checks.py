#!/usr/bin/env python3
"""Run reproducible M1 headless checks with isolated, disposable user data."""
import hashlib
import os
import pathlib
import shutil
import subprocess
import sys
import tempfile

PROJECT = pathlib.Path(__file__).resolve().parent


def isolated_env(data):
    env = os.environ.copy()
    env.update(XDG_DATA_HOME=str(data), XDG_CONFIG_HOME=str(data), XDG_CACHE_HOME=str(data),
               HOME=str(data), APPDATA=str(data), LOCALAPPDATA=str(data), BEAN_LYF_TEST_ROOT=str(data))
    return env


def run(command, env):
    print('$', ' '.join(command), flush=True)
    try:
        result = subprocess.run(command, env=env, check=False, timeout=90, capture_output=True, text=True)
    except subprocess.TimeoutExpired as exc:
        # Preserve partial output: parser/runtime tests can hang after printing
        # their last successful phase marker, which is essential for diagnosis.
        for output, stream in ((exc.stdout, sys.stdout), (exc.stderr, sys.stderr)):
            if output:
                if isinstance(output, bytes):
                    output = output.decode(errors='replace')
                print(output, end='' if output.endswith('\\n') else '\\n', file=stream, flush=True)
        print('ERROR: check timed out after 90 seconds', file=sys.stderr, flush=True)
        return 1
    except OSError as exc:
        print('ERROR: could not start Godot:', exc, file=sys.stderr, flush=True)
        return 1
    print(result.stdout, end='', flush=True)
    print(result.stderr, end='', file=sys.stderr, flush=True)
    errors = [line for line in (result.stdout + '\n' + result.stderr).splitlines()
              if line.startswith('ERROR:') or line.startswith('SCRIPT ERROR:')]
    if 'res://tests/foundation_checks.gd' in command and '--check-only' not in command:
        # The deliberate blocked-directory case triggers this exact diagnostic
        # twice. Keep all output visible and fail on extra/missing diagnostics.
        expected = [line for line in errors if line.startswith('ERROR: Could not create directory:')
                    and "not_a_directory/child'." in line.replace('\\', '/')]
        if len(expected) != 2:
            print('CHECK FAILED: expected exactly two blocked-directory diagnostics, observed',
                  len(expected), file=sys.stderr, flush=True)
            return 1
        errors = [line for line in errors if line not in expected]
        print('EXPECTED DIAGNOSTICS: two blocked-directory errors (shown above)', flush=True)
    print('EXIT', result.returncode, flush=True)
    if errors:
        print('CHECK FAILED: unexpected engine error output', file=sys.stderr, flush=True)
        return 1
    return result.returncode


def concurrent_saves(base, env):
    # Competing processes use the same initial revision and a fresh directory
    # each round. This is a bounded local-filesystem exercise, not a proof for
    # every filesystem or mixed-version clients.
    for attempt in range(10):
        processes = []
        try:
            for page in ('home', 'settings'):
                command = base + ['--script', 'res://tests/concurrent_save.gd', '--', str(attempt), page]
                processes.append(subprocess.Popen(command, env=env, stdout=subprocess.PIPE,
                                                  stderr=subprocess.PIPE, text=True))
            results = [p.communicate(timeout=90) for p in processes]
        except (OSError, subprocess.TimeoutExpired) as exc:
            for process in processes:
                if process.poll() is None:
                    process.kill()
                process.communicate()
            print('ERROR: concurrent test could not complete:', exc, file=sys.stderr)
            return 1
        if sorted(p.returncode for p in processes) != [0, 3] or any(
            'ERROR:' in out or 'ERROR:' in err for out, err in results
        ):
            print('ERROR: concurrent save outcomes:', results,
                  [p.returncode for p in processes], file=sys.stderr)
            return 1
        winner = ('home', 'settings')[[p.returncode for p in processes].index(0)]
        directory = pathlib.Path(env['BEAN_LYF_TEST_ROOT']) / 'BEAN LYF' / ('race_' + str(attempt))
        snapshots = list(directory.glob('settings_*.cfg'))
        if len(snapshots) != 1 or ('start_page="' + winner + '"') not in snapshots[0].read_text(encoding='utf-8') or (directory / '.settings-save-lock').exists():
            print('ERROR: concurrent save inventory, contents, or lock invalid', file=sys.stderr)
            return 1
        print('CONCURRENT', attempt + 1, 'one saved, one rejected, snapshot verified', flush=True)
    return 0


def main():
    if len(sys.argv) != 2:
        print('Usage: python3 app/run_checks.py /path/to/godot', file=sys.stderr)
        return 2
    if not (sys.platform.startswith('linux') or sys.platform == 'win32'):
        print('Test user-data isolation has only been configured for Linux and Windows; refusing to run.', file=sys.stderr)
        return 2
    godot = str(pathlib.Path(sys.argv[1]).resolve())
    with tempfile.TemporaryDirectory(prefix='bean-lyf-m1-tests-') as temporary:
        root = pathlib.Path(temporary)
        live = root / 'live'
        restored = root / 'restored'
        live.mkdir()
        restored.mkdir()
        env = isolated_env(live)
        base = [godot, '--headless', '--path', str(PROJECT)]
        checks = [
            [godot, '--version'],
            base + ['--editor', '--quit'],
            *[base + ['--check-only', '--script', script] for script in (
                'res://scripts/life/simulation_engine.gd', 'res://scripts/forge/preview.gd',
                'res://scripts/forge/forge.gd', 'res://scripts/forge/creature_spec.gd',
                'res://scripts/data/repository.gd',
                'res://scripts/ui/components.gd', 'res://scripts/orbit_art.gd',
                'res://scripts/session_log.gd', 'res://scripts/settings_store.gd',
                'res://tests/foundation_checks.gd', 'res://tests/restart_check.gd',
                'res://tests/concurrent_save.gd',
                'res://scripts/forge/blueprint.gd', 'res://scripts/forge/interpreter.gd',
                'res://scripts/forge/blueprint_store.gd', 'res://scripts/forge/preview.gd',
                'res://scripts/forge/animation.gd',
                'res://scripts/life/life_core.gd',
                'res://scripts/world/environment.gd',
                'res://scripts/core/config.gd', 'res://scripts/core/app_state.gd',
                'res://scripts/core/app_services.gd', 'res://scripts/core/model_capability_registry.gd',
                'res://scripts/ai/riishe_chat_client.gd', 'res://scripts/ai/creature_brain_client.gd', 'res://scripts/ai/riishe_chat.gd', 'res://scripts/data/life_store.gd',
                'res://scripts/data/env_store.gd', 'res://scripts/data/asset_store.gd',
                'res://scripts/data/migrations.gd', 'res://scripts/data/creature_project_store.gd',
                'res://scripts/ui/theme.gd',
                'res://scripts/creature/creature_blueprint.gd', 'res://scripts/creature/creature_catalog.gd',
                'res://scripts/render/renderer.gd', 'res://scripts/render/creature_3d_renderer.gd',
                'res://scripts/creature/creature_review.gd', 'res://scripts/creature/creature_morphology.gd',
                'res://scripts/creature/imagination_draft_store.gd', 'res://scripts/creature/imagination_studio.gd',
                'res://scripts/creature/approval_journal.gd', 'res://scripts/creature/approval_recovery.gd',
                'res://scripts/forge/creature_studio.gd', 'res://scripts/main.gd',
                'res://tests/riishe_page_checks.gd', 'res://tests/riishe_rpc_client_checks.gd', 'res://tests/creature_brain_rpc_checks.gd',
                'res://tests/riishe_real_inference_checks.gd',
                'res://tests/m523_paired_process_restart.gd',
                'res://tests/m523_crash_probe.gd', 'res://tests/m523_recovery_probe.gd',
                'res://tests/m523_recovery_matrix.gd', 'res://tests/m523_concurrent_approval.gd',
                'res://tests/m523_cross_draft.gd', 'res://tests/m523_offline_replay.gd',
                'res://tests/m523_claim_recovery.gd',
                'res://tests/forge_checks.gd', 'res://tests/m2_checks.gd',
                'res://tests/foundation2_checks.gd', 'res://tests/forge_restart.gd',
                'res://tests/creature_studio_checks.gd', 'res://tests/life_core_checks.gd',
                'res://tests/living_creature_checks.gd', 'res://tests/imagination_studio_checks.gd',
                'res://tests/approval_journal_checks.gd', 'res://tests/m523_claim_namespace_checks.gd',
                'res://tests/m523_draft_publication_checks.gd', 'res://tests/approval_recovery_checks.gd',
                'res://tests/phase2_catalog_checks.gd', 'res://tests/playable_game_checks.gd',
            )],
            base + ['--script', 'res://tests/foundation_checks.gd'],
            base + ['--script', 'res://tests/forge_checks.gd'],
            base + ['--script', 'res://tests/m2_checks.gd'],
            base + ['--script', 'res://tests/foundation2_checks.gd'],
            base + ['--script', 'res://tests/creature_studio_checks.gd'],
            base + ['--script', 'res://tests/riishe_page_checks.gd'],
            base + ['--script', 'res://tests/life_core_checks.gd'],
            base + ['--script', 'res://tests/living_creature_checks.gd'],
            base + ['--script', 'res://tests/imagination_studio_checks.gd'],
            base + ['--script', 'res://tests/approval_journal_checks.gd'],
            base + ['--script', 'res://tests/m523_claim_namespace_checks.gd'],
            base + ['--script', 'res://tests/m523_draft_publication_checks.gd'],
            base + ['--script', 'res://tests/approval_recovery_checks.gd'],
            base + ['--script', 'res://tests/playable_game_checks.gd'],
            base + ['--script', 'res://tests/forge_restart.gd', '--', 'write'],
            base + ['--script', 'res://tests/forge_restart.gd', '--', 'read'],
            base + ['--script', 'res://tests/restart_check.gd', '--', 'write'],
            base + ['--script', 'res://tests/restart_check.gd', '--', 'stale'],
            base + ['--script', 'res://tests/restart_check.gd', '--', 'read'],
            base + ['--quit-after', '10'],
        ]
        import_failed = False
        for command in checks:
            result = run(command, env)
            if result and '--editor' in command:
                # Continue the independent tests but do not report a clean import.
                import_failed = True
            elif result:
                return result
        if sys.platform.startswith('linux') and os.geteuid() != 0:
            # Exercise actual POSIX permissions on disposable data. Restore
            # directory permissions even when the check fails or times out.
            permission_dir = live / 'BEAN LYF' / 'restart_test'
            before = {p.name: hashlib.sha256(p.read_bytes()).digest() for p in permission_dir.iterdir() if p.is_file()}
            original_mode = permission_dir.stat().st_mode & 0o777
            try:
                permission_dir.chmod(0)
                permission_result = run(base + ['--script', 'res://tests/restart_check.gd', '--', 'unreadable'], env)
            finally:
                permission_dir.chmod(original_mode)
            after = {p.name: hashlib.sha256(p.read_bytes()).digest() for p in permission_dir.iterdir() if p.is_file()}
            if permission_result or before != after or not before:
                print('ERROR: unreadable-directory check or snapshot preservation failed', file=sys.stderr)
                return 1
            print('PERMISSIONS: unreadable directory blocked saving; snapshot hashes preserved', flush=True)
        else:
            print('PERMISSIONS: actual chmod check skipped (requires unprivileged Linux)', flush=True)
        if concurrent_saves(base, env):
            return 1
        # Backup/restore exercise is limited to the disposable settings test data.
        source = live / 'BEAN LYF' / 'restart_test'
        target = restored / 'BEAN LYF' / 'restart_test'
        if not source.is_dir():
            print('ERROR: isolated settings source missing', file=sys.stderr)
            return 1
        shutil.copytree(source, target)
        source_files = sorted(p.relative_to(source) for p in source.rglob('*') if p.is_file())
        target_files = sorted(p.relative_to(target) for p in target.rglob('*') if p.is_file())
        if not source_files or source_files != target_files or any(
            hashlib.sha256((source / p).read_bytes()).digest() != hashlib.sha256((target / p).read_bytes()).digest()
            for p in source_files
        ):
            print('ERROR: backup file inventory or SHA-256 mismatch', file=sys.stderr)
            return 1
        print('BACKUP/RESTORE: settings copy SHA-256 matched', len(source_files), 'file(s)', flush=True)
        restored_result = run(base + ['--script', 'res://tests/restart_check.gd', '--', 'read'], isolated_env(restored))
        return restored_result or (1 if import_failed else 0)


if __name__ == '__main__':
    sys.exit(main())
