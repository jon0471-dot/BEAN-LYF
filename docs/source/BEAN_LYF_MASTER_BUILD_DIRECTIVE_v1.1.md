# BEAN LYF — Master Build Directive

**Document ID:** BLYF-MASTER-BUILD  
**Version:** 1.1  
**Date:** 28 November 2026  
**Status:** Owner-authorized; M0.2 feasibility and limited in-progress publication authorized; M0.2 gate not passed  
**Product:** BEAN LYF — Local Artificial Life Platform  
**Canonical repository:** `jon0471-dot/BEAN-LYF` — `https://github.com/jon0471-dot/BEAN-LYF.git` (existing private repository; do not create a duplicate)

> **Read-first amendment:** This is version 1.1. The owner amendment at the end supersedes any conflicting repository identity, authorization, or status instructions. M0.2 remains IN PROGRESS — GATE NOT PASSED.

---

## 1. Owner direction and interpretation

The owner has directed that BEAN LYF be built from a clean, independent foundation, with no compromises in engineering quality, user experience, physics, animation, reliability, performance, or functional completeness.

Interpret “no compromise” as a demanding quality standard. It does **not** authorize ignoring software licenses, privacy, security, platform requirements, or applicable law. These protections are part of a professional product.

The owner has authorized development from scratch. This document does not authorize pretending that an entire commercial-grade product can be completed in one unverified pass. Deliver the product in complete, testable milestones. Do not mark a capability complete until it exists, is exercised, and has evidence.

## 2. Locked product definition

**BEAN LYF** is an independent, local-first Windows desktop AI digital-life platform. Users create completely customizable digital entities by describing them, manually editing every supported detail, or combining both workflows. A creature can be a pet, companion, explorer, guardian, experimental organism, or any role the creator defines.

The actual product is the **BEAN LYF Life Engine**: persistent identity, memory, perception, goals, reasoning, decision-making, behaviour, learning/adaptation, and bounded autonomy. Creature editing, graphics, animation, physics, and habitats support that engine; they are not the whole product.

### Locked decisions

- Product name: **BEAN LYF**.
- Independent product and repository; no dependency on other BEAN products.
- Windows desktop first.
- Low-spec compatibility is a primary design constraint.
- No fixed species taxonomy.
- Both description-assisted generation and complete manual customization.
- User-defined roles and purposes.
- 2D first; lightweight 3D included in the product roadmap.
- Autonomous behaviour only inside creator-controlled, application-enforced permissions.
- Local-first, offline-capable operation.
- No BEAN-hosted servers, cloud database, cloud inference, hosted simulation, account server, or mandatory external AI API.
- No local HTTP server or network listener required for normal runtime. Prefer in-process modules and private process pipes where needed.
- User creations, memories, worlds, and saves remain on the user's device by default.
- Paid core download / one-time license; optional LYF+ membership only for separately defined ongoing content or benefits. Existing local creations and core use must not become unusable because an optional subscription expires.

## 3. Quality contract

Do not promise “zero bugs” as an absolute guarantee. Enforce this measurable release standard instead:

1. Zero known release-blocking (P0) or critical (P1) defects at a milestone release gate.
2. Zero failing required automated tests.
3. No unhandled errors in the defined smoke-test workflows.
4. No data loss across normal save/load, app restart, backup, and restore tests.
5. No unauthorized action can cross the policy boundary in the security test suite.
6. No normal runtime dependency on the internet or a BEAN server.
7. No fake, inert, or placeholder controls presented as implemented features.
8. No test, screenshot, preview, benchmark, or functionality claim without evidence.
9. All known limitations, deferred scope, and unresolved defects must be disclosed in the final report.
10. Keep a reproducible build process and verify the packaged Windows artifact, not only the editor project.

Every milestone must include automated testing, manual smoke tests, regression checks, screenshots or a screen recording for UI changes, performance measurements when relevant, and a concise report with the exact commit SHA.

## 4. Clean-start repository requirements

