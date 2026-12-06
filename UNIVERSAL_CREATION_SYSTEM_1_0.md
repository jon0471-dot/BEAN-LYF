# BEAN LYF — Universal Creation System 1.0

**Product direction:** turn BEAN LYF from a companion-only creator into a private, local-first character creation and ownership studio for desktop and mobile.

## Product promise

A person can create, describe, organize and keep a consistent original character in one app. The subject may be an animal, fantasy creature, original fictional character, or a human avatar based on the user's own image or an image they have permission to use.

Creative directions include anime/manga, pixel art, blocky/voxel game art, 2D illustration, 3D cartoon, low-poly, watercolor/storybook, comic, clay, and realistic illustration. Style names describe broad art directions; they do not imply an official partnership or exact reproduction of third-party game assets.

## Core workspaces

1. **Create Studio** — subject type, text brief, art direction, palette, proportions, details, optional user-provided reference images, and a clear review step.
2. **My Characters** — saved identities, variants, approved reference images, and version history.
3. **Gallery** — imported, generated, and edited assets with clear source labels and local file references.
4. **Animation Studio** — later-stage motion, expressions, poses, turnarounds, and video exports when a verified JAZMII pipeline exists.
5. **Companions** — promote a character into a living desktop/mobile companion without losing its creator identity.
6. **RIISHE** — conversational creative coordinator; it may prepare briefs and propose edits, but must not claim an image/video was created until an actual specialist runtime returns and validates the asset.

## Character identity

Every character has a stable ID and versioned profile. Identity includes subject category, name, description, appearance traits, palette, chosen style, and optional approved reference assets. A new variation is a new version, not a silent overwrite. Users can approve, reject, restore, export, or delete their work.

Consistency is built from the approved profile and reference assets. The app must not promise perfect cross-generation identity; each result is reviewed before becoming an approved reference.

## User-owned human images and privacy

- Import is initiated by the user. Ask for confirmation that the user owns the image or has permission to use it.
- Keep original photos and derived references in the user's local app storage by default.
- Do not perform face recognition, identify a person, infer sensitive traits, or create a likeness from a third party without permission.
- Show which source images are being used for a creative task.
- Provide per-asset delete/export controls and a clear way to remove imported originals and derived files.
- No image is uploaded to a BEAN server. Any future optional external provider must be separately disclosed and opt-in; it is not part of this local-first plan.

## Specialist responsibilities

- **RIISHE:** conversation, planning, creative coordination and approvals.
- **LAXII:** image generation/editing only after a compatible local model and runtime are installed, tested and producing validated files.
- **JAZMII:** animation/video only after its own verified local pipeline exists.
- **NIIKI:** 3D/VFX only after a verified compatible pipeline exists.
- **GANGZII:** sound/voice assets only after a verified compatible pipeline exists.
- **GIFTZ:** implementation and code assistance; it does not substitute for a media-generation runtime.

Bundled starter illustrations remain interface artwork, not generated output. No placeholder, prompt echo, or remote mock response may be presented as completed AI media.

## Delivery stages

### UCS 1.0-A — shared foundation
- Define versioned character and asset contracts.
- Add creator subject/style choices and a reviewable brief.
- Keep existing companion identities and SQLite records backward compatible.
- Create gallery provenance and identity revision rules.
- Add validation tests for schema, size/type boundaries, source labels and migration safety.

### UCS 1.0-B — desktop creator
- Implement Create Studio and My Characters in the existing Tauri app.
- Persist profiles and asset metadata locally in SQLite.
- Store large media files separately from database rows and reference them by validated relative paths and hashes.
- Add import, preview, approve, version, export and delete flows.

### UCS 1.0-C — mobile companion app
- Reuse the shared TypeScript UI and character contracts.
- Bring up Android through Tauri 2 and verify on a physical device/emulator.
- Adapt navigation, forms, image picking, safe-area layout, touch targets, lifecycle, storage permissions and backup/restore.
- Keep the same local-first data model; no mandatory login or BEAN-hosted service.
- Treat iOS as a separate acceptance target because signing/building require Apple's toolchain and a macOS environment.

### UCS 1.0-D — real creative inference
- Connect LAXII to a verified local image model/runtime.
- Add output validation, provenance, cancellation, resource-aware execution and persistence.
- Connect JAZMII/NIIKI/GANGZII only in their own tested stages.
- Do not claim generation or export formats before end-to-end evidence exists.

### UCS 1.0-E — distribution
- Publish Windows NSIS installer and Android APK/AAB as separate versioned GitHub Release assets.
- Publish checksums and build provenance; never attach an artifact from a different commit and call it current.
- Keep release artifacts distinct from short-retention CI artifacts.
- Publish iOS only after signing, device testing and App Store/TestFlight decisions are completed.

## Acceptance gates

A stage is complete only when source changes are reviewed, automated tests pass, the correct platform build succeeds, the app is exercised on that platform, local data survives restart, and the release artifact is tied to the exact source commit. A documentation plan or successful web build is not proof of a native installer or mobile app.

## Non-goals for the first foundation

- No mandatory cloud account, BEAN server, analytics, or paid API.
- No claim of universal model support or instant generation on every device.
- No unrestricted shell/code execution from character prompts.
- No silent replacement of user-approved art, companion identity, or original BEAN LYF brand assets.
