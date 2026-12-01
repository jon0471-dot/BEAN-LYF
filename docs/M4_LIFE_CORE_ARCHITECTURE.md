# M4 — Life Core Simulation Foundation

**Baseline:** PR #9 (M3) merged; baseline commit `979011e1f640374733fb36a7aeefcda98c242d55`.
**Implementation branch:** `arena/7fd2f066-bean-lyf` (same Arena-assigned branch; fast-forwarded from the merged M3 tip).
**Runtime target:** Godot 4.7.2 Stable.
**Status:** implementation in progress; do not treat static review as Godot runtime acceptance.

## Architecture

- `scripts/life/life_core.gd` contains serializable contracts, deterministic seed derivation, need scoring, goal parsing/validation, and bounded memory append/retrieval. It depends on the existing blueprint identity validator and has no scene-tree or renderer dependency.
- `scripts/life/simulation_engine.gd` is a `RefCounted` fixed-step engine. It consumes a creature life profile and a validated existing environment snapshot. The Godot application shell calls `advance(frame_delta)`; the engine converts elapsed real time into integer microsecond simulation ticks. Rendering frequency does not change the number or order of simulation updates. Catch-up is bounded per call without dropping accumulated time.
- Need-based and user goal-based decisions have deterministic scores and stable lexical tie-breaks. Per-need minimum/maximum, per-tick drift, and per-action deltas are versioned in the simulation state and can be changed through `configure_need_rule`; all values are validated and clamped to their configured ranges. Only seeded exploration consumes the engine RNG; its state, seed, tick, speed, accumulator, active goal, behaviour, position, cooldowns, rules and needs serialize in the profile.
- Action metadata/dispatch is owned by the simulation module, not the renderer. Actions include idle, explore, rest, seek resources, interact with another placed creature and respond to environment conditions/shelter.
- Meaningful transitions, goal changes/completions, resource use, interaction, shelter and sampled exploration are appended to the existing bounded per-creature memory. Relevant prior resource memories are retrieved and can guide target choice.
- `scripts/data/life_store.gd` keeps the repository's existing revisioned, lock-protected JSON snapshot format. Profile schema v1 remains readable; load migrates in memory to v2. The next save writes a new v2 snapshot and does not overwrite older snapshots. Simulation state and identity share the life profile associated with the existing blueprint UUID.
- `scripts/data/repository.gd` loads the current blueprint to reconcile the displayed identity name/description. Existing Creature Forge remains the name/description editing surface; optional bounded key/value identity attributes can be staged in Life Core. All are stored against the same stable creature UUID; no second creature repository is introduced.
- `scripts/main.gd` integrates the fixed-step engine into the existing Life Core area with start/pause/resume, one-step, speed and existing habitat selection, current needs/goal/behaviour, goal cancellation and recent memory inspection. Periodic checkpoints and normal application exit save through the existing repository. A saved `running` flag resumes on profile open; elapsed time while the application was closed is not simulated.

## Data semantics

- Needs are bounded normalized computational meters. Energy/rest/social/comfort saturation and hunger/curiosity have explicit update rules; social is marked not applicable when the habitat has no other placed creature.
- Default seed is stable FNV-1a over the creature UUID; tests may inject a positive seed for controlled replay. No model, remote service, network access, marketplace, multiplayer, or other repository is used.
- Version 1 life profiles migrate to version 2. Blueprint v1/v2 migration code is unchanged; the simulation is attached to blueprint identity and does not widen or rewrite blueprint schema.
- Memory is capped at the existing 512-entry profile limit; oldest entries roll off only at the documented bound. The snapshot store does not delete prior snapshots.

## Verification plan

`tests/life_core_checks.gd` is added to `app/run_checks.py`. When run with Godot, it covers state/need changes, priority, behaviour selection, goal progress/completion/cancellation, memory retrieval, persistence and migration, deterministic replay, pause/resume/speed, invalid state rejection, and shared blueprint identity. Existing Forge, Creature Studio, renderer, settings, and snapshot tests remain in the runner.

Godot executable availability and execution results are recorded in the completion report. The Python runner tests or a text/static parser are not equivalent to importing/running the GDScript in Godot 4.7.2.

## M5.2 extension note (2026-12-01)

The historical M4 schema-2 description above records the original milestone. Current LifeStore schema is 3: it migrates v1/v2 in memory and persists development/care state, owner-consented private knowledge, owner-taught skill examples/feedback, and bounded audited task proposals in the same per-creature snapshot. `creature_life_systems.gd` owns those transitions; `creature_brain.gd` performs a deterministic in-app care cycle, not language generation. `main.gd` reviews local typed creature drafts and places accepted creatures into versioned EnvironmentStore habitats using a stable Forge-compatible projection. M5.2.2 adds a versioned canonical appearance extension and a rendered 3D projection inside the same Living Creature page; it does not replace the Forge or change Life Core authority. See [M5.2 report](M5_2_CREATURE_CENTRIC_PLATFORM.md) and [M5.2.2 living creatures](M5_2_2_LIVING_CREATURES.md) for schema, care/appearance boundaries and verification status.
