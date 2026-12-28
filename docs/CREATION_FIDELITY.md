# Creative instructions and verification

## What gets saved

The Studio stores each original request and its source revision in the existing SQLite session. The plan and resulting revision include the requirements, responsible specialists, exclusions, reference identifiers, and verification evidence. Older sessions can still open. An exported project ZIP contains `requirements.json` when the selected revision has a checklist. Project exports contain private prompts and images.

| State | Meaning |
| --- | --- |
| REQUIRED | Recorded before specialist work |
| IN PROGRESS | A relevant task is running |
| COMPLETED | A programmatic check passed, or the user explicitly confirmed the detail in the approval dialog |
| FAILED | An output or its check failed |
| NEEDS USER INPUT | A clarification or visual check is needed |
| NOT SUPPORTED | The installed workflow cannot perform the requested operation faithfully |

The task list and requirements have separate states. An inference job can finish successfully while its picture still needs visual confirmation. The app keeps optional concepts separate from adopted art. Selecting an image is a revision. Publication checks the selected revision, its approval, profile fields and the actual adopted image before the database transaction. A rejected draft or a failed check cannot be published as a verified result.

## How checks work

- **RIISHE** retains the original text and builds the requirement list with the shared instruction parser. Negative phrases are separated from positive design instructions. Explicit requests take precedence over model suggestions. Earlier settings and applicable exclusions are carried into edits.
- **LAXII and vector artwork** use the supplied description. The shared parser also applies to the description action in Pet Manager. The fox renderer can be checked directly for actual parts and colors. Image guidance requires one-time consent. Local pixel inspection samples at most 128 pixels per side, reads the palette and visible bounds, and compares a proposed image to its reference. A GIF is sampled at one frame. Pixel measurements cannot establish subject identity, material, style, pose or motion. Confirm these yourself. The app preserves source bytes and cannot perform a guaranteed masked edit to just the eyes of a flat image.
- **JAZMII** checks the chosen procedural motion and action against the rendered controller. **GIFTZ** can supply validated controller values. Generated strings never run as programs.
- **NIIKI** checks geometry counts, indices, body and eye colors, skeleton joints and animation selection. The existing 3D templates cannot reproduce an arbitrary image or the special cosmic fox design. Requesting an unsupported shape reports the limitation and keeps the existing draft.
- **GANGZII** creates a deterministic reaction sound and checks the WAV header, duration, signal and samples against that preset. Supported lengths run from 0.2 to 5 seconds, with 1.2 seconds as the original default. These checks do not measure perceptual realism or musical quality.

Natural-language matching is bounded. Use the checklist and compare the preview to the original brief before approval. For an unrecognized subject supply the exact artwork. For an unclear revision specify the feature and replacement. A generated image is a proposal until reviewed. The local model cannot guarantee exact visual fidelity.

## Reproduce the checks

From the repository root run `npm run test:ui --prefix app`, `npm run build --prefix app` and `cargo test --workspace --locked --manifest-path app/src-tauri/Cargo.toml`. The Studio suites cover positive and negative instructions, subject and palette, accessory retention, actual SVG parts, movement selection, model mismatch, WAV validation, preserved references, single-feature edits, rejected revisions, model suggestions and unsupported capabilities.

On Windows, use the [installed-model setup](NATIVE_MODELS.md) with `BEAN_STUDIO_MODELS=1` and the WebView2 acceptance test in [Pet Studio](PET_STUDIO.md). It exercises a dragon with a 3D skeleton, guided PNG variation, the exact cosmic fox, rejection, an eyes-only correction and an ambiguous follow-up. Audio checks use synthetic inputs. No physical microphone, audible playback or second monitor is needed for those checks.
