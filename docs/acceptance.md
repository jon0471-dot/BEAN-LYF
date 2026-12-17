# Windows acceptance evidence

The December 17, 2026 integration run discovered **57 tests**. **56 passed** in 149.210 seconds and the opt-in microphone test was skipped. The [test log](acceptance-windows.txt) records the individual outcomes. Separate native Godot checks passed for live rigging, GLB reimport and the transparent floating window.

This build was exercised on Windows x64 with Python 3.12, Godot 4.7.2 (ed1daf0bf) and an NVIDIA RTX A4000. Model-backed tests used local weights and real subprocesses. The UI test runs the Godot application against a disposable library. It uses the dummy audio driver to exercise playback without audible output. No owner application, microphone or production project is required by the default tests.

“Verified” describes the specific behavior in the evidence column. It does not establish fidelity for arbitrary prompts or environments.

| # | Requested check | Observed evidence and remaining limits |
| --- | --- | --- |
| 1 | Text-only creation | Pip went from a text description to a Qwen design, diffusion concept, rendered rig, WAV and a saved second revision. See the [export](../examples/Pip/). |
| 2 | Photograph-assisted creation | The live test used the [CC0 cat photograph](references.md), checked normalized input, output hashes, palette, and image dimensions. No human resemblance score was measured. |
| 3 | Assemble a 3D lifeform | Godot built joints, materials and facial morphs. Export and reimport preserved the idle clip, named nodes and mirrored attachments. |
| 4 | Identity across sessions | Two private worker processes and a restart retained approval, history and identity. A voice-only revision kept previous model and portrait bytes unchanged. |
| 5 | Facial expressions and lip movement | Godot tests checked joint motion, eye counts, changing mouth morphs, speech amplitude and multiple anatomies. This is amplitude-driven jaw motion. Phoneme alignment has not been implemented. |
| 6 | Voice consistency | A restored profile produced the same English WAV bytes. Different emotional prosody changed timing while preserving the voice variant. |
| 7 | Speech in six languages | English, Tamil, Hindi, Malayalam, Telugu and Kannada synthesis produced non-silent WAVs. Whisper Tiny reproduced none of the six longer synthetic commands exactly. Turbo reproduced one. Live multilingual microphone accuracy is unverified. |
| 8 | Language switching | Script detection, mixed-script synthesis, language selection and text handoff were tested. Fluid real-time mixed-language conversation is unverified. |
| 9 | Voice-operated Windows apps | Three independent English Flite utterances mapped to Calculator, Notepad and Paint through Whisper and the parser. Desktop tests used a separate private native window. A microphone-to-owner-app run remains unverified. |
| 10 | LAXII | Stable Diffusion produced nonblank text-to-image and image-conditioned 512 × 512 PNGs. Visual review is required. |
| 11 | JAZMII | Real 3D frame rendering, changing frames, H.264 encoding, AAC narration, duration and decoding were checked. The sample has 120 frames at 24 fps. General video synthesis and editing are outside this implementation. |
| 12 | NIIKI | A prompt produced a four-mesh lighthouse. A separate lantern export verified reflected parts, a single object root and no hidden character geometry. Freeform models are limited to solid assemblies. |
| 13 | GIFTZ | Qwen wrote a Python square function. The restricted interpreter ran model assertions and independent checks on 7 and 0. General Python is never executed. A separate test generated an offline single-page website. |
| 14 | GANZII | Speech WAVs and identity-specific chimes were generated and checked for duration, variation and usable amplitudes. |
| 15 | Coordinated workflow | Creation, project generation, checked model and image output, voice synthesis, narration, video and checked local export ran against the same approved identity. |
| 16 | Interruption and correction | After a real frame from a 30-second render appeared, a redirect cancelled the render and queued message. Only the replacement reached memory. A second video succeeded. |
| 17 | Failure handling | Invalid media, corrupt GLBs, stale grants, failed assertions, interrupted renders, altered project files and damaged versions were rejected. |
| 18 | Close without losing changes | The shared native close path left a dirty private editor and its contents intact, sending zero close messages. It sent one normal close to a clean test window. Third-party save prompts remain unverified. |
| 19 | Offline behavior | Creation, inference, rig animation, SQLite, TTS, recognition, rendering and native tests used installed local resources. Setup downloads tools and models. No separate physical network-disconnection or low-spec hardware benchmark was performed. |
| 20 | Permissions and override | Default deny, application scope, stale grants, lease expiry, stop signals, tool-free automatic conversation, reference privacy and link rejection were tested. Physical overrides during a live owner-app session remain unverified. |

## Reproduce the checks

Run in the project directory with a Windows graphics session and the full setup installed.

```powershell
.\Setup.ps1 -Check
$env:BEAN_FULL_TESTS = '1'
.\.venv\Scripts\python.exe -X utf8 -m unittest discover -v -s tests
& '.\.tools\Godot_v4.7.2-stable_win64_console.exe' --headless --path godot --script res://rig_test.gd
& '.\.tools\Godot_v4.7.2-stable_win64_console.exe' --path godot --script res://floating_test.gd --audio-driver Dummy
```

The test suite skips physical microphone capture by default. It also reports skipped tests when the Windows account cannot create temporary filesystem links. Live test flags, recognition measurements and opt-in microphone instructions are in the [voice guide](voice.md). Use the [desktop guide](desktop.md) for a separate trial in a disposable Windows session.

To inspect the exported files, run this command in the project root.

```powershell
.\.venv\Scripts\python.exe -c "from pathlib import Path; from bean.export import verify_bundle; print(verify_bundle(Path('examples/Pip').resolve()))"
```