1. The existing canonical repository is `jon0471-dot/BEAN-LYF`; remote URL: `https://github.com/jon0471-dot/BEAN-LYF.git`. Do not create a duplicate repository under `Ebin0471` or another owner.
2. The repository was configured as private by the owner. Keep it private unless the owner explicitly changes visibility.
3. The owner selected README enabled, Godot `.gitignore`, and no root repository license. Do not add an MIT or other root-project license without owner approval. This does not remove the obligation to comply with all third-party dependency and asset licenses.
4. Verify the authenticated GitHub account and current remote state before any write. Never ask the owner to paste a personal access token into chat or commit history.
5. Use `main` as the integration branch and dedicated milestone branches for work.
6. Never force-push, rewrite published history, or use destructive reset/clean commands against owner data.
7. Preserve existing staged, unstaged, untracked, and user-owned work. Commit only files attributable to the authorized BEAN LYF milestone.
8. Preserve product decisions and record proposed deviations in `DECISION_LOG.md` for owner review.
9. Keep secrets, personal tokens, machine-specific paths, private model files, build caches, generated binaries, and user creature data out of Git.

## 5. Technology decision and M0.2 validation

### Preferred engine candidate

Evaluate **Godot Engine 4.7.2 standard (non-.NET) build** as the current preferred engine candidate. The M0.2 report describes a custom headless Linux build from the official source tag; that is not an official release binary and does not prove Windows or graphical-renderer compatibility. Independently verify the official release archive, binary provenance, templates, checksums, and Windows toolchain before freezing the version. Do not use a release candidate as the production baseline. Use GDScript unless measured evidence demonstrates a concrete reason to introduce a native extension or another language.

Preferred rendering baseline: **Compatibility renderer** for the initial low-spec 2D application and later lightweight 3D validation. Confirm actual Windows driver requirements on representative hardware before promising compatibility. Keep rendering quality scalable.

Godot is an engine dependency, not a pre-existing BEAN product. Build BEAN LYF's product logic, life engine, creator workflows, UI, persistence, simulation rules, and brand experience specifically for BEAN LYF. Do not copy a creature editor, pet simulator, or AI companion application as the product foundation.

Official references to use during validation:

- Godot download archive / stable releases: https://godotengine.org/download/archive/
- Godot release policy: https://docs.godotengine.org/en/stable/about/release_policy.html
- Godot Windows export: https://docs.godotengine.org/en/stable/tutorials/export/exporting_for_windows.html
- Godot license: https://godotengine.org/license/

Godot is MIT-licensed. Include required Godot copyright and license notices in the distributed product. Audit every addon, library, font, icon, sound, model, texture, and bundled model weight independently. Do not assume that assets or model weights share the engine's license.

### Architecture candidates to validate

- Native desktop app; no browser wrapper.
- Godot scene/UI layer with a compact modular application core.
- GDScript for most application logic.
- SQLite for authoritative local persistence, using a vetted, maintained binding only after its Windows compatibility, source availability, and license pass review. If no suitable binding passes, document and benchmark a safe alternative before implementation; do not silently switch to flat files as the permanent database.
- Versioned JSON or another documented portable format for creature blueprints and `.lyfpack` exchange packages.
- Deterministic state-machine / behaviour-tree / utility-scoring logic for routine intelligence.
- Optional local language-model integration only through an adapter. It must not be required for routine creature life, save/load, or core use. A network-listening model server is not an acceptable default; prefer an embedded runtime or private standard-input/output child process.
- Separate simulation state from 2D/3D rendering.

Do not finalize a dependency until its maintenance status, Windows support, license, offline behaviour, packaging, and performance have been checked.

## 6. Product architecture

Build a modular monolith, not a microservice system. Initial logical modules:

- Application shell and navigation.
- Creature Forge (description-to-blueprint and manual editor).
- Creature identity and lifecycle.
- Life Engine (perception, attention, state, goals, planning, decisions).
- Behaviour and action execution.
- Memory and experience store.
- Learning/adaptation and version history.
- Permission/policy engine.
- 2D habitat/world simulation.
- 2D renderer and animation system.
- 3D renderer and animation system (later milestone).
- Physics and collision abstraction.
- Multi-entity interaction system.
- Local persistence and migration manager.
- Backup, restore, import, and export manager.
- Optional local model adapter.
- Resource/performance monitor.
- License/entitlement reader, isolated from core local functionality.

All modules communicate through explicit typed interfaces and validated commands/events. Do not let AI output directly mutate the database, execute OS commands, alter permissions, or bypass the application core.

## 7. Core intelligence requirements

### Tier 1 — native lightweight intelligence

Must operate with no model installed and no GPU. Implement routine movement, idle behaviour, exploration, object interaction, goal selection, basic perception of structured world events, and scheduled decisions using deterministic, testable logic.

