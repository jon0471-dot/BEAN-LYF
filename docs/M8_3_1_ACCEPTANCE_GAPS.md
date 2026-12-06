# M8.3.1 acceptance status (not a Windows/Rust pass)

Source base: verified `main` merge `22d8f25e4cc44558f25322269671c613a4992b3f` (M8.3 PR #51). This correction adds a transactional v3 migration shape check and a realistic v2 migration regression (identity, activity, state, timestamps, settings and a separate local memory SQLite file). It adds an IPC-boundary regression using Tauri's documented `test::mock_builder`, `mock_context` and `get_ipc_response` APIs. The test drives the real command handlers against an isolated temp database and synthetic, **test-only** PNG. None of this is LAXII inference.

| Check | Observed in Linux sandbox |
| --- | --- |
| `npm run test:ui --prefix app` | Passed: 4 jsdom tests with mocked IPC. |
| `npm run build --prefix app` | Passed: TypeScript and Vite production build. |
| `python -m compileall -q bean_ai tools` | Passed. |
| Focused Python image/RIISHE suite | 26 tests: 25 passed, 1 skipped (real model not supplied). |
| Full Python suite | 140 tests: 2 skipped, 1 failure and 1 error. Both pre-existing: missing `docs/M5_1_RIISHE_LLAMA_CPP.md`, and `test_phase2_sqlite_snapshot` pending-file assertion. |
| `cargo fmt --check` | Blocked: `cargo: command not found` (exit 127). |
| `cargo test --manifest-path app/src-tauri/Cargo.toml` | Blocked: `cargo: command not found` (exit 127). New Rust tests have **not run**. |
| `cargo check --manifest-path app/src-tauri/Cargo.toml` | Blocked: `cargo: command not found` (exit 127). |
| `cargo clippy --manifest-path app/src-tauri/Cargo.toml --all-targets -- -D warnings` | Blocked: `cargo: command not found` (exit 127). |
| Windows installer and installed desktop acceptance | Blocked: no Windows host/toolchain in this sandbox. Self-hosted `Windows desktop acceptance` run `47592141733` was queued when checked, not passing. No workflow dispatched or rerun. |

The mock IPC test is a **source test added for future execution**, not an executed integration result. The full M8.3.1 definition of done remains unmet until a compatible Rust toolchain successfully runs formatting, tests, check and clippy, and a Windows installed application passes the real UI/restart acceptance steps. M8.2 real-model inference remains incomplete independently of artwork approval.
