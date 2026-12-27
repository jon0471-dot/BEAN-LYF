# Local Windows inference

The Tauri desktop uses [bean-models](../app/src-tauri/crates/bean-models/) for local work. Its six routes have different capabilities. The application does not download weights, execute prompts as shell commands, start a listening server, or import Python modules.

| Route | Installed capability | Limit |
| --- | --- | --- |
| RIISHE | Qwen text completion and streamed UTF-8 output through llama.cpp | Compact Qwen and the older 9B lock have separate identities. Only the compact model has been exercised here. |
| GIFTZ | Code assistance using compact Qwen and a syntax check for small Rust drafts | The adapter never compiles or runs generated code. |
| LAXII | SD 1.5 text-to-image and optional image-to-image guidance through stable-diffusion.cpp | Every output is an unapproved concept. The user reviews it before adoption. |
| GANZII | Whisper through FFmpeg for transcription and native eSpeak NG for speech and phoneme timing | Dictation with review or an optional hands-free session. Recognition quality varies significantly. No voice cloning. |
| JAZMII | An FFmpeg camera move over an existing still picture | Deterministic 72-frame H.264 export. No video diffusion model is registered. |
| NIIKI | A 64 × 64 height field with OBJ triangles from pixel luminance | The native relief route cannot infer hidden geometry. [Studio](PET_STUDIO.md) separately supports procedural OBJ and skinned glTF for its generated characters. |

The older registry stores the identifier `GANGZII`. Keep stored identifiers and source record IDs intact. The native product displays `GANZII`. The former NIIKI image and video compositing role belongs to the legacy platform. A native relief export is independent of that role.

## Configure the runtime

Use a local drive with regular files. Symbolic links, directory junctions, relative paths, UNC paths and traversal are rejected. Supply individual absolute paths in the launching process's environment or place the files in the following folders relative to the desktop app data directory. Restart the application after changing paths. The installer does not include these binaries or model weights.

