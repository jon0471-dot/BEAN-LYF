# BEAN LYF Companion Studio

## Workspace

The installed desktop app uses a five-destination workspace: Home, Create a Companion, My Companions, Pet Manager and Settings. The creation workspace is conversation-first and keeps the project rail, RIISHE conversation, live preview and review/publish controls together.

## Creation lifecycle

1. Start a new creation and describe the companion to RIISHE.
2. Review the task log and each resulting project revision. The workflow supports retrying an interrupted/failed task from its recorded input.
3. Refine the validated draft with another instruction, inspect previous revisions, and review the live companion preview.
4. Inspect the constrained behaviour configuration before staging changes. The controller accepts validated fields rather than executing arbitrary user code.
5. Select Save companion and explicitly approve the proposed changes. Publishing links the session to a saved companion; the native transaction checks the expected session and pet revisions.
6. Return through My Companions to continue an existing saved pet project. Pet Manager remains the place for detailed pet management.

Session records, revision history and publish operations use the local SQLite database. Session updates use revision checks to reject stale writes; publishing and companion updates are committed atomically.

## Creative engine boundaries

The workspace uses the configured local routing and validated adapters:

- RIISHE plans the request and coordinates the workflow. The local conversation model is used when configured; deterministic rules cover supported requests when the model is unavailable or its output cannot be validated.
- LAXII can generate a local visual concept when a compatible image model is configured. An imported reference image remains distinct from generated artwork.
- JAZMII provides the implemented procedural motion/effect path; it is not general neural video generation.
- NIIKI exports a procedural, unrigged OBJ mesh; this is not general-purpose 3D reconstruction or character rigging.
- GANGZII provides the implemented bounded reaction-sound synthesis/export path; it is not music composition or audio understanding.
- GIFTZ edits the supported constrained behaviour configuration; it does not execute arbitrary generated scripts.

The preview and export controls expose only outputs that the configured local adapters actually produce.

## Original companion roster

The local free-creature preset catalogue contains fourteen original characters:

| Character | Concept |
|---|---|
| Beryl | Lavender floating spirit |
| Kumo | Drifting cloud |
| Pip | Ember dragon |
| Lumi | Moon moth |
| Moss | Forest turtle |
| Nova | Star creature |
| Nori | Dusk fox |
| Taffy | Mushroom sprite |
| Cinder | Young phoenix |
| Puddle | Aqua axolotl |
| Pebble | Friendly stone golem |
| Orbit | Midnight jelly |
| Fable | Little owl |
| Coral | Baby sea dragon |

The eight new presets have individual, locally bundled SVG illustrations. The native catalogue and Pet Manager asset allowlist recognise all fourteen IDs. The compatibility collection view retains explicit preview, adoption, favourite and restore operations; the new workspace's My Companions view lists saved pets and recent creation sessions.

## Data safety

- A draft is not published merely because a model produced a result.
- Publishing checks revisions and requires an explicit Save companion action.
- Imported reference art, generated concepts and approved pet artwork remain separate project states.
- Deleting a creation session does not delete its already-saved pet; permanent pet deletion follows the native pet-management cleanup rules.
- Local model files are not downloaded automatically.

## Validation

Regression coverage checks the fourteen unique preset IDs, distinct artwork, preview-before-adoption behaviour, explicit adoption/favourite/restore, workspace navigation, session revision handling and the creative adapters. Windows desktop and Android acceptance workflows must pass on the final merge candidate before release.
