# M5.2.2 — persistent living creatures in Godot

**Target:** Godot 4.7.2 Stable.
**Branch:** `arena/7fd2f066-bean-lyf`.
**Status:** implementation and automated runtime acceptance passed with official Godot 4.7.2 in CI run `46565790375` (`789aab2`). The engine-backed regressions exercise actual mesh construction and MainApp save/reload/lifecycle paths. No interactive display session or screenshot was available, so manual visual inspection remains unverified; do not represent headless tests as screenshot evidence.

## Canonical identity and appearance schema

`app/scripts/creature/creature_blueprint.gd` advances the typed blueprint envelope from schema 1 to schema 2 and introduces `appearance_schema: 1` plus monotonic `appearance_version`. The existing lowercase UUID remains the identity shared with Forge, Life Core and the Python cognitive mirror. Schema-1 records are migrated in memory with bounded visual defaults; identity is unchanged. Unsafe or unknown versions still fail validation. `CreatureTypedCatalog` persists the canonical appearance and the matching Life Core profile in its existing per-creature archive.

The canonical appearance extends the existing body record with a body plan (`bipedal`, `quadrupedal`, `serpentine`, `avian`, `aquatic`, `floating`, `abstract`), proportions, surface material/color/pattern, markings/accessories, eye style/color/count, mouth and bounded anatomy counts. Existing prompt-parser dimension aliases are translated into the typed `width`/`height`/`depth` fields. Local parsing remains explicitly a rule-based draft; owner corrections are validated before save.

`CreatureMorphology.build()` deterministically derives a bounded (72-part maximum) native mesh-part projection from the same blueprint UUID and reviewed fields. Part IDs derive from UUID plus stable semantic part labels; deterministic marking placement derives from the Life Core stable seed. The projection is transient and is never persisted as a second identity or authoritative appearance store. The renderer builds standard Godot `MeshInstance3D` surfaces, caches common primitive meshes/materials with bounded material-cache turnover, and keeps typed parts in creature-root coordinates so body scaling cannot collapse the face or limbs. The prior M3 project renderer retains its hierarchical coordinate path.

## Living view, actions, and persistence

The existing Life Core page owns a reusable SubViewport habitat and opens the selected saved creature. It reconstructs the typed appearance first and falls back to a validated conversion of the existing 2D Forge blueprint for legacy creatures. Saved environment surfaces, obstacles, objects and Life Core placement are projected into bounded 3D habitat props. The owner can drag to orbit and scroll to zoom; the camera follows the stored placement while preserving its distance. Switching frees generated geometry and animation targets; closing the app disposes the viewport. The 2D Forge remains in place.

The appearance panel stages body plan, color, material, pattern, eye count/style, limb count and a supported accessory. Save validates the typed candidate, saves its 2D Forge projection, then archives the canonical typed appearance/profile; on typed-save failure it attempts a Forge rollback and reports a failed rollback rather than hiding it. This is **not a cross-store transaction**: rollback failure requires owner repair/retry. The Life Core snapshot remains authoritative for care and simulation; the typed archive is an identity/appearance archive and sync copy.

Idle breathing/blinking, locomotion, feed/drink, interaction, happy/curious/discomfort, and sleep/wake animations are visual projections. Renderer actions do not mutate needs, trust, health, energy, memory or task state. Owner care/actions execute only through existing validated Life Core APIs. The owner sleep presentation request is stored as a bounded boolean identity attribute so an explicitly requested rest presentation can be reconstructed after reopen; it is not a Life Core need. Care-state animation is derived from the loaded Life Core profile, with illness/thirst/hunger/rest precedence.

## Verification added and evidence status

`app/tests/living_creature_checks.gd` is added to `app/run_checks.py`. When run by Godot it covers schema-1 migration and identity preservation, parser-to-typed appearance mapping/proportions, deterministic morphology and multiple body plans, actual generated mesh surfaces/root-space placement, state/action projections without visual need mutation, safe Life Core feeding, sleep/wake persistence, habitat props/placement, local typed-archive reload, and canonical-to-Forge appearance/anatomy synchronization. Existing M3 renderer and Life Core suites remain in the same runner. The official Linux workflow downloads and verifies the pinned Godot 4.7.2 standard executable and runs the full project test runner.

**Executed evidence:** Official workflow run `46565790375` for commit `789aab2b56cbbd4bbed78312187548fdd47fb2d4` succeeded in both jobs. Godot 4.7.2 official binary verification, project import/parser, all registered engine regression suites, RIISHE page callbacks, main-scene load, and the Godot↔Python RPC fake-integration mode passed. The living-creature suite exercises deterministic builds across seven body plans, native mesh surfaces in a real SubViewport, visual state/action boundaries, archive reload and stable identity, canonical/Forge projection, MainApp appearance save and care controls, lifecycle reload, switching, and cleanup. Windows PowerShell parsing, Pester, and Python regressions also passed. Independently, local `python -m unittest discover -s tests -p 'test_*.py' -q` passed 117 tests (4 skipped) and `python -m unittest discover -s app/tests -q` passed 12; `py_compile` and `git diff --check` passed. The `gdparse` executable was unavailable locally during this continuation; the engine results above are from the actual pinned Godot 4.7.2 workflow, not a text parser.

Earlier failing Godot runs revealed and drove targeted fixes: static typing errors (`ef818f0`, `b1f36c0`), Forge's string-only custom property contract (`4d365e3`), JSON float normalization of anatomy counts (`43f506e`), malformed test indentation (`5d60474`), and appearance color formatting, an ineffective over-budget test fixture, animation cleanup order, and freed-app test access (`789aab2`). Run `46565790375` is the first passing official Godot engine/runtime regression run for this implementation. CI log/artifact download links were not readable from this environment, so the retained evidence is the run/job result and annotations. Earlier runs showed non-fatal `_apply_wireframe` remapping warnings; wireframe rendering was not separately visually validated. No interactive display session or screenshot is available, so manual visual inspection remains outstanding.

## Known limits / acceptance still required

- Confirm official 4.7.2 project import/parser and all existing regressions, including the new living-creature suite; fix any engine-specific typed GDScript/API failures.
- Capture and inspect an actual running Godot screenshot if a usable engine/display runner is available. Generated art is not runtime evidence.
- Exercise real app navigation and care/customization, typed/Forge revision behavior, restart reconstruction, owner wake/sleep preference, switching cleanup, stale revision/rollback failures, and low-spec frame/resource behavior.
- Current body plans share compact primitive meshes rather than a skeletal rig, modelled UV texture pipeline, or physics-backed locomotion. Behavior clips are bounded procedural transforms, not a claim of full character rigging or simulated action animation.
- Habitat projection is deliberately lightweight and bounded; it visualizes existing environment data but does not add collision/physics or change Life Core navigation authority.
- Cross-store typed archive and 2D Forge saves cannot be atomically committed together. The explicit rollback/error path is retained and must not be represented as distributed atomicity.

M5.2.2 must remain **in progress** until the engine and actual UI/persistence acceptance above is evidenced.

## Status update — 2026-11-29

The prior official headless Godot run above remains the M5.2.2 engine evidence; it did not provide interactive visual sign-off. M5.2.3 adds a new Godot-rendered 3D/Forge preview test and optional CI image capture, but that change has not yet run in Godot and has produced no inspected visual artifact. M5.2.2 visual acceptance therefore remains outstanding. See [M5.2.3 Imagination Studio](M5_2_3_IMAGINATION_STUDIO.md) for current status and limitations.
