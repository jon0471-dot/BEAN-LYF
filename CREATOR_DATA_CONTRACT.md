# BEAN LYF creator data contract — v1

This is the shared v1 data contract for desktop and mobile creator records. Runtime validation is implemented in `app/src/creator-contract.ts`; the additive SQLite schema is created by `app/src-tauri/src/creator.rs` at database schema version 4. User-facing creator CRUD commands and screens are a later stage, so these tables are not yet exposed as a creator workflow.

## Character profile

    type CharacterKind = "animal" | "creature" | "fictional" | "human_avatar";
    type ArtStyle =
      | "anime" | "pixel" | "blocky_voxel" | "2d_illustration"
      | "3d_cartoon" | "low_poly" | "watercolor" | "comic"
      | "clay" | "realistic_illustration" | "custom";
    type AssetOrigin = "user_import" | "local_generated" | "edited" | "bundled";
    type ReviewState = "draft" | "pending_review" | "approved" | "rejected" | "archived";

    interface CharacterProfileV1 {
      schemaVersion: 1;
      id: string;
      name: string;
      kind: CharacterKind;
      description: string;
      appearance: {
        traits: string[];
        palette: string[];
        proportions?: string;
        outfit?: string;
        accessories?: string[];
      };
      artDirection: {
        style: ArtStyle;
        customStyleDescription?: string;
        notes?: string;
      };
      referenceAssetIds: string[];
      currentVersion: number;
      createdAt: string;
      updatedAt: string;
    }

    interface CharacterVersionV1 {
      characterId: string;
      version: number;
      profileSnapshot: CharacterProfileV1;
      reviewState: ReviewState;
      createdAt: string;
      approvedAt?: string;
    }

    interface CharacterAssetV1 {
      id: string;
      characterId: string;
      origin: AssetOrigin;
      relativePath: string;
      mediaType: "image/png" | "image/jpeg" | "image/webp" | "image/svg+xml";
      byteLength: number;
      sha256: string;
      width: number;
      height: number;
      promptOrEditNotes?: string;
      sourceAssetIds: string[];
      reviewState: ReviewState;
      createdAt: string;
    }

## Invariants

1. IDs are stable opaque identifiers; display names are not keys.
2. Profiles and versions are separate. Updating a profile creates a version snapshot.
3. An asset's origin is mandatory and immutable after creation. Corrections require a new asset record with an audit relationship.
4. Relative paths must be normalized, remain inside managed asset storage, and reject traversal, absolute paths, symlinks and unexpected file types.
5. Hash and byte length are verified before an asset is approved or exported.
6. Reference IDs must resolve to assets belonging to the same local profile or explicitly shared user-approved assets.
7. User imports remain distinguishable from generated and bundled artwork.
8. An asset cannot be recorded as locally generated until a real local generation runtime returns a file that passes validation.
9. Unknown future schema versions are rejected safely; migrations must preserve existing companion records.
10. Large binary data is stored as files; SQLite stores metadata and references, not base64 image payloads.

## Human-image consent

The app must record an explicit local consent event before using an imported human image as a creative reference. The event records consent version, timestamp, asset ID and the user's confirmation that they own the image or have permission to use it. Do not store face embeddings or identity labels. Deleting an original should also offer deletion of derived references and generated variants that depend on it.

## Export

A portable character package contains a manifest, versioned profile snapshots, selected approved assets, source/provenance metadata and SHA-256 checksums. Export must not include local absolute paths, app secrets, model binaries, or unrelated companion memory. Import validates every path, size, type, hash, schema version and asset relationship before writing anything.


## Creation brief v1

A reviewable creation brief is stored independently from an approved character profile. It has `schemaVersion: 1`, a stable `id`, optional `characterId`, `name`, `subjectKind`, `description`, the same `appearance` and `artDirection` objects as the profile, `referenceAssetIds`, a state of `draft | ready_for_review | approved | rejected`, and `createdAt` / `updatedAt` timestamps. A brief is a proposal; it is not itself a character, an image or evidence that an AI task has completed.

## Implemented SQLite foundation

The schema-version-4 additive migration creates:

- `creator_characters` and immutable numbered `creator_character_versions` snapshots.
- `creator_assets` with origin, relative path, media type, byte length, SHA-256, dimensions, review state and optional generation provenance.
- `creator_briefs` for reviewable creation requests.
- `creator_asset_consents` for affirmative human-image ownership / permission confirmation.
- `creator_character_references` and `creator_asset_sources` for same-character asset relationships.

The migration verifies existing table shapes, runs in one transaction, is idempotent and does not rewrite the existing `companions` records or their schema. A pre-existing incompatible creator table aborts the migration without advancing `PRAGMA user_version`.

## Validation boundary

The TypeScript validators enforce schema versions, field bounds, IDs, timestamps, source relationships, hash formatting and lexical relative-path safety. They do not verify that a file exists, that its bytes match the declared hash, or that any model/runtime actually generated it. The native file-import and inference boundaries must still verify regular files, reject symlinked path components, inspect file bytes, calculate hashes, and create provenance only from a successful real local runtime result. A syntactically valid provenance object is not proof of real inference.

Human-avatar user imports require an explicit affirmative permission confirmation before approval or use as a reference. Imported originals and generated derivatives must remain separately traceable and deletable.
