# BEAN LYF foundation architecture

Complete foundation milestone (F0–F5). The desktop shell, design system,
data infrastructure and renderer-ready boundaries that every future
capability builds on. No 3D rendering, Life Engine simulation, SQLite
integration or Windows build is claimed here.

## Module map (`app/scripts/`)

| Area | Modules | Responsibility |
|---|---|---|
| **A. Application Core** | `core/config.gd`, `core/app_state.gd`, `core/app_services.gd` | Version/paths, navigation history + recent entities, service lifecycle (stores created at startup, shut down on exit; no autoloads) |
| **B. User Interface** | `ui/theme.gd`, `ui/components.gd`, `main.gd` (shell) | Design tokens + theme factory, shared component factories, 9-page shell with top bar, rail navigation, status + notification areas |
| **C. Entity Core** | `forge/blueprint.gd` | Blueprint schema v2 (hierarchy, animations), validation, v1→v2 migration |
| **D. Creature Construction** | `forge/interpreter.gd`, `forge/forge.gd`, `forge/preview.gd` | Keyword interpretation, hierarchical editor with canvas interaction, 2D preview |
| **E. Animation** | `forge/animation.gd` | Presets + deterministic sampling (pure functions of time) |
| **F. Artificial Life Core** | `life/life_core.gd` | Identity, memory, instincts, goals, perception, behaviour contracts; simulation hooks return explicit not-implemented errors |
| **G. Environment Core** | `world/environment.gd` | Environment data contract (dimensions, surfaces, obstacles, objects, conditions, placements) |
| **H. Storage and Data** | `data/repository.gd`, `data/life_store.gd`, `data/env_store.gd`, `data/asset_store.gd`, `data/migrations.gd`, `forge/blueprint_store.gd`, `settings_store.gd` | Unified repository API over numbered-snapshot stores; atomic saves, revision conflicts, verified backups, trash-instead-of-delete |
| **I. Assets** | `data/asset_store.gd` | Local file import (copy + metadata manifest), no network, no execution |
| **J. Rendering** | `render/renderer.gd`, `forge/preview.gd` | Renderer contract + working 2D renderer; 3D interface specified in `RENDERER_ARCHITECTURE.md` |

Domain data (`core`, `life`, `world`, `data`, `forge/blueprint.gd`) is
plain `RefCounted`/dictionaries with no Godot nodes, so it stays usable
by future 2D and 3D renderers and by headless tests.

## Product areas (shell pages)

Home (recent + quick creation + counts) · Collection (search, sort,
rename, trash, open in Forge) · Creature Forge (2D editor) · Creature
Studio (M3 local procedural prompt-to-3D fallback, project import/export,
manual geometry/material editing) · Environment Studio (create/list
environments) · Life Core (instinct sliders, goal editor, autonomy, save) ·
Memory & Learning (record browser) · Asset Library (import/list) · Settings
(existing + version) · Local data (storage notes). Provider integrations
are not connected in the desktop app; the Studio reports this rather than
simulating AI jobs. Life Engine simulation remains unimplemented.

## Storage

All stores use numbered JSON snapshots with directory locks, revision
checks and retention of every snapshot. Creature trash moves folders to
`user://creature_trash/` instead of deleting. SQLite remains unevaluated
for adoption (see `SQLITE_EVALUATION.md`); no native binaries ship.

## Tests

`app/tests/foundation2_checks.gd` covers navigation across all pages,
repositories, renderer contract, life/environment stores, migrations and
life contracts. Registered in `app/run_checks.py`. Godot headless runs
require the official Godot 4.7.2 binary (see Windows procedure); Python
suites and static checks run anywhere.
