# Decision log

## 2026-12-05 — standalone companion application

The owner explicitly clarified that BEAN LYF is **not a game, game engine, 3D editor, modelling application or creative-software platform**. It is a conventional local-first Windows desktop application centered on a personal 2D creature companion that can live in an optional floating desktop window.

The active stack is Tauri 2 + TypeScript/Vite + Rust + SQLite. The existing `bean_ai/` Python package remains the independent local AI foundation. No BEAN-hosted server, mandatory cloud inference, public local HTTP listener, telemetry or external creative applications are part of the desktop user experience.

The prior engine-specific source, tests, CI, feasibility project and documentation have been removed from the active branch. They remain recoverable from earlier Git commits; the app no longer contains an engine archive or engine build instructions. Existing user data is never removed by the source migration.

## Specialist ownership

- RIISHE — conversation and orchestration.
- GIFTZ — coding and safely validated behavior proposals.
- LAXII — image generation and artwork.
- JAZMII — video, animation and motion graphics.
- NIIKI — VFX and compositing only.
- GANGZII — sound and voice.

## Acceptance

The first desktop implementation is a source foundation, not a release. It requires strict UI type-checking, production frontend build, Rust tests, a real Windows package and graphical launch, companion-window interaction, SQLite restart persistence, installer verification, offline/network testing, dependency/license review and separate real local inference evidence. No unrun test or unavailable inference may be reported as complete.