| Variable | Default location | Approved artifact |
| --- | --- | --- |
| `BEAN_QWEN` | `ai/models/qwen.gguf` | [Qwen2.5 1.5B Instruct Q4_K_M](https://huggingface.co/Qwen/Qwen2.5-1.5B-Instruct-GGUF/tree/91cad51170dc346986eccefdc2dd33a9da36ead9) |
| `BEAN_LLAMA` | `ai/runtime/llama/llama-completion.exe` | llama.cpp Windows x64 Vulkan build 13171, commit 88405c1af, complete DLL set |
| `BEAN_SD_MODEL` | `ai/models/sd15.safetensors` | [SD 1.5 pruned EMA-only FP16](https://huggingface.co/Comfy-Org/stable-diffusion-v1-5-archive/tree/9cfd069101959ca3828bf9c04a4419870832b74f) |
| `BEAN_SD_CLI` | `ai/runtime/sd/sd-cli.exe` | [sd-master-25168e5 Windows x64 Vulkan](https://github.com/leejet/stable-diffusion.cpp/releases/tag/master-1254-25168e5), complete DLL set |
| `BEAN_WHISPER_MODEL` | `ai/models/ggml-tiny.bin` | [whisper.cpp](https://huggingface.co/ggerganov/whisper.cpp) multilingual `ggml-tiny.bin` or explicit `ggml-large-v3-turbo-q5_0.bin` |
| `BEAN_FFMPEG` | `ai/runtime/ffmpeg/ffmpeg.exe` | Windows Gyan 9.1 full build with whisper and libx264 |
| `BEAN_ESPEAK` | `ai/runtime/espeak/espeak-ng.dll` | Windows x64 DLL from espeakng-loader 0.2.4 with its matching `espeak-ng-data` directory beside it |

Without an override, a present `ai/models/riishe-qwen35-9b-q4km/Qwen3.5-9B-Q4_K_M.gguf` takes precedence over the compact model. Its digest comes from the [existing model lock](../bean_ai/model_lock.py). The 9B profile belongs to RIISHE alone. Selecting it disables compact GIFTZ inference. A failed digest never switches models. The native adapter uses the locked completion binary, while the older worker's llama-server runtime and manifests remain separate.

Keep runtime folders separate. The [model and executable locks](../app/src-tauri/crates/bean-models/src/registry.rs) and the DLL manifests for [llama.cpp](../app/src-tauri/crates/bean-models/llama.sha256) and [stable-diffusion.cpp](../app/src-tauri/crates/bean-models/sd.sha256) describe exact tested files. Preserve the matching notices and data from each distribution and review licenses before redistribution. To update, review provenance and compatibility, pin the new bytes and repeat the installed suite. Replacing a version number alone will fail hash verification.

For a workstation that already has the earlier BEAN Lyf assets and WinGet packages, the following PowerShell commands reuse the files without copying them. Run from this repository's root in the same PowerShell session as the intended launch or tests.

```powershell
$assets = (Resolve-Path -LiteralPath '..\BEAN Lyf').Path
$env:BEAN_QWEN = Join-Path $assets '.models\qwen.gguf'
$env:BEAN_LLAMA = (Get-Command llama-completion.exe -CommandType Application).Source
$env:BEAN_SD_MODEL = Join-Path $assets '.models\sd15.safetensors'
$env:BEAN_SD_CLI = Join-Path $assets '.tools\sd\sd-cli.exe'
$env:BEAN_WHISPER_MODEL = Join-Path $assets '.models\ggml-tiny.bin'
$ffmpeg = Get-Item -LiteralPath (Get-Command ffmpeg.exe -CommandType Application).Source
$env:BEAN_FFMPEG = if ($ffmpeg.LinkType) { $ffmpeg.ResolveLinkTarget($true).FullName } else { $ffmpeg.FullName }
$env:BEAN_ESPEAK = Join-Path $assets '.venv\Lib\site-packages\espeakng_loader\espeak-ng.dll'
```

The eSpeak directory in this example happens to live in an existing virtual environment. Only the DLL and voice data are needed. For a standalone deployment extract those two items together into the designated runtime directory. The native adapters do not need a Python interpreter.

## Controls and evidence

File presence and expected size allow a configuration to be shown before reading gigabytes of weights. Each inference verifies SHA-256 and holds read-only sharing handles on Windows until completion. A successful result grants operational status only in the current registry session. Proof resets before the next attempt. The tool-only routes never claim model inference.

Only one memory-intensive operation may run in a process at a time. The adapters check free physical RAM before loading, run short-lived children and release models on completion. The minimum available RAM checks are 1.5 GB for compact Qwen, 7 GB for the older 9B profile, 3 GB for SD and three times the Whisper artifact size plus 256 MB for speech recognition. They are scheduling guards. Actual capacity also depends on available VRAM, drivers, context and other workloads. Set `BEAN_LOW_MEMORY=1` to request CPU execution with two threads for Qwen and SD.

The Windows completion adapter sends the prompt over a single-use local named pipe after checking the reader process ID. Text is capped at 512 generated tokens. The reader drains a bounded channel and enforces output caps, cancellation and time limits. Maximum process durations are 180 seconds for text, 420 seconds for an image, 120 seconds for recognition, and 60 seconds each for motion encoding and decoding.

Image prompts accompany the generated unapproved artwork in the existing `ai/platform/assets/generated/laxii` storage layout. The adapter decodes static RGB/RGBA, checks dimensions and contrast, re-encodes the pixels, and records a content hash, source model, runtime revision, seed, steps and companion ID. A repeated matching request reuses its original provenance. Different owners cannot overwrite it.

### Reference guidance

On the artwork page, select a PNG you have permission to use and confirm its use for this generation. The desktop accepts a static, non-interlaced, 8-bit RGB or RGBA image up to 4 MiB with each side between 64 and 1,024 pixels. Guidance requires at least two sampling steps. The main window sends the selected bytes once. Chat cannot attach a path or grant permission.

The [reference adapter](../app/src-tauri/crates/bean-models/src/artwork/reference.rs) centers the image at the requested size, preserving aspect ratio. It composites transparency over a light gray background before bilinear interpolation. The pinned CLI reads those pixels from a temporary RGB PNG via `--init-img` with `--strength 0.55`. This parameter controls denoising. It gives no percentage guarantee of visual similarity or identity.

The original PNG, filename and embedded metadata stay out of the project. The adapter removes the temporary image after success, cancellation or runtime failure. Abruptly terminating the entire application can leave a scratch directory behind. The generated sidecar records `reference_sha256` over the original bytes and `reference_strength` for a guided result. Treat the digest as identifying information when sharing a manifest. Text-only generation omits both fields.

Speech input is 0.1–30 seconds of mono little-endian 16-bit PCM at 16 kHz. Energy screening removes silence at the edges. Audio goes directly to the child process through stdin. The language must be `auto`, `en`, `ta`, `hi`, `ml`, `te` or `kn`. Speech output is a mono 22.05 kHz PCM WAV from up to 2,000 characters. Auto mode switches voices by script. This path performs utterance-level recognition and synthesis. Continuous streaming speech, reliable language detection and human speech accuracy remain unverified.

### Conversation and mouth movement

Choose **Voice → Record** on the floating companion to review a transcript before sending. **Hands-free conversation → Start hands-free** opts into automatic local replies for that session. It checks that the required runtimes are configured before asking for microphone access. Each turn uses the detected or chosen language. The microphone closes before transcription and reopens only after playback. RIISHE receives at most the two previous exchanges in memory. The conversation command cannot route text into desktop tools, change a project or save a conversation.

The Rust detector receives 200 ms blocks, measures energy in 20 ms frames and requires sustained activity. About 900 ms of quiet ends an utterance. Recording ends at 30 seconds per turn. Ten seconds without detected speech, six replies or five minutes end the session. **Stop**, Escape, closing voice controls or hiding the companion interrupts the session. This is turn-taking with an energy detector. Background noise can trigger it and long pauses can split a sentence. Prefer reviewed dictation for important messages.

The Windows synthesizer reads eSpeak NG phoneme events and aligns them with the combined WAV. A component avatar uses the playback clock to display five mouth shapes. Reduced-motion mode, starter illustrations and flat portraits skip mouth animation. The synthetic English, Hindi and Tamil test produced 19 cue changes in 1,642 ms. This verifies timestamp ordering and offsets across language changes. Visual quality still needs human evaluation.

## Rust draft checks

The [GIFTZ draft validator](../app/src-tauri/crates/bean-models/src/draft.rs) accepts a single Rust function, either plain text or in one bare or Rust Markdown fence. It bounds input before parsing with `syn`. Limits are 2,048 ASCII bytes, 96 punctuation characters, 12 levels of nesting and eight arguments.

Each parameter and the return value must use a primitive integer, float or Boolean type. The body can use the parameters, numeric or Boolean literals, unary negation, arithmetic, bitwise and comparison operators, and conditional expressions with a complete alternative. A single return expression is also supported. Calls, method access, mutation, attributes, imports, macros, generic types, unsafe blocks, foreign functions, comments and extra declarations are rejected.

The validator checks syntax and structure only. A draft can still contain a type mismatch, overflow, division by zero or a logic error. Keep it isolated as source for review. A successful parse grants no permission to build or launch a native executable.

### Checking a saved draft

In **Saved projects**, choose **Load projects**, select the Rust function and choose **Verify and open**. The app reads the selected project again before each check. A changed manifest, unexpected build configuration, missing file or checksum mismatch prevents evaluation. Both source and manifest stay in place.

For functions supported by the [expression interpreter](../app/src-tauri/crates/bean-models/src/draft/sandbox.rs), **Test one example** shows the ordered argument types and result type. Enter comma-separated decimal signed 32-bit integers or lowercase booleans and an expected result. For a square function, try `-7` and expect `49`. The result includes the actual value even if it differs. Overflow, invalid shifts and division by zero report an error. Other valid draft types, such as floats, remain available for review and export.

Only the bounded expression tree is evaluated. The interpreter checks both branches for compatible types and respects short-circuit operators. Its input language has no filesystem, network, call, allocation, mutation or loop primitives. No compiler, Cargo process or native draft binary runs. Passing an example makes no claim about arbitrary inputs or compiler acceptance.

## Reproduce the checks

From the repository root after configuring the paths and caching Rust dependencies, run the following.

```powershell
Set-Location app\src-tauri
cargo test --offline --locked -p bean-models
cargo clippy --offline --locked -p bean-models --all-targets -- -D warnings
cargo test --offline --locked -p bean-models -- --ignored --test-threads=1 --nocapture
$env:BEAN_WHISPER_MODEL = Join-Path $assets '.models\ggml-large-v3-turbo-q5_0.bin'
cargo test --offline --locked -p bean-models --test installed -- --ignored --test-threads=1 --nocapture multilingual_synthetic_speech
```

The ordinary model suite leaves six installed checks visibly ignored. The explicit suite creates temporary outputs, checks the complete streamed answer, cancels a running model, validates both image modes and companion metadata, verifies the MP4 by decoding it, counts OBJ faces and exercises speech and phoneme timing with synthetic fixtures. No microphone or external API is required.


## Windows acceptance observations

With the pinned compact profile, RIISHE returned 4 and GIFTZ streamed a fenced Rust square function. The validator extracted the source and accepted its syntax. The test did not execute the draft. A separate turn stopped during real text generation. Format instructions can fail on the small model. In an earlier run RIISHE returned “Four.” after being asked for a digit. The arithmetic check now accepts either representation and compares the stream with the final output.

The eight-step LAXII fixture generated a 512 × 512 PNG of 394,217 bytes. Luminance averaged 89.86 with a standard deviation of 49.29 on a 0–255 scale. An FFmpeg round trip decoded all 72 frames and the relief had 4,096 vertices and 7,938 triangles. Contrast measures pixel variation only. A person still needs to judge likeness and quality.

In the ten-step guidance check, green and red synthetic silhouettes used identical text and seed. Mean green minus red in the central 72 × 72 pixels of the two 256 × 256 results was +168.1 and −98.0 respectively. The source digests matched the corresponding sidecars and the output folder contained only the two generated PNGs and two manifests. This checks basic color guidance on simple fixtures. It does not measure face or character identity preservation.

The speech fixture synthesizes one short greeting per language through eSpeak NG and resamples to 16 kHz. Whisper is given the language. The scorer lowercases whitespace-separated words, trims edge punctuation and counts insertions, substitutions and deletions. Insertions can make the edit count exceed the reference length. A passing transport check means the recognizer returned readable text. These results show why transcripts must be reviewed.

| Forced language | Reference words | Tiny word edits | Turbo Q5 word edits |
| --- | ---: | ---: | ---: |
| English | 5 | 0 | 0 |
| Tamil | 5 | 5 | 5 |
| Hindi | 5 | 5 | 4 |
| Malayalam | 4 | 8 | 4 |
| Telugu | 6 | 7 | 6 |
| Kannada | 4 | 4 | 4 |

Non-English output was often transliterated or substantially wrong. Neither profile has been validated against human speech. These data cover just the synthetic waveform for each sentence. They cannot establish accuracy with live microphones, accents, background noise, mixed languages or auto-detection.
