# M5.2 — Creature-centric platform vertical slice

## Scope and honest boundaries

This increment adds creature-scoped care state, owner-led behavioral records, private knowledge, safe bounded actions, typed review data, and a deterministic cognitive cycle to the existing Godot Life Core. It extends LifeStore from schema 2 to schema 3 and migrates older profiles in memory before a normal revisioned save. It also adds an independent SQLite-backed Python `CreaturePlatform` for model-independent use and regression tests.

The integrated prompt path deliberately reuses Creature Studio's existing deterministic local parser. Its label says **local editable draft, not model generation**. The UI allows manual edits before instantiation. `CreatureReview` projects the reviewed typed definition into the existing Forge blueprint format; collection, Life Core and environment stores remain the compatibility path. A complete typed snapshot is retained in a revisioned creature record. The creature is added to the selected environment (or a newly created habitat) at its center and its Life Core simulation records the same environment and position. The existing 2D collection/Forge renderer is used; this does not add a 3D rig.

The embedded cycle uses deterministic Life Core policy and a small, explicit in-app action catalog. It is **not natural-language generation**, does not call an inference backend, and does not claim to change model weights. The Python cycle reports that language generation is not used by that cycle. Existing RIISHE/llama.cpp/OVHcloud availability does not gate these paths and is not inferred from configuration alone.

## Delivered behavior

- Typed blueprint validation covers stable identity, bounded appearance/proportions, color, anatomy, personality, safe capabilities, growth, renderer components and provenance. Manual field corrections are revalidated. The existing Forge schema receives a compatibility projection only after review.
- Life schema 3 stores bounded health, thirst, mood, trust, bonding, experience, growth and timestamps alongside per-creature knowledge, skills and audited agent tasks. Existing fixed-step simulation advances thirst and need-based wellbeing; care operations update needs and append experience memory.
- Feeding uses a finite safe-food catalog. Owner-approved knowledge ingestion requires an explicit checkbox/API consent, source provenance and an owner-private scope; retrieval is limited to the selected creature; explicit deletion removes its linked memory.
- Owner examples, practice success/error and feedback persist per creature as behavioral memory/mastery/confidence. They are records and bounded state updates, not neural training.
- Task proposals are audited. Non-catalog actions require approval and still fail closed; approval cannot enable shell, arbitrary code, filesystem changes or external requests. The cognitive cycle carries out one safe in-app action and exposes its stages and reasoning mode.
- Python SQLite records are keyed by `(owner_id, creature_id)`; knowledge consent, feedback, persistence, audit and safe action rules are tested independently of Godot.

## Important limitations

- The new standalone Python service is not wired to the Godot desktop process; the current UI and LifeStore use local GDScript services. No automatic context sharing with RIISHE or other external service occurs.
- Creature prompt interpretation remains keyword/rule-based. No configured model was invoked during this implementation; genuine inference is neither fabricated nor required for care, persistence or simulation.
- The desktop UI surfaces manual review for name, species, description, temperament, traits, primary color and eye count. More advanced schema fields remain editable through the typed API, not a general-purpose JSON editor.
- Habitats are existing renderer-independent EnvironmentStore data; placement is persistent at the habitat center. The current renderer does not yet display a live composite environment scene or 3D procedural character.
- Existing Life Core autonomous simulation and M5.2 care cycle are deterministic, bounded behaviors—not consciousness or human emotions. Python deterministic cycle is not a language model.
- Cross-store creature/blueprint/life/habitat writes are not a single multi-file transaction. UI reports partial failure rather than claiming instantiation succeeded if any stage fails. The typed archive is a review-time snapshot; later legacy Forge edits/renames do not currently rewrite that typed archive automatically.

## M5.2.3 continuation status (2026-11-29)

The current branch contains an in-progress Imagination-to-Creature Studio integration; the original M5.2 limitations above describe the state of that earlier vertical slice and do not imply M5.2.3 acceptance. The Studio adds local revisioned drafts, typed appearance/anatomy/personality editing, synchronized Forge and procedural 3D previews, and explicit owner approval through existing stores. No configured inference provider is present or claimed. Official Godot 4.7.2 headless and Windows/Pester/Python verification passed on run `46576508213`, including the Studio workflow tests. Six screenshot captures were skipped because the headless runner has no rendered framebuffer; graphical inspection, visual sign-off and separate full-process restart acceptance remain outstanding. See [M5.2.3 report](M5_2_3_IMAGINATION_STUDIO.md).

## Verification

- `python -m unittest tests.test_ai_platform -v`: 39 passed.
- `python -m unittest discover -s tests -v`: 114 passed, 3 skipped (optional Godot/real-inference dependencies not configured).
- `gdtoolkit` lint/parser scan was run. It reported the repository's configured 100-character style limit across pre-existing and new long lines; no parser/syntax diagnostics appeared in the linter output. A Godot binary was not available. An attempt to fetch Godot 4.7.2 from the GitHub release asset failed because the sandbox could not establish TLS to its redirected release-assets host. Therefore GDScript engine parsing/runtime tests remain unverified here.
- No local Qwen/llama.cpp inference, hosted OVHcloud request, credentials, or external agent task were used.

## Main implementation paths

- Godot: `app/scripts/creature/creature_blueprint.gd`, `creature_review.gd`, `creature_catalog.gd`; `app/scripts/life/creature_life_systems.gd`, `creature_brain.gd`; schema migration/validation in `life_core.gd` and `data/life_store.gd`; UI and habitat instantiation in `main.gd`.
- Python: `bean_ai/creature_platform.py`; behavior tests in `tests/test_ai_platform.py` and `app/tests/life_core_checks.gd`.
- Existing RIISHE remains a separate explicitly consented chat surface; this milestone adds no RIISHE-to-creature bridge.
