# M2 Creature Forge — hierarchical editor, animations, foundations

Owner authorized M2 on 28 November 2026. This is an expanded vertical slice,
**not** a complete Creature Forge or AI lifeform. M0.2 and M1 remain in
progress and unpassed. Godot 4.7.2 and SQLite binding remain provisional.
No M3 Life Engine simulation, memory, autonomy or permissions are
implemented; only renderer-independent data contracts exist for them.

## Using the current slice

Open the existing Godot project and navigate to **Creature Forge**. Begin
with a blank draft or enter a description and explicitly confirm
replacement. The deterministic keyword interpreter recognizes a limited
vocabulary of body, eye, wing, leg and tail; counts one to six; listed
colors; ellipse/rectangle/triangle and solid/striped/dotted patterns. Word
order matters: modifiers precede the component; colors persist to following
components. The UI lists interpretations and unrecognized words. This is
not AI or unrestricted language understanding. Review results before
saving; a new interpretation replaces the current draft only after
confirmation.

Select a component from the list **or by clicking it on the canvas**, then
edit its position/dimensions, rotation, parent, color (`#RRGGBB`), shape
and pattern, reorder layers or remove it. On the canvas: drag a component
to move it, drag the cyan handle (bottom-right) to resize, drag the violet
handle (top) to rotate. Removing a parent reparents its children to the
removed component's parent so the hierarchy stays valid. To create a
custom polygon, enter 3–32 normalized points as `-1,-1; 1,-1; 0,1` and
select **Apply custom polygon**. Polygons must be finite, non-degenerate
and non-self-intersecting. Set or remove named text properties;
undo/redo retains at most 100 draft changes and covers canvas drags,
hierarchy edits and animation creation. Apply a name with the button
before saving. The **Collection** page lists saved creatures and opens
them in the Forge.

**Animation:** choose Idle, Blink, Bob, Turn, Move or Interact to create
that preset for the current draft (Blink needs an eye; the others need a
body), then Play/Pause and scrub the timeline slider. Playback is a
deterministic function of time; looping presets wrap, Interact clamps.
**Reduced motion** disables idle and animation playback. Animation edits
are part of the blueprint and participate in undo/redo and saving.

**Save draft** writes a numbered snapshot in
`user://creature_drafts/<entity-uuid>/`. Refresh saved drafts and open
one to edit it. The UUID is retained across revisions. Save detects a
stale revision for cooperating instances; it does not overwrite prior
snapshots. The latest damaged or unsupported snapshot blocks saving rather
than silently replacing it. On a save-lock warning, close every instance,
back up the entire creature-drafts directory, and only after confirming
all instances have exited inspect the empty `.save-lock` directory. Remove
that empty lock only when its origin is understood; retain every snapshot
and pending file. This manual procedure is not verified on Windows.
Simultaneous mixed-version writers and power-loss durability remain
unverified. Copy fidelity of a full user-data backup can be checked with
`tools/verify_backup.py` (see `SQLITE_EVALUATION.md`).

**Export blueprint JSON** asks for a parent directory, creates a new
uniquely named folder there, and writes `blueprint.json` without replacing
an existing export folder. This file can serve as a portable backup of the
blueprint only; it contains no external assets or private memories.
**Import blueprint JSON** validates the file (256 KiB maximum) before
loading into an unsaved draft. When the ID already exists and its latest
snapshot is readable, save creates another revision rather than
overwriting files; stale changes are rejected. Preserve backups before
restoration, and test on disposable data. Full backup/restore of all user
data and `.lyfpack` manifests/assets/checksums are not implemented. No
JSON data is executed as code.

## Blueprint v2 and boundaries