### Tier 2 — adaptive local behaviour

Use recorded experiences and approved learning rules to update bounded behaviour parameters, preferences, skills/procedures, and goal priorities. Version every significant change and support rollback.

### Tier 3 — optional local model intelligence

Use only for capabilities where flexible language or advanced reasoning materially improves the experience, such as interpreting free-form creature descriptions or optional conversation. Keep it off the critical path. CPU inference must remain possible for supported small models; GPU acceleration is optional. Model downloads are explicit user actions and require source, version, license, and integrity metadata.

### Decision cycle

Observe → interpret → retrieve relevant memory → evaluate goals → plan → propose action → validate against deterministic policy → execute allowed action → record outcome → update permitted state → schedule next cycle.

The model may suggest; the non-AI policy engine authorizes. It cannot grant an entity more permissions.

## 8. Creature creation requirements

### Description workflow

Convert a user description into a structured editable blueprint. Do not imply unrestricted text-to-3D generation. Initially map supported natural-language attributes to procedural body components, colours, materials, appendages, motion presets, personality values, and role settings. Tell the user when a request cannot be represented. Preserve user edits unless the user explicitly requests regeneration or accepts a proposed change.

### Manual workflow

Provide detailed, editable controls for body form, proportions, components, appendages, eyes/sensors, material, colour, patterns, size, movement, animation, visual effects, identity, role, behaviour, goals, abilities, memory, and permissions. Do not constrain all creatures to a humanoid or conventional animal skeleton. Support abstract or non-bodied entities in the data model even if the first renderer represents them with simple shapes.

### Combined workflow

A generated blueprint must be fully editable. The user can manually refine it and save a stable version.

## 9. Physics, animation, and simulation quality

Physics and animation are first-class product systems, not polish to postpone indefinitely.

### Physics requirements

- Use the engine's native physics systems where suitable; do not invent a fragile custom collision engine without a measured need.
- Separate fixed physics ticks from render frames and AI decision cadence.
- Define collision layers/masks explicitly.
- Use deterministic or replayable simulation rules where practical; document any non-deterministic engine behaviour.
- Prevent tunnelling, stuck bodies, jitter, unstable impulses, and invalid world coordinates in supported test scenes.
- Test wall, floor, slope, obstacle, moving-object, boundary, and multi-entity interactions.
- Avoid running expensive physics for dormant or off-screen entities where safe.
- Provide pause and single-step debugging for simulation tests.

### Animation requirements

- Use state-driven animation with clear transitions: idle, locomotion, turn, explore, interact, react, rest/sleep, and custom states.
- Blend transitions without snapping or animation-state deadlocks.
- Support creatures with different component counts and non-standard bodies.
- Separate visual animation from authoritative simulation state.
- Scale animation update cost with visibility and performance mode.
- Keep a reduced-effects / reduced-frame-rate mode for lower-end systems.

### 2D first release

Prioritize readable, expressive 2D creatures, reliable movement, collision, interactive habitat objects, transitions, and persistent world state. 2D must feel finished before 3D is introduced as a second renderer.

### Lightweight 3D later

Use stylized, low-poly assets and restrained lighting/effects. Test with the Compatibility renderer on the baseline target. Do not let 3D requirements degrade the 2D product or the minimum hardware target.

## 10. Local data and user ownership

- Use platform-appropriate per-user data directories.
- Separate application binaries from user data.
- Never delete user data silently during uninstall or update.
- Support backup, restore, portable export, and import validation.
- Assign stable UUIDs to creatures and worlds.
- Store schema versions and perform safe migrations with pre-migration backups.
- Keep each entity's memory and private state isolated.
- Use transactions for multi-record changes.
- Treat imported packages, text, images, and model files as untrusted input.
- Do not package arbitrary executable scripts in `.lyfpack` files.

## 11. Security and privacy boundaries

Default deny for host filesystem, shell/terminal, arbitrary code execution, internet/network, software installation, permission modification, security setting changes, and access to another creature's private memory.

Allowed actions must be explicit, finite, schema-validated, target-scoped, rate-limited, and auditable. All AI-proposed commands pass through the same policy engine. Provide per-creature pause, global emergency stop, and a safe state-preserving shutdown. The emergency stop must not rely on the AI model.

