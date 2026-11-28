# BEAN LYF — M1 Start Authorization and Execution Directive

**Status:** OWNER-AUTHORIZED — M1 DESKTOP FOUNDATION MAY BEGIN  
**Product:** BEAN LYF  
**Canonical repository:** `https://github.com/jon0471-dot/BEAN-LYF.git`  
**Primary development agent:** Arena Agent Mode  
**Current known remote main (must re-fetch before acting):** `d0d7444af7269ada5f1da5d78443120f062028f1`

## 1. Explicit owner authorization and precedence

The owner explicitly authorizes starting implementation now. This directive supersedes the M0.2-only / “do not start M1 until M0.2 passes” restrictions in the M0.1 v1.1 specification and Master Build Directive v1.1, but only to the extent stated here.

M0.2 remains **IN PROGRESS — GATE NOT PASSED**. Do not rewrite its status or claim its open gates are satisfied. M1 may proceed as a **provisional desktop-foundation implementation** while the outstanding M0.2 verification work remains tracked. The exact engine patch, renderer support, SQLite binding, Windows packaging, and hardware claims remain provisional until evidenced. Do not begin M2 or claim product release readiness without a later owner authorization.

All unchanged product decisions remain locked: BEAN LYF; private repository `jon0471-dot/BEAN-LYF`; Windows-first; low-spec-first; local/offline-first; no BEAN-hosted servers or mandatory cloud AI; 2D-first with lightweight 3D later; fully customizable digital entities; natural-language-assisted and manual creation; independently configurable creature roles; and permission-controlled autonomy.

This directive does not authorize repository visibility changes, a root open-source license, paid purchases/services, public release, deployment, or merging any pull request.

## 2. First implementation milestone: M1 — Desktop Foundation

Implement only the M1 scope defined in the v1.1 specifications:

- Native desktop application shell using the selected Godot/GDScript candidate, subject to the explicit provisional status below.
- Coherent BEAN LYF navigation and a distinctive, polished visual design system; no generic AI-dashboard template or AI-generated visual slop.
- Implemented navigation destinations only. Do not show fake or inert controls; unimplemented destinations must be omitted or clearly marked as planned.
- Local settings with real persistence and validation.
- Local logging, diagnostics, actionable error handling, and crash-safe startup/shutdown behaviour.
- User-data directory conventions, backup/restore design, and preservation of user data during upgrades/uninstall.
- Reproducible development, test, and build scripts.
- Automated smoke tests and documented manual verification.
- No network listener, telemetry, cloud dependency, remote inference, or mandatory account.

Do not build fake creature intelligence or present a static creature editor as the finished product. Creature Forge and the actual Life Engine remain later milestones. M1 should establish clean extension points for them without inventing unimplemented functionality.

## 3. Provisional technology rule

Godot 4.7.2 standard remains a candidate, not a frozen production dependency. The existing custom headless Linux build is not an official release binary and cannot validate Windows export or graphical Compatibility rendering. Use only what is available to create reversible, isolated foundation work. Record the exact binary/source provenance used for every test.

Do not finalize or silently substitute the authoritative database. SQLite remains the intended authoritative local store, but a binding must pass maintenance, source availability, Windows compatibility, license, offline, packaging, and performance review. Until then, settings may use an appropriate native local settings mechanism; any temporary storage used for engineering verification must be explicitly labeled temporary and must not be represented as the permanent entity database.

Do not claim Windows compatibility, low-spec performance, 3D support, offline verification, SQLite readiness, or release readiness without corresponding tests and evidence from the required environment.

## 4. Safe repository/workspace handling

Before edits:

1. Inspect the full Git state, including staged, unstaged, untracked, and ignored-but-owner-relevant files.
2. Preserve the existing Arena workspace and all local v1.1 files, reports, and feasibility tests. Do not reset, clean, overwrite, or discard them.
3. Record a SHA-256 manifest and create a verified backup of the current workspace before operations that could affect it.
4. Fetch and verify the live canonical remote and `origin/main` SHA again. The reported `d0d7444af7269ada5f1da5d78443120f062028f1` is a historical observation, not permission to assume the remote has not moved.
5. Prefer a separate clean worktree/clone based on the freshly verified `origin/main` for M1. Leave the existing dirty/stale workspace untouched. Do not attempt to solve the stale shallow checkout by destructive reset, clean, rebase, or cherry-pick.
6. Keep v1.0 and v1.1 documents byte-for-byte preserved. Add this M1 authorization directive as a dated authority amendment. Do not silently rewrite historical reports; add dated status corrections where required.

If safe separation or backup verification fails, stop and report the exact blocker without modifying the existing workspace.

## 5. Git publication authorization

The owner authorizes M1 work on a dedicated branch:

`feat/m1-desktop-foundation`

After the M1 work is implemented and its available checks have been run:

- Commit only reviewed M1 deliverables and directly required documentation.
- Use normal non-force Git operations only.
- Push the dedicated branch and open a pull request against `main` for review.
- Clearly state that M1 is provisional where M0.2 platform gates remain unresolved.
- Do not merge the PR, update `main` directly, rewrite published history, or change repository visibility.
- Verify the pushed branch SHA, PR head SHA, changed-file inventory, and remote state.

If the branch already exists or the remote has changed, inspect and reconcile without overwriting any other work. Do not reuse a branch with unrelated changes.

## 6. M1 acceptance criteria

M1 may be reported complete only when evidence demonstrates:

1. The Godot project opens in the documented development environment without project/script errors.
2. The native application shell starts and shuts down cleanly in the environment actually tested.
3. Every visible navigation item works or is explicitly marked as planned; there are no fake controls.
4. Local settings can be changed, saved, and recovered after restart.
5. Error/logging paths work and do not leak private user data.
6. Core startup/settings workflows work with networking disabled, with network activity/listeners inspected rather than assumed absent.
7. The app preserves user data across normal restart and documented backup/restore tests.
8. Required automated tests pass, manual smoke tests are recorded, and no known P0/P1 defects remain in M1 scope.
9. Screenshots or recordings show the actual implemented UI, not mockups.
10. Every claimed platform result names the exact OS, engine binary, renderer, hardware, and commands used.

If Windows, SQLite, or another required M1 criterion cannot be verified, report M1 as **in progress / partially implemented**, not complete. Keep M0.2 open and list the unresolved evidence separately.

## 7. Final report

Return:

- Starting remote/main SHA and new branch SHA.
- Backup location and SHA-256 manifest verification.
- Exact engine/binary provenance.
- M1 implementation inventory and changed files.
- Tests actually executed, commands, logs, and outcomes.
- Actual screenshots or recordings where available.
- Local settings persistence evidence.
- Network/offline inspection evidence.
- CPU/RAM/GPU measurements only where actually collected.
- Windows and SQLite status, clearly distinguishing verified from blocked.
- Known defects and limitations.
- Commit SHA, pushed branch, PR number/link, and PR head SHA if published.
- Explicit status of M0.2 and M1.

Never fabricate test results, screenshots, benchmarks, or Windows verification. Do not claim “zero errors” as an absolute guarantee; instead report observed errors and demonstrate that all known release-blocking defects in the tested scope are resolved.
