# BEAN LYF creator data contract — v1 draft

This is the proposed shared source of truth for desktop and mobile creator records. It is not yet wired into the production SQLite schema.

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
