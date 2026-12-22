# BEAN LYF Companion Studio

## Purpose

The Companion Studio is the main character-creation workspace in BEAN LYF. It uses a Codex-inspired layout: a project/workflow rail, one RIISHE conversation surface, and a contextual creation inspector.

## Main navigation

The primary application navigation is intentionally limited to:

1. Home
2. Create a Companion
3. My Companions
4. Pet Manager (native desktop)
5. Settings

Former specialist, library, project, and pet-life screens remain internal routes or existing subsystems; they are not primary navigation destinations in this redesign.

## Creation workflow implemented in this milestone

1. The user describes a creature or character to RIISHE.
2. RIISHE responds using the configured local conversation route.
3. The user asks RIISHE to prepare an identity proposal.
4. The user reviews the name, appearance, personality, purpose, and accent.
5. The user explicitly approves or discards the proposal.
6. Approved identities are saved using the existing companion persistence path and appear in My Companions.

The right inspector mirrors the pending identity proposal. It labels proposals as text identity drafts, not generated artwork.

## Specialist capability boundaries

The inspector reports the repository's current capabilities rather than implying that every specialist is a fully autonomous media generator:

- RIISHE: local conversation and identity proposal workflow.
- LAXII: portrait generation/preview only when the local image model and route are configured.
- GIFTZ: local coding assistance through the configured text route; sandboxed generated-code execution is not implied.
- JAZMII: deterministic camera-motion export; this is not general character animation or full neural video synthesis.
- NIIKI: relief-mesh export from portrait imagery; this is not general 3D character generation or rigging.
- GANGZII: existing speech/voice utilities; autonomous sound-effect generation is not implied.

Unconnected generation functions must remain visibly unavailable until an implementation returns validated assets.

## Built-in character roster

The local 2D preset catalog now contains fourteen original characters:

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

Each new preset has a locally bundled SVG illustration. Preview remains separate from adoption. Adoption creates a companion identity only after the user chooses the action; existing companion records are not replaced.

## Preserved systems

This milestone reuses the existing SQLite-backed free-creature adoption flow, Pet Manager, character identity profiles, immutable version history, review state, RIISHE chat route, and desktop companion window. It does not replace those systems or change existing user identities.

## Validation notes

The catalog regression test now expects fourteen unique preset IDs and names. The UI regression fixture covers fourteen distinct preview illustrations while preserving the existing explicit-adoption, favorite, and restore checks. Automated CI and Windows-native acceptance must still be reviewed for the branch before release.
