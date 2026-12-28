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

## Directing a revision

Give the requested change and name any features to preserve. For example, “Keep the blue scarf unchanged and change the eyes to emerald” protects the scarf and its color. “Change only the name to Amber” treats Amber as a name. The Studio asks for clarification if a change conflicts with a protected feature or two different values are requested for the same slot. It keeps the original turn even if no revision is produced.

The shared parser extracts expected values for recognized colors, parts, sizes, motions, gestures, sounds and timing directly from the instruction. Details outside its vocabulary can appear as quoted clauses for review. Check the full instruction and preview together. A checked property only covers the named test. For example, a matching color does not establish a material or surface finish. Reject an inaccurate draft and describe the correction, or select an earlier revision to resume from that point.

Saved portrait review also compares the proposal with the current portrait and any single-use guide. The guide measurements are held in memory for the matching proposal. A new guided generation requires fresh consent. An isolated edit to part of a flat portrait cannot be guaranteed. The local image adapter no longer adds a fixed exclusion list that discouraged lettering and cropped compositions.

## How checks work

- **RIISHE** retains the original text and builds the requirement list with the shared instruction parser. Negative phrases are separated from positive design instructions. Explicit requests take precedence over model suggestions. Earlier settings and applicable exclusions are carried into edits.
- **LAXII and vector artwork** use the supplied description. The shared parser also applies to the description action in Pet Manager. The fox renderer can be checked directly for actual parts and colors. Image guidance requires one-time consent. Local pixel inspection samples at most 128 pixels per side, reads the palette and visible bounds, and compares a proposed image to its reference. A GIF is sampled at one frame. Pixel measurements cannot establish subject identity, material, style, pose or motion. Confirm these yourself. The app preserves source bytes and cannot perform a guaranteed masked edit to just the eyes of a flat image.
- **JAZMII** compares the motion file and rendered controller with the planned action, timing and cues. Explicit actions play without a default idle float. Reduced motion and low-resource settings still apply. **GIFTZ** can supply validated controller values. Manual controller edits retain the creation history of unchanged audio, motion and 3D files. Generated strings never run as programs.
- **NIIKI** checks OBJ vertices, colors and faces, the glTF hierarchy, materials, skin bindings, animation targets, timing and keyframe bytes against the procedural templates. “No animation” keeps the skeleton in its bind pose and omits animation tracks. The existing 3D templates cannot reproduce an arbitrary image or the special cosmic fox design. Requesting an unsupported shape reports the limitation and keeps the existing draft.
- **GANGZII** creates a deterministic reaction sound and checks the WAV header, duration, signal and samples against that preset. Supported lengths run from 0.2 to 5 seconds, with 1.2 seconds as the original default. These checks do not measure perceptual realism or musical quality.

If a deterministic asset fails a check, its worker tries once more using the same planned fields and records the error and attempt count. A second failure stops assembly and preserves the last working revision. This retry does not invoke image generation or a chat model. The checks can detect changed output but cannot independently establish that the procedural template itself meets a subjective description.

During approval, the SQLite transaction compares the proposed revision, history, source images and checklist with the stored session. It permits selection of a saved revision, an explicit rename and confirmation of pending details. Dropping checks, substituting another image, or removing a rejection at publication fails the comparison.

Natural-language matching is bounded. Use the checklist and compare the preview to the original brief before approval. For an unrecognized subject supply the exact artwork. For an unclear revision specify the feature and replacement. A generated image is a proposal until reviewed. The local model cannot guarantee exact visual fidelity.

## Reproduce the checks

From the repository root run `npm run test:ui --prefix app`, `npm run build --prefix app` and `cargo test --workspace --locked --manifest-path app/src-tauri/Cargo.toml`. The Studio suites cover positive and negative instructions, subject and palette, accessory retention, actual SVG parts, movement selection, model mismatch, WAV validation, preserved references, single-feature edits, rejected revisions, model suggestions and unsupported capabilities.

On Windows, use the [installed-model setup](NATIVE_MODELS.md) with `BEAN_STUDIO_MODELS=1` and the WebView2 acceptance test in [Pet Studio](PET_STUDIO.md). It exercises a dragon with a 3D skeleton, guided PNG variation, the exact cosmic fox, rejection, an eyes-only correction and an ambiguous follow-up. Audio checks use synthetic inputs. No physical microphone, audible playback or second monitor is needed for those checks.