Offline means more than hiding network features. Verify with network disconnected and monitor outbound connections during core workflows. No telemetry or analytics by default. Any optional network operation must be explicitly initiated and disclosed.

## 12. Low-spec performance contract

Treat these as targets to prove, not marketing promises:

- Baseline reference: Windows x64, 8 GB RAM, modern 4-core CPU, integrated graphics, SSD.
- Recommended reference: 16 GB RAM, modern Ryzen 5 / Core i5 class CPU, integrated or dedicated GPU.
- Core 2D operation must not require dedicated GPU or language-model inference.
- Initial benchmark: one habitat, 3 active lightweight entities, defined object count, 1280x720 baseline resolution, at least 30 FPS target on the minimum reference machine; record average, 1% low, CPU, RAM, and frame-time data.
- Recommended system benchmark: same scene and workload with a 60 FPS target.
- Optional local inference must not block the UI or routine behaviour loop.
- Simulation cadence must be decoupled from render frame rate.
- Support performance presets, pause/sleep states, inference queues, and resource budgets.
- Measure packaged builds on real Windows hardware; editor performance is not sufficient evidence.

If a target is missed, profile the bottleneck and fix or transparently revise the target with evidence. Never hide a performance problem by reducing functionality without documenting it.

## 13. Milestone plan and required gates

### M0.2 — Feasibility and toolchain validation

- Confirm Windows development toolchain and supported Godot stable release.
- Build minimal 2D and Compatibility-renderer 3D benchmark scenes.
- Verify SQLite binding options and license.
- Verify Windows export and clean-machine launch.
- Benchmark baseline and recommended hardware where available.
- Prototype fixed-step physics and state-driven animation tests.
- Verify offline operation and no required network listener.
- Produce architecture decision record with chosen versions and licenses.
- Do not build the full application UI yet.

**Exit gate:** chosen stack is evidence-based, builds and launches on Windows, and passes the feasibility benchmark or has a documented, owner-approved exception.

### M1 — Clean application foundation and premium shell

- Create repository and documented build workflow.
- Establish application shell, navigation, settings, theme, and responsive desktop layout.
- Add local logging, error handling, settings, and crash-safe startup/shutdown.
- Add CI or reproducible local scripts for lint/static checks/tests/build.
- No fake controls. Navigation destinations may only appear when they have a real implemented screen or are clearly marked as upcoming.

### M2 — Creature Forge

- Manual creature creation and editing.
- Structured creature blueprint and schema versioning.
- Description-to-blueprint adapter with honest unsupported-field feedback.
- Combined generation/manual editing workflow.
- Save/load, duplicate, archive, export/import.

### M3 — Life Engine foundation

- Stable identity and lifecycle.
- State manager, goals, lightweight planner, decision engine.
- Deterministic policy engine.
- Basic perception and event system.
- Activity monitor with decision/action trace.

### M4 — Memory and adaptation

- Isolated persistent memories.
- Experience records and memory retrieval.
- Bounded learning rules.
- Version history and rollback.
- Backup and restore tests.

### M5 — 2D Habitat and physics

- 2D world editor and habitat objects.
- Physics, collisions, boundaries, movement, and interactions.
- State-driven animations and transition testing.
- Shared authoritative simulation model.

### M6 — Autonomous behaviour

- Scheduled autonomous cycles.
- Exploration, routine activities, goal progress, object interaction.
- Permission enforcement for every action.
- Pause, sleep, resume, and emergency stop.

### M7 — Multi-entity interaction

- Multiple independent entities.
- Scoped communication and relationships.
- Social history and privacy isolation.
- Concurrency and resource budget tests.

### M8 — Lightweight 3D

- 3D renderer over shared world/simulation state.
- Low-poly entities and habitats.
- Spatial movement, collision, animation, and quality presets.
- Renderer switching without state divergence.

### M9 — Optional local model layer

- Optional local model adapter.
- Description interpretation and optional richer conversation/reasoning.
- Model installation/import, verification, license metadata, resource limits.
- CPU/GPU benchmark and safe fallback when model unavailable.

### M10 — Packaging, quality, and release candidate

- Windows installer/portable package.
- Clean-machine install, update, uninstall, and user-data preservation tests.
- Offline and outbound-network verification.
- Security, regression, performance, backup/restore, and accessibility passes.
- Documentation, license notices, known issues, and signed checksums.
- Release candidate only after all gates pass.