The provisional data contract is in `app/scripts/forge/blueprint.gd`:
schema number (current 2, legacy 1 readable), stable UUID, name, original
description, up to 64 ordered components, up to 64 custom string
properties, and up to 32 animations. Each component has a UUID, kind,
shape, bounded position and dimensions, `#RRGGBB` color, pattern, optional
normalized polygon points, a `parent_id` (empty = root) and `rotation`
(-180..180). Parents must exist, no self-parent, no cycles. Each animation
has a UUID, name, duration (0.1–30 s), loop flag and up to 64 tracks;
each track targets one component property (`x`, `y`, `width`, `height`,
`rotation`) with 1–32 time-ordered keyframes. Unknown fields, invalid
data and unsupported schema versions are rejected rather than silently
discarded. An empty component list is valid for an abstract entity.
Component kinds are labels and do not prescribe a species or body
topology. Material parameters, asset composition and full Life Engine
fields are not implemented yet.

Schema v1 files are migrated in memory on load (`Blueprint.migrate`):
missing `animations`, `parent_id` and `rotation` default to `[]`, `""`
and `0.0`, and the schema bumps to 2. Entity and component UUIDs, order
and all existing fields are preserved; files on disk are never rewritten
by loading. The next save writes schema 2.

The model and renderer are independent: the preview consumes validated
blueprint data and does not own identity or simulation state. A later
local model adapter should return a candidate blueprint, explicit
understood/unsupported items and provenance; validate all output through
the same contract and require explicit user acceptance before replacing a
draft. No model runtime, adapter implementation, cloud call, listener,
inference or M3 behavior is included.

The snapshot implementation is **provisional draft storage**, not a
substitute for the required authoritative SQLite entity database. See
`SQLITE_EVALUATION.md` for why SQLite is not integrated yet. Any future
migration must preserve existing IDs and snapshots, validate every
record, and be preceded by verified backups.

**Environment and Life Core foundations** (`app/scripts/world/environment.gd`,
`app/scripts/life/life_core.gd`) are renderer-independent data contracts
with validation only: environment dimensions, surfaces, obstacles,
objects, conditions and placements; life identity, memory, instincts,
goals and autonomy levels. Simulation entry points return explicit
"not implemented" errors. They are not a simulator and claim no learning,
consciousness or real emotions.

## Engineering skills used

The gamedev-skills router (`references/awesome-gamedev-agent-skills`,
pinned `c6ca6c4`, local clone only, not vendored) was read manually.
Applied: `godot-gdscript` (typed code, Godot 4.7 APIs), `godot-resources`
(plain-data contracts, duplicate-before-mutate), `godot-animation`
(deterministic sampling instead of AnimationPlayer for data-driven
playback), `godot-ui-control` (containers, signals, focus), `godot-signals-groups`
(canvas drag signals), `godot-gdscript-headless-testing` (SceneTree test
runners), plus `procedural-gen`, `save-systems`, `game-ai` (contracts
only), `game-ui-ux` and `performance-optimization` (budgets, measured
not estimated). No skill material was copied into the product.

## Verification and limitations

Previous verification (28 November 2026, custom graphics-disabled Godot
`4.7.2.stable.custom_build.ed1daf0bf`): `python3 app/run_checks.py`
exit **0**, 58/58 M1 foundation assertions and 52/52 Forge assertions;
see [transcript](reports/M2-headless-2026-11-28.txt). Python suites
passed 11/11 and 6/6 at that time.

This session (29 November 2026): the official Godot binary could not be
downloaded (release-asset host unreachable from this sandbox) and no
Godot binary is installed, so **Godot headless tests were not run**.
Python suites pass: 10/10 (`tests/`, including new backup-verification
tests) and 11/11 (`app/tests/` simulated runner/export checks). Static
checks pass: all `preload` paths resolve, indentation and delimiters are
consistent, and Forge/Preview/Animation cross-references match. The new
GDScript suites (`forge_checks.gd` hierarchy/animation/migration
assertions, `m2_checks.gd`) are registered in `run_checks.py` and must be
run with the official Godot 4.7.2 binary before any gate claim.

No real graphical rendering, screenshots, manual mouse/keyboard pass,
Windows executable/export or launch, offline-disconnected network trace,
SQLite integration, power-interruption tests, full backup/restore,
performance measurements or target hardware verification were possible.
M2 and the product remain **in progress**; nothing here proves the
interface renders correctly or that the full M2 acceptance gate is met.
