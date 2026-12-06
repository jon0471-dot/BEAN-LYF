# BEAN LYF development rules

The current product is a standalone local-first Windows desktop companion, not a game or creative editor. Read the current product vision, roadmap, architecture and decision log before changing code. Historical owner specifications in `docs/source/` remain for provenance; where they describe Godot/game-engine/3D-authoring workflows, the owner's later explicit product correction governs.

## Workflow

- Inspect live repository identity, main SHA, branches, and current changes before editing.
- Preserve all existing user work and data. Do not reset, clean, force-push, rewrite history, or overwrite protected files.
- Use isolated branches/workspaces for substantial changes.
- Make narrowly scoped changes, run applicable type checks, tests, builds and security checks, then inspect the diff.
- Do not publish incomplete work as a finished milestone. Keep owner-review PRs unmerged.
- Never claim a test, build, UI launch, AI inference, screenshot or publication succeeded unless it actually did.
- Verify remote branch SHA after publication.

## Product and safety

No BEAN server, mandatory cloud AI, local HTTP server, telemetry or network listener may be silently introduced. Normal application UI uses local storage and native command allowlists. AI output is untrusted and must never bypass policy, execute arbitrary shell commands, access arbitrary host files or grant permissions. Every side effect must use finite validated schemas, explicit user approvals and auditable records. Preserve original user-data paths and require explicit consent for imports or destructive migrations.

Review third-party versions and licenses before adoption. Do not use game engines, 3D modelling software, external creative-app workflows or user-facing technical model routing. Keep the companion lightweight and 2D-first.
