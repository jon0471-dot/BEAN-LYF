# M5.2.3 — Imagination-to-Creature Studio

**Status: in progress; not accepted.** Work is on `arena/7fd2f066-bean-lyf` at `9c7ba44881fe58d957b47e5ad59fb1c7c0aa3f10`. Official Godot 4.7.2 headless project verification and the Windows/Pester/Python workflow passed on run `46576508213`, including the M5.2.3 Studio suite, main-scene startup and injected RPC integration mode. The Studio suite's previous official run reported 45 passed / 2 failed; both failures were corrected, and the unchanged suite then passed in the successful workflow. The tests construct native mesh surfaces and exercise draft recovery, Forge compatibility, approval, identity, Life Core and habitat integration. The official headless runner has no rendered framebuffer: all six optional screenshot captures were explicitly skipped, so graphical UI inspection and visual sign-off remain outstanding. Separate full-process restart acceptance and manual graphical review are also pending. Do not treat this report as milestone acceptance, a release gate or visual sign-off.

## Scope and architecture

The Studio is registered as a new destination in the existing Godot shell, after the existing navigation entries to preserve their labels and order. It uses the canonical typed creature blueprint, the existing `CreatureReview` deterministic prompt path, the Forge 2D project schema/renderer, `CreatureMorphology`, the native Godot 3D renderer, `CreatureTypedCatalog`, and the existing repository-backed Forge, Life Core and environment stores. It is not a detached creature generator.

The free-form input is explicitly described as a deterministic local rules parser, not model inference. It preserves the source prompt/description, exposes structured appearance, anatomy, personality, habits and abilities controls, and can be used offline without downloading a model or configuring a provider. No natural-language inference provider is connected or claimed. Unsupported head/tentacle counts return actionable errors; custom attachments are validated for kind, count, anchor, finite bounded vectors, color and asymmetry. Legacy anatomy hints are absorbed into typed counters where valid; malformed or unsupported data is kept for validation rather than silently clipped.

A shared typed blueprint feeds both the existing Forge 2D component preview and the 3D procedural-morphology preview. The projection can report when an anatomy is not representable within the legacy Forge component budget; that is a visible compatibility limit, not a reason to erase the canonical typed data. The 3D projection is bounded to 72 generated parts and uses actual `MeshInstance3D` geometry. The editor includes supported anatomy controls, validated custom attachments, personality/life-design fields, animation controls, A/B preview comparison, local undo/redo, saved draft revisions and restoration.

Drafts live in a separate, capped, revisioned local draft store. The Studio creates a recovery baseline when a new draft starts. Draft changes remain separate from permanent creature records. Explicit owner approval validates the typed blueprint and morphology, then attempts to update the canonical typed archive, its Forge projection, the existing Life Core profile, and an initial or selected habitat placement while preserving an existing creature ID when refining it. Failures report the failed stage and attempt compensating writes; these are best-effort across existing file stores, **not an atomic multi-store transaction**. This boundary still needs injected failure and restart testing under Godot 4.7.2.

## Verification evidence

`app/tests/imagination_studio_checks.gd` is registered in `app/run_checks.py`. The official Godot 4.7.2 workflow run `46576508213` passed the imports/parser/regression/main-scene step and the authenticated RPC integration mode. Its successful run also passed the M5.2.3 suite. The immediately preceding official run printed 45 passed / 2 failed before fixes; the latest run reran those same checks successfully, giving **47 passed, 0 failed**. Coverage includes:

- Honest parser provenance and source-description retention; structured plan, eye layout/count, proportions, personality, food, habits and abilities.
- Bounded anatomy, unsupported-count correction, custom attachment validation, deterministic part identity, and native 3D mesh construction across body plans.
- Revisioned private draft save/recovery, stale-write rejection, historical restoration, and Studio undo/redo.
- Canonical typed blueprint synchronization with the existing Forge 2D projection, including lossless custom-attachment metadata, and native 3D geometry.
- Explicit approval, stable permanent identity, typed archive reload, Forge collection, Life Core profile, habitat placement/movement, same-identity refinement and stale-approval rejection.
- Injected approval callback failure leaves the private draft revision available.

The workflow's optional framebuffer capture emitted **0 images; 6 captures were skipped** because the official headless runner exposes no rendered framebuffer. This is an explicit limitation, not visual evidence. No static mockup is presented as an engine screenshot.

Final local regressions on commit `9c7ba44881fe58d957b47e5ad59fb1c7c0aa3f10`: `python -m unittest discover -s tests -q` passed **117, failed 0, skipped 4**; `python -m unittest discover -s app/tests -q` passed **12, failed 0, skipped 0**; `git diff --check` passed. The official Windows workflow also passed PowerShell parsing and Pester (**10 passed, 0 failed, 0 skipped**). Its GPU-dependent model/hardware preflight was explicitly **unavailable / not run** because the hosted Windows runner had no queryable NVIDIA GPU; no model download or llama.cpp build was attempted. The workflow reported missing unittest-count lines in its logs, so the Python counts above are from the final local rerun.

The checkout has no local Godot executable; engine results are from the official Godot 4.7.2 workflow, not local Godot. Historical M5.2.2 evidence remains headless CI run `46565790375` for `789aab2b56cbbd4bbed78312187548fdd47fb2d4`; it proves engine tests, not graphical visual sign-off. See [M5.2.2 living-creature report](M5_2_2_LIVING_CREATURES.md).

## Outstanding acceptance / limits

- Launch the graphical main scene and inspect navigation, layout, editing, actual composition, synchronized Forge representation and approval flow; capture and review real engine screenshots. Headless success does not establish visual quality.
- Run a separate full-process restart acceptance for draft and permanent creature recovery, stable identity and habitat continuity. Current CI tests exercise store reloads and archive reloads but are not an interactive app restart test.
- Add/execute failure injection at the cross-store approval stages and verify compensation. Existing coverage checks a rejected approval callback and stale revision behavior; it does not establish distributed atomicity or all rollback cases.
- Parsing intentionally recognizes only a bounded subset of natural-language phrases. Unmapped intent remains in the full original text for owner review; no semantic inference is claimed. The 2D Forge compatibility view is not a replacement for full custom 3D anatomy.
- The cross-store approval sequence cannot promise distributed atomicity. Partial-save rollback remains best-effort and must be described honestly.
- Parsing intentionally recognizes only a bounded subset of natural-language phrases. Unmapped intent remains in the full original text for the owner to review; no semantic inference is claimed. The 2D Forge compatibility view is not a replacement for full custom 3D anatomy.
- The cross-store approval sequence cannot promise distributed atomicity. Partial-save rollback remains best-effort and must be described honestly.

## Main paths

- Studio and revisioned drafts: `app/scripts/creature/imagination_studio.gd`, `app/scripts/creature/imagination_draft_store.gd`.
- Canonical schema, morphology, parser and Forge projection: `app/scripts/creature/creature_blueprint.gd`, `app/scripts/creature/creature_morphology.gd`, `app/scripts/creature/creature_review.gd`, `app/scripts/forge/creature_spec.gd`, `app/scripts/render/creature_3d_renderer.gd`.
- Application navigation/approval bridge: `app/scripts/main.gd`.
- Regression entry point and engine suite: `app/run_checks.py`, `app/tests/imagination_studio_checks.gd`.
