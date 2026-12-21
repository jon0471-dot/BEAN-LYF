# Windows native acceptance

This record covers the local x64 release candidate built on Windows using MSVC, WebView2 and an NVIDIA RTX A4000. The desktop source is at `ed0ffb8`. See [build and verification commands](../app/README.md) and [runtime configuration](NATIVE_MODELS.md).

## Evidence

| Check | Observed result |
|---|---|
| Rust workspace | 150 standard tests passed. All 11 environment-dependent tests passed separately with local artifacts and the custom protocol. Project generation, text inference and WebView2 passed again after the expression checker was added. The portrait test passed again after adding offline profile recovery. |
| UI | 574 Node tests passed. The TypeScript and Vite production build succeeded. |
| Python compatibility | 238 passed and three skipped. The old SD lock and llama-server executables were absent from the legacy test configuration. One directory synchronization fault test is Unix-only. |
| Build checks | Rust formatting and strict Clippy passed. Cargo Audit reported no findings for 403 locked dependencies. npm audit reported zero vulnerabilities. |
| Windows | The main and companion WebView2 windows loaded with a temporary profile. Probes checked the transparent background, toolbar, native frameless and topmost flags, resize, click-through toggle, hide and show. The webview listed, reopened and tested a Boolean function through Tauri. Silent input blocks passed through the voice detector bridge. |
| Editor fixture | Windows UI Automation and Win32 exercised an isolated editor. Unicode append, selection preservation, scrolling, dirty state, protected input, wrong process, cancellation and target checks passed. Plan tests covered quote boundaries, declined actions and stopping before the next step. |
| Text and projects | Local Qwen returned 4 for two plus two and streamed a Rust function. Real project runs saved a restricted function and a 545,382-byte WAV. Both projects reopened and exported to new temporary directories with matching file hashes. The expression interpreter confirmed that the generated square function returned 49 for −7. No draft was compiled or launched as native code. |
| Portrait pipeline | RIISHE described a companion. LAXII generated a 512 × 512 image. Review, explicit approval and SQLite reopening preserved the selected image. Separate references changed the output with prompt and seed fixed. Single-use input checks and provenance checks passed. |
| Media | The installed FFmpeg test decoded a 72-frame MP4. The relief mesh contained 4,096 vertices and 7,938 triangular faces. Both are deterministic exports. |
| Voice | An English synthetic greeting passed through pause detection, Whisper and local RIISHE inference to produce 155,756 bytes of reply audio. eSpeak emitted 19 mouth cues for mixed English, Hindi and Tamil. UI simulations tested six turns, language switching, cancellation and microphone release. Synthetic speech returned transcripts for six forced languages with [substantial errors outside English](NATIVE_MODELS.md). |
| Knowledge | All 165 existing records were retained, including 123 drafts outside retrieval. Import, invalid-batch rollback, isolation, hashing, keyword and vector search and repeated opens passed. |
| Training | The release router scored 3/12 on shared held-out records for each purpose. No candidate was promoted. Incremental training on separate fixtures preserved parent weights and validation identities across two updates. The statistical text trainer matched the previous Python checkpoint and generation behavior on controlled fixtures. |
| Recovery | The [offline utility](PROFILE_BACKUP.md) restored the active identity, saved chat and knowledge in a temporary profile. A real 512 × 512 LAXII image matched the approved image byte for byte after recovery. A changed manifest, hard links, a Windows junction, sidecars, corruption and newer schemas were rejected. The desktop snapshot still restores a separate copy of the companion database. |
| Packaging | Tauri produced an x64 NSIS installer. It expects WebView2 and excludes model weights and native inference executables. |

## Pet Studio follow-up

The following Windows checks cover changes made after the baseline above. The [Pet Studio](PET_STUDIO.md) and [chat](PET_CHAT.md) guides include commands for repeating them.

| Area | Evidence |
|---|---|
| Desktop movement | The WebView2 test moved the expanded companion, checked the saved compact coordinates and collapsed the window at its new position. Eight Rust window tests covered layouts including different scales, negative origins, display seams and removal. One physical screen was available. |
| Sign-in | Registration, exact command comparison, conflicting entries, path recovery and cleanup were checked on private temporary registry keys. Five separate WebView2 processes covered a visible, hidden or archived pet, an empty profile and an extra argument. Model path discovery used an inert test file. A separate check rejected an incorrect file digest. The user's startup entry was untouched. |
| Audio | A synthetic MediaStream reached the production capture worklet, pause detector, Whisper, local Qwen and eSpeak. The muted WebView2 probe detected five mouth shapes, a non-silent waveform, two ended audio tracks and four closed contexts. The temporary database held one completed English exchange. Separate tests covered stalled audio setup, a lost device, editing, discarding and removing unconfirmed transcripts. |

## Remaining release gates

- Human microphone and pronunciation evaluation, hands-free sessions in a real room and real multilingual accuracy remain unverified. Conversation takes turns. Simultaneous listening and speaking are unavailable.
- A live Notepad permission-dialog walkthrough, physical multi-monitor acceptance, a real Windows sign-out and sign-in, audible playback, installation, uninstallation and signing remain outstanding. The test suite does not authorize interaction with the owner's documents.
- RIISHE and GIFTZ share Qwen. Motion and relief exports use deterministic tools. Six independent neural models, full neural video synthesis, general 3D generation and rigging, facial morph targets, voice cloning, arbitrary app control and foundation-model fine-tuning remain unavailable. Phoneme timing animates only component avatars. Local expression checks support a small signed integer and Boolean subset. General code execution is unavailable.
- The webview retains existing creator, preview and pet behavior modules. The legacy Python source connectors remain separate from the packaged desktop. Offline acquisition requires reviewed inputs. No automatic web crawler or model promotion is enabled.
- The profile tool creates a separate unencrypted recovery folder. It excludes model files, arbitrary imports, browser storage and external documents. It never switches the active profile.
- The reference adapter deletes temporary image input on normal completion, interruption and handled failures. Force-killing the process can leave temporary files behind.

The installer is an unsigned local build. Keep model-specific license and redistribution checks separate from acceptance of the desktop shell.
