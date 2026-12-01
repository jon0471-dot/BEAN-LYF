# M5.2.3 — Imagination-to-Creature Studio

**Status (2026-11-29): in progress; not accepted.** Work is on `arena/7fd2f066-bean-lyf`. Source changes have received a local GDScript grammar parse and the Python repository/application regression suites passed. Official Godot 4.7.2 run `46569162025` was attempted, but failed during main-script parse checks (unresolved catalog symbol and inferred save-return types); the new runtime suite was not reached. Those reported source issues have been corrected locally and require a fresh official run. Rendering, restart acceptance, screenshots and manual visual inspection remain unverified. Do not treat this report as a release gate or visual sign-off.

## Scope and architecture

The Studio is registered as a new destination in the existing Godot shell, after the existing navigation entries to preserve their labels and order. It uses the canonical typed creature blueprint, the existing `CreatureReview` deterministic prompt path, the Forge 2D project schema/renderer, `CreatureMorphology`, the native Godot 3D renderer, `CreatureTypedCatalog`, and the existing repository-backed Forge, Life Core and environment stores. It is not a detached creature generator.

The free-form input is explicitly described as a deterministic local rules parser, not model inference. It preserves the source prompt/description, exposes structured appearance, anatomy, personality, habits and abilities controls, and can be used offline without downloading a model or configuring a provider. No natural-language inference provider is connected or claimed. Unsupported head/tentacle counts return actionable errors; custom attachments are validated for kind, count, anchor, finite bounded vectors, color and asymmetry. Legacy anatomy hints are absorbed into typed counters where valid; malformed or unsupported data is kept for validation rather than silently clipped.

A shared typed blueprint feeds both the existing Forge 2D component preview and the 3D procedural-morphology preview. The projection can report when an anatomy is not representable within the legacy Forge component budget; that is a visible compatibility limit, not a reason to erase the canonical typed data. The 3D projection is bounded to 72 generated parts and uses actual `MeshInstance3D` geometry. The editor includes supported anatomy controls, validated custom attachments, personality/life-design fields, animation controls, A/B preview comparison, local undo/redo, saved draft revisions and restoration.

Drafts live in a separate, capped, revisioned local draft store. The Studio creates a recovery baseline when a new draft starts. Draft changes remain separate from permanent creature records. Explicit owner approval validates the typed blueprint and morphology, then attempts to update the canonical typed archive, its Forge projection, the existing Life Core profile, and an initial or selected habitat placement while preserving an existing creature ID when refining it. Failures report the failed stage and attempt compensating writes; these are best-effort across existing file stores, **not an atomic multi-store transaction**. This boundary still needs injected failure and restart testing under Godot 4.7.2.

## Verification added (not yet engine-executed)

`app/tests/imagination_studio_checks.gd` is registered in `app/run_checks.py`. It is intended to exercise:

- Honest parser provenance and full source-description retention; structured plan, eye layout/count, proportions, personality, food, habits and abilities.
- Bounded anatomy, unsupported-count correction, custom attachment validation, deterministic part identity, and actual 3D mesh construction across varied body plans.
- Revisioned private draft save/load, stale-write rejection, history restoration, and studio undo/redo.
- Synchronization between the canonical typed blueprint, live 3D meshes, and the existing 2D Forge projection.
- Approval into stable creature identity, typed archive, Forge collection, Life Core profile and initial habitat placement, plus same-identity refinement.
- Optional Godot-generated image capture to the official workflow artifact directory for wireframe, several body plans, animation and the full Studio preview. Artifacts have not yet been produced or inspected.

Local checks run in this continuation: `gdparse` accepted the edited/new GDScript files; `git diff --check` passed; `python -m unittest discover -s tests -q` passed 117 tests (4 skipped); and `python -m unittest discover -s app/tests -q` passed 12 tests. The first Python run caught an existing navigation-contract expectation after an initial insertion shifted RIISHE's position; navigation order was corrected and the full suite then passed. These checks do **not** compile GDScript in Godot or execute the new Godot test.

The workflow asks the official Godot 4.7.2 job to run the new suite and capture images as evidence. Its latest run (`46569162025`) failed before executing the new suite; a corrected commit and rerun are required. The checkout has no local Godot executable. Historical M5.2.2 evidence remains headless CI run `46565790375` for `789aab2b56cbbd4bbed78312187548fdd47fb2d4`; it proved that the earlier engine tests passed, not visual sign-off. See [M5.2.2 living-creature report](M5_2_2_LIVING_CREATURES.md).

## Outstanding acceptance / limits

- Run the official Godot 4.7.2 import, every existing regression, and the new Studio test; fix all engine/API/type/runtime errors.
- Inspect the actual Godot-generated image artifacts and, where possible, launch the graphical main scene to verify navigation, scale/layout, editing, real geometry, synchronized Forge representation and approval flow. Do not infer visual quality from source or headless pass status.
- Test approval/restart persistence for new and existing creatures, stable identity, Life Core continuity and habitat placement, including stale revisions and injected failures/compensation. Confirm draft failures cannot mutate permanent creature data.
- Exercise Python and RPC regression suites on the final branch state, `git diff --check`, and remote workflow results. Explicitly inspect any rendered screenshots rather than merely checking that files exist.
- Parsing intentionally recognizes only a bounded subset of natural-language phrases. Unmapped intent remains in the full original text for the owner to review; no semantic inference is claimed. The 2D Forge compatibility view is not a replacement for full custom 3D anatomy.
- The cross-store approval sequence cannot promise distributed atomicity. Partial-save rollback remains best-effort and must be described honestly.

## Main paths

- Studio and revisioned drafts: `app/scripts/creature/imagination_studio.gd`, `app/scripts/creature/imagination_draft_store.gd`.
- Canonical schema, morphology, parser and Forge projection: `app/scripts/creature/creature_blueprint.gd`, `app/scripts/creature/creature_morphology.gd`, `app/scripts/creature/creature_review.gd`, `app/scripts/forge/creature_spec.gd`, `app/scripts/render/creature_3d_renderer.gd`.
- Application navigation/approval bridge: `app/scripts/main.gd`.
- Regression entry point and engine suite: `app/run_checks.py`, `app/tests/imagination_studio_checks.gd`.
