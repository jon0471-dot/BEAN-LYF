# Windows setup

Use a 64-bit Windows PowerShell 5.1 or PowerShell 7 session in the project directory. Use x64 Python 3.12 with `venv` and `pip`, and make `python.exe` and `curl.exe` available on PATH. Setup creates a project-local environment. It leaves Windows settings and system-wide packages alone.

## Verify an existing installation offline

```powershell
.\Setup.ps1 -Check
```

This mode imports the pinned Python packages, verifies model and tool hashes, compares extracted files against the cached archives and checks the external prerequisites. It runs FFmpeg's local filter inventory. There are no downloads, package changes, model loads, microphone reads or desktop actions. A failed check reports the affected components and ends with a nonzero exit status.

## Install in a new checkout

For the full experience, put `ffmpeg.exe`, `ffprobe.exe` and `llama-completion.exe` on PATH first. FFmpeg needs the Whisper audio filter. The desktop adapter also needs the Windows x64 .NET Framework 4.x compiler and UI Automation assemblies. Setup checks these external prerequisites without installing them.

```powershell
.\Setup.ps1
.\Setup.ps1 -Check
```

The first run downloads roughly 3.5 GB plus Python wheels. Allow at least 5 GB of free disk space, with more room for generated projects. The two larger model downloads are the Qwen language model and the Stable Diffusion checkpoint. Model performance depends on the host's memory and graphics hardware.

For a smaller installation with the engine, Python packages and local speech synthesis, use the core option. It skips external tools and all inference model downloads. Model-based tasks, audio transcription and video encoding need their respective dependencies.

```powershell
.\Setup.ps1 -CoreOnly
.\Setup.ps1 -CoreOnly -Check
```

## Project-local files

| Location | Contents |
| --- | --- |
| `.venv` | Python environment using the versions in [requirements.txt](../requirements.txt) |
| `.tools/Godot.zip` and `.tools` | [Godot 4.7.2 for Windows x64](https://github.com/godotengine/godot-builds/releases/tag/4.7.2-stable) and its console executable |
| `.tools/sd.zip` and `.tools/sd` | [stable-diffusion.cpp Vulkan build](https://github.com/leejet/stable-diffusion.cpp/releases/tag/master-1254-25168e5), CLI, libraries and notices |
| `.models/qwen.gguf` | [Qwen2.5 1.5B Instruct Q4_K_M](https://huggingface.co/Qwen/Qwen2.5-1.5B-Instruct-GGUF/tree/91cad51170dc346986eccefdc2dd33a9da36ead9) |
| `.models/sd15.safetensors` | [Stable Diffusion 1.5 FP16 checkpoint](https://huggingface.co/Comfy-Org/stable-diffusion-1.5/tree/9cfd069101959ca3828bf9c04a4419870832b74f) |
| `.models/ggml-tiny.bin` | [Multilingual Whisper Tiny](https://huggingface.co/ggerganov/whisper.cpp) using the [voice installer](../bean/voice_support/install_whisper.py) |

Keep both cached ZIP files for offline verification. Setup pins the Godot archive with SHA-512 and the other archives and models with SHA-256. Existing files with unexpected hashes stop installation of that component. Preserve the unexpected file separately before retrying. The checker verifies the default project files, even if a runtime environment variable points elsewhere.

## Functional checks

Successful setup establishes dependency availability. To exercise the private Windows edit control and the restricted code interpreter separately, run the following command.

```powershell
.\.venv\Scripts\python.exe -m unittest -v tests.test_desktop tests.test_codecheck
```

See [desktop controls](desktop.md) and [code validation](codecheck.md) for coverage and limitations.
