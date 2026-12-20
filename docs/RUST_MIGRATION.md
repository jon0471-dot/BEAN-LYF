# Windows migration inventory

Baseline 58d5ba990f1e1c34fe199ab6c46f8c200981a490 on main. The [per-file register](migration-files.tsv) covers all 528 tracked paths with Git object IDs, last encountered change across refs, import or heading samples, approximate literal references and matching tests. Counts are conservative signals only. Vite glob loading includes panels with no direct import. The history scan covered 1,737 reachable commits, 349 remote branches and 392 closed pull requests (359 merged). No open pull requests at audit. The latest merge #384 delivered Apollo 11 data. The branch starts here. No Cargo.lock tracked at baseline.

| Area | Existing behaviour and dependencies | Destination and acceptance gate |
|---|---|---|
| spec | Root contracts, ADRs, distribution, Android and milestone notes | Keep as historical requirements. Supersede instructions explicitly in release notes |
| native | Tauri 2, rusqlite migrations v1–4, companion settings, pet life, character JSON revisions, content-addressed PNG approvals, snapshots | Keep tables and commands. Extend with isolated migrations. Require reopening previous DB, backup integrity, approval and restore tests |
| assets | Branding PNG, ICO, six starter SVGs, collection notes | Keep and identify separately from generated assets. Validate branding and rendering |
| placeholder | Whitespace or empty .gitkeep files in populated branding and collection directories | Remove after checking sibling assets, history, no references and successful Vite build. Restore via baseline Git object |
| presentation | HTML, CSS and webview entry points, gallery, studio, downloads | Keep rendering, move action authority behind Tauri commands. Browser preview and UI regression suite must work |
| ui-rules | TS storage, creator policies, panels, simulation, permissions and route dispatch | Port rules to typed Rust validation per panel. Keep JS callers and local storage until data export, import and parity tests pass |
| agent | Python platform, registry policy, tools, consent, memory, conversation, creator, CLI | Native RIISHE runtime, restricted tools and session store. Preserve offline CLI and schema fixtures until Python and Rust contract suites agree |
| inference | GGUF inspection, Qwen lock, llama.cpp, Stable Diffusion, hash proof, resource discovery | Native model adapters. Require pinned artifacts, successful output and cancellation for each claimed backend. Preserve original model IDs including GANGZII, use GANZII for display |
| worker | JSONL DesktopProtocol, worker entry, PyInstaller and smoke | Replace production path with in-process Rust commands. Retain compatibility tests and tools while validating history, chat, creation and image contracts |
| corpus | Source catalog, ledger, evaluation matrix, 40 JSONL batches, 42 owner-reviewed seeds | Preserve exact IDs and review status. Quarantine all 123 draft records. Compare counts and digests, require specialist isolation tests |
| data | Python source connectors, normalization, bulk and SQLite search | Rust import, provenance, retrieval. Keep each connector until source-specific tests and backup migration pass |
| learning | N-gram backend and training jobs | Rust dataset splits, checkpoints, held-out evaluation, explicit promotion and rollback. Retain legacy format readers until compatibility proven |
| delivery | Vite/npm lock, CI, platform scripts, model install, backups, approvals and Android tests | Keep delivery and recovery. Verify offline Windows installer and Android config before retiring old paths |
| regression | Node, Python and embedded Rust tests | Keep coverage. Require equivalent assertions before replacing a test |

Every retirement also requires absence of active runtime, storage and asset dependencies, preservation of user data and a recoverable Git revision. No curated record or platform implementation is a deletion candidate based on age. The initial Windows run found one Internet Archive parser error in 241 Python cases (three skipped) and one memory pinboard failure among 552 UI cases. The baseline Vite build passed.

## Earlier standalone runtime

The [archived Windows runtime](https://github.com/jon0471-dot/BEAN-LYF/tree/codex/archive-bean-lyf-runtimes) preserves the separate two-commit development history through 1d5d2bd. It contains the Godot rig and object generator, private Python workers, Windows adapter, tests and the Pip example. These files can be consulted for behavior and asset compatibility. The Rust workspace on main builds independently. Local models, private libraries, tool installations and temporary files are excluded from the archive.

## Cleanup after validation

The baseline register retains the original paths for traceability. The two desktop verification documents had identical contents at revision 58d5ba9. The complete [desktop testing strategy](../TESTING_STRATEGY.md) remains at the repository root. The duplicate in this folder had no live references. Three empty tracking files were also removed from populated branding, anime and human asset folders. The assets remain tracked.