Each milestone is a complete, independently testable unit. Do not skip milestones or bundle unreviewed work to claim speed.

## 14. Required automated and manual test coverage

At minimum:

- Unit tests for blueprint validation, identity, state transitions, goal selection, action schemas, policies, memory filtering, and learning bounds.
- Property/fuzz tests for creature blueprint and `.lyfpack` import validation.
- Integration tests for create/edit/save/restart/load/duplicate/export/import/delete.
- Persistence tests with interrupted writes and backup recovery.
- Physics tests for collision, boundaries, movement, tunnelling, jitter, and multiple bodies.
- Animation tests for valid state transitions, blend completion, and no permanent stuck states.
- Autonomy tests verifying actions occur without constant prompting but never bypass policy.
- Security tests for unauthorized file, shell, network, permission, cross-entity-memory, and arbitrary-code attempts.
- Offline tests with network disconnected and outbound connection monitoring.
- Performance tests on minimum and recommended reference machines.
- Windows packaging tests from a clean user profile and clean VM/device where possible.

A passing unit test suite alone does not prove the UI, physics, animation, packaging, or offline behaviour works. Keep a manual acceptance checklist and visual evidence.

## 15. Documentation required in repository

Create and maintain:

- `README.md`
- `PRODUCT_VISION.md`
- `MASTER_PRODUCT_SPEC.md`
- `SYSTEM_ARCHITECTURE.md`
- `TECH_STACK_AND_LICENSES.md`
- `DATABASE_DESIGN.md`
- `LIFEFORM_INTELLIGENCE.md`
- `CREATURE_BLUEPRINT_SCHEMA.md`
- `WORLD_SIMULATION.md`
- `PHYSICS_AND_ANIMATION.md`
- `AUTONOMY_AND_SAFETY.md`
- `LOCAL_HARDWARE_GUIDE.md`
- `OFFLINE_AND_PRIVACY.md`
- `API_AND_MODULE_CONTRACTS.md` (internal interfaces; do not introduce a network API by default)
- `TESTING_STRATEGY.md`
- `MILESTONE_ROADMAP.md`
- `AI_DEVELOPMENT_GUIDE.md`
- `DECISION_LOG.md`
- `CHANGELOG.md`
- `THIRD_PARTY_NOTICES.md`

The `AI_DEVELOPMENT_GUIDE.md` must instruct coding agents to read the specs first, implement only the authorized milestone, preserve decisions, avoid unrelated refactors, run the full relevant tests, capture UI evidence, disclose limitations, and never fabricate a passing result.

## 16. Required milestone report

Every completed milestone report must state:

1. Milestone name and scope.
2. Starting and ending commit SHAs.
3. Exact files/modules changed.
4. Features implemented versus deferred.
5. Tests executed with commands and actual pass/fail totals.
6. Windows build/export result.
7. Visual evidence and local preview instructions.
8. Physics/animation results where applicable.
9. Performance results with hardware and scene parameters.
10. Offline/network verification result.
11. Security findings and unresolved risks.
12. Known bugs and limitations.
13. Database/schema migration details, if any.
14. Repository/branch/push status.
15. Next milestone recommendation.

Do not say “complete”, “fixed”, “fully functional”, “zero errors”, or “verified” without evidence that supports the exact claim.

## 17. First execution instruction

Continue **M0.2 only**. The existing repository is `jon0471-dot/BEAN-LYF`; do not create another repository. The owner has selected Arena Agent Mode as the primary coding agent because Z.ai repeatedly crashed. Arena may work in its connected sandbox, but must not claim physical Windows hardware validation unless the test actually ran on the owner's Windows machine.

M0.2 is **IN PROGRESS — GATE NOT PASSED**. The owner has authorized a limited publication of existing M0.2 deliverables to branch `milestone/m0.2-feasibility-progress` and an unmerged pull request targeting `main`. This publication authorization supersedes the earlier “push only after milestone passes” restriction only for this in-progress M0.2 snapshot. Fetch and verify remote state first, preserve all owner work, use normal non-force push, and do not merge.

Do not start the full application shell or production creature features until M0.2 has demonstrated the engine, renderer, physics, animation, SQLite, offline, and Windows packaging choices. Recheck all reported test results and blockers. Once M0.2 passes and the owner authorizes the next milestone, proceed milestone by milestone. Never conceal a blocker, skip evidence, or claim the whole product is finished because a starter screen or prototype launches.

