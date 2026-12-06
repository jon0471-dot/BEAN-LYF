# BEAN LYF standalone desktop roadmap

The current owner-approved direction is a conventional Windows desktop companion app. This roadmap supersedes older game/engine-oriented sequences in historical specifications. No Godot, game-engine, 3D editor or external modelling workflow is part of the active product.

## 1. Standalone desktop foundation

Tauri 2 desktop shell, TypeScript UI, Rust native command layer, SQLite persistence, connected Home/Create/My Companions/AI Team/Library/Settings surfaces, transparent floating 2D companion window, local identity backup and a Windows build.

**Acceptance:** type-check, production UI build, native tests, Windows package, real launch, create/select companion, open/move/close floating window and restart-persistence verification.

## 2. Real RIISHE conversation and creation orchestration

Connect the existing local Python AI foundation to the desktop application over a private, bounded process protocol. RIISHE must interpret the user brief, request structured creative work and report only completed actions.

**Acceptance:** real local inference with verified model provenance, bounded task records, cancellation, errors and evidence. No mock output presented as production inference.

## 3. Real creature artwork and identity assembly

Connect LAXII to verified local image-generation models. Validate outputs, store asset hashes, link portraits to identity and retain owner-imported artwork distinctly from generated work.

**Acceptance:** real inference output, validated image file, integrity check and restart persistence.

## 4. Living desktop companion

Add polished lightweight 2D states, idle/attention/sleep/reaction animations, pointer and click interactions, speech bubbles, position/size preferences, tray/menu controls, startup preferences and accessible pause/quiet controls.

**Acceptance:** real desktop behavior, low-resource checks, persistence after restart and manual Windows interaction evidence.

## 5. Behaviour, safety and memory

Connect GIFTZ to propose behaviour specifications and code only within a restricted schema. Implement the policy validator, user consent, safe action executor, event history, private per-companion memory and recovery.

**Acceptance:** hostile-output tests, permission tests, cross-companion isolation, restart recovery and verified behavior execution. No arbitrary shell or unrestricted host code.

## 6. Creative specialist expansion

Connect JAZMII for motion/video, NIIKI for VFX/compositing, and GANGZII for sound/voice. Work is carried out by the AI team behind the scenes; users do not operate creative software.

**Acceptance:** each specialist has a compatible local model and runtime, real output and validated persisted assets.

## 7. Distribution and product readiness

Installer, upgrade and uninstall behavior, data preservation, backup/restore, offline testing, accessibility, performance on low-spec Windows devices, dependency/license audit and release evidence.

**Acceptance:** clean Windows installation and upgrade, no unexpected network access, verified backup restore, security review and owner approval.

No future stage should be represented as complete based on source files or parser checks alone. Keep the original local user-data directory intact throughout migration.


## 8. Universal Creation System 1.0 — desktop and mobile expansion

Expand the product from a companion-only workflow into a universal character creation and ownership studio. Support animal, creature, original fictional and user-owned human-avatar subjects, with broad art directions (anime, pixel, blocky/voxel, illustration, 3D cartoon, low-poly, watercolor, comic, clay and realistic illustration). Preserve approved character identity through versioned profiles, asset provenance and explicit review. Human-image imports require user ownership/permission confirmation and remain local by default.

Delivery is staged: shared versioned character/asset contracts; native desktop Create Studio and gallery; Android-first Tauri mobile app; separately verified iOS build; then real LAXII/JAZMII/NIIKI/GANGZII media pipelines. RIISHE coordinates and proposes but cannot claim media output until a real runtime returns a validated asset. No mandatory BEAN server or paid service is introduced.

Detailed contracts and acceptance gates: [Universal Creation System 1.0](UNIVERSAL_CREATION_SYSTEM_1_0.md), [creator data contract](CREATOR_DATA_CONTRACT.md), [platform distribution](PLATFORM_DISTRIBUTION.md).
