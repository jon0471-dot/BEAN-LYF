# M8.4 — LAXII desktop generation bridge

This milestone connects the opt-in LAXII image runtime to the private Tauri/Python worker and the existing artwork-review screen. It does not bundle or download a model/runtime, and it does not claim real-model acceptance.

## Explicit local setup

The installed app looks only for these local files under its app-data directory:

- `ai/runtime/sd-cli.exe`: a separately installed executable built from the pinned stable-diffusion.cpp revision recorded in M8.1
- `ai/laxii/sd-cli.sha256`: the separately verified lowercase SHA-256 of that executable (not the archive checksum)
- `ai/laxii/image-model-lock.json`: one exact `ImageModelLock` JSON object with immutable checkpoint revision, digest, publisher, model license, architecture, runtime and measured memory requirements
- The checkpoint and matching `.bean-model.json` manifest under one configured local model root

The worker enables the image runtime only when those supplied files are regular local files, the lock validates, and the executable digest is valid. Missing or invalid image setup is ignored without preventing the existing RIISHE worker from starting. The app never fetches a checkpoint or runtime. CPU is the desktop default; no low-spec performance guarantee is claimed.

## Generation and review

The artwork screen sends a bounded companion-bound visual brief to `image.generate.start`. The worker exposes bounded poll/cancel/close calls and returns only a content-addressed asset ID, digest and dimensions—not a filesystem path. The existing image runtime independently verifies the model lock and output bytes, then stores the PNG under `ai/platform/assets/generated/laxii` with `generated-unapproved` provenance.

The existing Rust artwork-review commands discover and validate that stored proposal. Generation does not change companion identity, write the current portrait or approve/reject an image. The owner must open the preview and explicitly choose approval. The current portrait remains in use until that separate compare-and-swap approval succeeds.

After successful local inference, the platform records proof for the exact LAXII model/runtime using the actual generated image bytes. Before that first successful generation, LAXII remains unverified. Synthetic IPC and CLI test doubles validate protocol behavior only; they are not real model inference.

## Acceptance

Windows CI must pass the full desktop acceptance workflow. Real-model acceptance remains separately gated by an explicitly approved local checkpoint and executable with immutable revisions, exact hashes, license review and measured memory requirements. The real inference integration test described in M8.2 must run on an actual Windows installation before claiming LAXII operational or describing any image as model-generated.
