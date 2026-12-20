# Windows native acceptance

This record covers the local x64 release candidate built on Windows using MSVC, WebView2 and an NVIDIA RTX A4000. The desktop source is at `ed0ffb8`. See [build and verification commands](../app/README.md) and [runtime configuration](NATIVE_MODELS.md).

## Evidence

| Check | Observed result |
|---|---|
| Rust workspace | 139 standard tests passed. All 11 environment-dependent tests passed separately with local artifacts and the custom protocol. After adding expression checks, the three affected tests for project generation, text inference and WebView2 passed again. |
| UI | 574 Node tests passed. The TypeScript and Vite production build succeeded. |
| Python compatibility | 238 passed and three skipped. The old SD lock and llama-server executables were absent from the legacy test configuration. One directory synchronization fault test is Unix-only. |
| Build checks | Rust formatting and strict Clippy passed. Cargo Audit reported no findings for 402 locked dependencies. npm audit reported zero vulnerabilities. |
| Windows | The main and companion WebView2 windows loaded with a temporary profile. Probes checked the transparent background, toolbar, native frameless and topmost flags, resize, click-through toggle, hide and show. The webview listed, reopened and tested a Boolean function through Tauri. Silent input blocks passed through the voice detector bridge. |
| Editor fixture | Windows UI Automation and Win32 exercised an isolated editor. Unicode append, selection preservation, scrolling, dirty state, protected input, wrong process, cancellation and target checks passed. Plan tests covered quote boundaries, declined actions and stopping before the next step. |
| Text and projects | Local Qwen returned 4 for two plus two and streamed a Rust function. Real project runs saved a restricted function and a 545,382-byte WAV. Both projects reopened and exported to new temporary directories with matching file hashes. The expression interpreter confirmed that the generated square function returned 49 for −7. No draft was compiled or launched as native code. |
| Portrait pipeline | RIISHE described a companion. LAXII generated a 512 × 512 image. Review, explicit approval and SQLite reopening preserved the selected image. Separate references changed the output with prompt and seed fixed. Single-use input checks and provenance checks passed. |
| Media | The installed FFmpeg test decoded a 72-frame MP4. The relief mesh contained 4,096 vertices and 7,938 triangular faces. Both are deterministic exports. |
| Voice | An English synthetic greeting passed through pause detection, Whisper and local RIISHE inference to produce 155,756 bytes of reply audio. eSpeak emitted 19 mouth cues for mixed English, Hindi and Tamil. UI simulations tested six turns, language switching, cancellation and microphone release. Synthetic speech returned transcripts for six forced languages with [substantial errors outside English](NATIVE_MODELS.md). |
| Knowledge | All 165 existing records were retained, including 123 drafts outside retrieval. Import, invalid-batch rollback, isolation, hashing, keyword and vector search and repeated opens passed. |
| Training | The release router scored 3/12 on shared held-out records for each purpose. No candidate was promoted. Incremental training on separate fixtures preserved parent weights and validation identities across two updates. The statistical text trainer matched the previous Python checkpoint and generation behavior on controlled fixtures. |
| Recovery | Separate recovery copies preserved the live database and original backup. Corruption, future schemas, symbolic links and a real Windows junction were rejected. |
| Packaging | Tauri produced an x64 NSIS installer. It expects WebView2 and excludes model weights and native inference executables. |

## Remaining release gates

- Human microphone and pronunciation evaluation, hands-free sessions in a real room and real multilingual accuracy remain unverified. Conversation takes turns. Simultaneous listening and speaking are unavailable.
- A live Notepad permission-dialog walkthrough, physical multi-monitor acceptance, installation, uninstallation and signing remain outstanding. The test suite does not authorize interaction with the owner's documents.
- RIISHE and GIFTZ share Qwen. Motion and relief exports use deterministic tools. Six independent neural models, full neural video synthesis, general 3D generation and rigging, facial morph targets, voice cloning, arbitrary app control and foundation-model fine-tuning remain unavailable. Phoneme timing animates only component avatars. Local expression checks support a small signed integer and Boolean subset. General code execution is unavailable.
- The webview retains existing creator, preview and pet behavior modules. The legacy Python source connectors remain separate from the packaged desktop. Offline acquisition requires reviewed inputs. No automatic web crawler or model promotion is enabled.
- Project files, approved assets, knowledge and conversation storage are distinct. A companion database snapshot alone cannot restore the whole app profile.
- The reference adapter deletes temporary image input on normal completion, interruption and handled failures. Force-killing the process can leave temporary files behind.

The installer is an unsigned local build. Keep model-specific license and redistribution checks separate from acceptance of the desktop shell.