---

## Owner amendment — 28 November 2026 (v1.1)

This update supersedes conflicting repository-owner, authorization, and milestone-status instructions in the original directive.

### A. Confirmed project state

- Repository remote: `https://github.com/jon0471-dot/BEAN-LYF.git`
- Repository: `jon0471-dot/BEAN-LYF`
- `main` baseline reported by the owner/agent: `d121556923224924f230a6452bf51f8e2f15e867`
- Starting HEAD, current HEAD, and remote `main` were reported equal at that SHA when the M0.2 status report was prepared. Always fetch and verify again before publication.
- The repository is private. README is enabled, Godot `.gitignore` selected, and no root license selected.
- Earlier target `Ebin0471/BEAN-LYF` is superseded and must not be used.

### B. Selected coding agent

Arena Agent Mode is the primary coding agent. Z.ai is not the selected primary workflow because the owner reports repeated crashes. Use Arena's GitHub-connected workspace and provide it both current version 1.1 documents. Do not assume a hosted agent sandbox has access to the owner's physical Windows machine, GPU, integrated graphics, installed drivers, or offline network monitor.

### C. M0.2 status and reported evidence

**M0.2 status: IN PROGRESS — GATE NOT PASSED.**

The owner supplied the following progress report:

- A custom headless Linux Godot 4.7.2 build was compiled from the official source tag. It is not an official release binary.
- Official archive checksums were recorded, but official binaries could not be downloaded and locally checksum-verified.
- Separate 2D and 3D feasibility scenes and focused smoke tests were added.
- Python feasibility tests: 6/6 passed.
- Godot headless assertions: 12/12 passed.
- Godot import exited successfully but emitted 10 fontconfig errors and 2 theme warnings from the stripped custom build.
- Windows export and clean launch: not verified.
- Official binary and export templates: blocked.
- Graphical/Compatibility renderer validation and screenshots: blocked.
- Windows hardware performance: not verified.
- Offline monitoring: not verified.
- SQLite binding and license acceptance: research only; blocked.
- No commit, push, or PR had been made at report time.

These results are provisional until Arena reopens the actual report, test logs, and workspace. Do not claim a blocked test passed. Do not infer Windows success from Linux headless success.

### D. Specific GitHub publication authorization

The owner has now authorized publishing the existing M0.2 feasibility progress. This is a narrowly scoped exception to the normal rule that a milestone must pass before publication.

- Create/use branch: `milestone/m0.2-feasibility-progress`.
- Publish only relevant existing M0.2 scripts, scenes, tests, reports, and reproducibility documentation.
- Preserve all pre-existing staged, unstaged, untracked, and owner-authored work. Inspect before staging.
- Update `README.md` with an accurate M0.2 status and links to reports.
- Do not add large generated build products, caches, machine-specific paths, secrets, private models, or user data.
- Commit and push using normal non-force Git operations only.
- Open a pull request targeting `main`; clearly mark it IN PROGRESS and GATE NOT PASSED.
- Verify the pushed branch SHA and exact PR head SHA.
- Do not merge the PR, do not update `main` directly, and do not declare M0.2 complete.
- If the branch exists or remote history has changed, fetch and reconcile safely; never overwrite another contributor's work.

### E. Engineering quality and compliance

“Build everything from scratch” means BEAN LYF's own product logic, identity, Life Engine, data model, creator workflows, UI, simulation rules, and user experience must be purpose-built. It does not mean reimplementing a general-purpose game engine or ignoring third-party licensing. “No compromise” means evidence-based quality gates, not a literal guarantee of zero defects and not permission to ignore security, privacy, licenses, or applicable requirements.

Release gates require zero known P0/P1 defects, zero failing required tests, no data-loss defects in tested save/restore flows, no permission bypass, verified offline core use, and a reproducible Windows build. Report all remaining limitations honestly.

### F. Current authority boundary

Authorized now: M0.2 feasibility investigation, limited prototype tests/scenes/reports, and the specific in-progress branch/PR publication described above.

Not authorized by this amendment: merging the PR; starting production M1/full UI or later product milestones before M0.2 passes; public repository visibility; public release/deployment; paid purchases or services; adding a root open-source license; or changing the locked local-first/no-BEAN-server architecture.

