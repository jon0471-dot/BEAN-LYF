# M5.1 — RIISHE local chat and llama.cpp adapter

## Scope and evidence boundary

M5.1 extends the existing `bean_ai/` platform: it adds bounded GGUF identity checks, a managed `llama-server` process, streamed text chat, RIISHE multi-turn orchestration, and per-call consent for local conversation-history reads/writes. It does not replace the M5 Godot integration or add GIFTZ/other specialist integrations. There is no hosted inference, Ollama dependency, model download, bundled weight, or automatic fallback.

**Adapter status is not inference evidence.** Python tests exercise validation and protocol behavior with synthetic fixtures/fakes. They do not prove that a Qwen GGUF was converted correctly, that a GPU/CUDA build runs, that Windows is ready, or that a real model can answer prompts. No model weights have been downloaded and no neural inference has been run for M5.1. The current machine has not been established as suitable for the candidate.

## Pinned llama.cpp interface

The adapter targets upstream `ggml-org/llama.cpp` source commit [`9fcc40d3d4c42d8187e567243f840899985929e0`](https://github.com/ggml-org/llama.cpp/commit/9fcc40d3d4c42d8187e567243f840899985929e0), reported by that checkout as `b12854`. The adapter checks `llama-server --version` for both the build identifier and the pinned commit prefix before launch; another version is refused. This is a source/API pin, not a prebuilt or tested binary. Rebuilds made from shallow checkouts or altered source may have a different build number and are intentionally rejected.

The implementation was checked against that exact source checkout for these interfaces and options:

- `--host 127.0.0.1 --port 0` (ephemeral single listener), `--ctx-size`, `--parallel 1`, `--alias`, `--no-webui`, `--device`, and `--n-gpu-layers`;
- `GET /health`, `GET /props`, `POST /v1/chat/completions/input_tokens`, and streaming `POST /v1/chat/completions`;
- `/props` fields `model_path`, `model_alias`, and `default_generation_settings.n_ctx`;
- CUDA inventory from `--list-devices` and its `CUDA<n>` device labels.

The server is launched with an IPv4 loopback bind only. The client connects only to `127.0.0.1`, verifies the reported model path, alias, and context, counts input tokens before generation, refuses context overflow instead of silently truncating history, and stops the server on cancellation, timeout, malformed output, or a disconnected stream. The adapter has no endpoint configuration or download path. A local process is not an OS sandbox; use a trusted llama.cpp executable and keep the machine's loopback network trusted.

## Candidate model and provenance

The candidate is the official [`Qwen/Qwen3.5-9B`](https://huggingface.co/Qwen/Qwen3.5-9B) repository, pinned for provenance review to [revision `c202236235762e1c871ad0ccb60c8ee5ba337b9a`](https://huggingface.co/Qwen/Qwen3.5-9B/tree/c202236235762e1c871ad0ccb60c8ee5ba337b9a) (repository metadata observed 2026-11-29). The model card identifies Apache-2.0, 9B language-model parameters, a vision encoder, and native 262,144-token context. The official Qwen repository distributes Transformers-format artifacts, **not the GGUF file this adapter loads**. The pinned llama.cpp tree references `ggml-org/Qwen3.5-9B-GGUF` as an example conversion, but its files, exact revision, license, and checksums have not been independently verified in this implementation; this code does not download, select, or endorse that conversion. Before local use, verify the conversion publisher, exact conversion revision, license/redistribution terms, full-file SHA-256, tokenizer/template behavior, and GGUF metadata; populate all manifest provenance fields from evidence. Do not substitute a filename or model card for a checksum.

Upstream llama.cpp at the pinned source has `qwen35` and `qwen35moe` architecture dispatch. That is source-level support evidence only; it does not prove that a specific conversion is compatible. The current adapter accepts text chat only and does not ingest the model's vision modality. It deliberately reports no multimodal capability.

A `*.bean-model.json` file must be placed beside the operator-managed model file under one of the explicit `--model-dir` roots. Required manifest values include the actual file checksum, `architecture` and `quantization` matching the GGUF header, `runtime: "llama.cpp-server"`, `capabilities: ["RIISHE"]`, publisher, license, source, upstream model/revision, conversion source/revision, a positive measured minimum RAM, and a non-zero measured minimum VRAM only when CUDA mode is selected. Do not invent memory requirements: estimate/measure them for the exact quantization, context, and target hardware. CPU mode requires `minimum_vram_bytes: 0`.

## Building on Windows (operator-managed)

These are installation instructions, **not a Windows test result**. Use a clean PowerShell session and install Python 3.11+, Git, CMake, and Visual Studio 2022 C++ build tools. From the repository root, install the Python package into an isolated environment:

```powershell
$venvPath = Join-Path $env:LOCALAPPDATA 'BEAN-LYF\python'
py -3.11 -m venv $venvPath
& (Join-Path $venvPath 'Scripts\Activate.ps1')
python -m pip install .
bean-ai --help
```

Clone and build llama.cpp from an external tools directory, not inside the BEAN LYF checkout:

```powershell
$toolsPath = Join-Path $env:USERPROFILE 'tools'
New-Item -ItemType Directory -Force $toolsPath | Out-Null
Set-Location $toolsPath
```

For CUDA mode, also install a supported NVIDIA driver and CUDA Toolkit compatible with the chosen compiler and llama.cpp source; confirm the driver/CUDA inventory with `bean-ai hardware`. Start with a CPU build if CUDA setup is not already validated.

```powershell
git clone https://github.com/ggml-org/llama.cpp.git
Set-Location llama.cpp
git checkout 9fcc40d3d4c42d8187e567243f840899985929e0
cmake -S . -B build -DGGML_CUDA=OFF -DCMAKE_BUILD_TYPE=Release
cmake --build build --config Release --target llama-server --parallel
```

For a CUDA build, configure a separate build directory with `-DGGML_CUDA=ON` and a correctly installed CUDA Toolkit, then build the same target. Do not assume that a CPU binary can use CUDA or that GPU offload succeeds merely because a driver exists. Locate the resulting `llama-server.exe` in the build output and check it before configuring BEAN:

```powershell
.\build\bin\Release\llama-server.exe --version
.\build\bin\Release\llama-server.exe --list-devices
```

The actual executable path can vary with the selected CMake generator. Its version output must include build `b12854` and commit prefix `9fcc40d`; otherwise this adapter refuses it. `--list-devices` is relevant only for CUDA. Keep the executable and build artifacts outside the repository. Do not expose the server on a LAN address or run a second manually managed server for this adapter.

After independently obtaining and verifying an operator-approved GGUF and writing its manifest, a CPU chat invocation has this shape:

```powershell
bean-ai chat `
  --data-dir "$env:LOCALAPPDATA\BEAN-LYF\ai" `
  --model-dir "D:\BEAN-LYF-Models" `
  --llama-server "D:\tools\llama.cpp\build\bin\Release\llama-server.exe" `
  --device-mode cpu --context-size 8192 --gpu-layers 0 `
  --conversation-id "riishe-demo" `
  --prompt "Hello, RIISHE."
```

Each call is stateless unless `--persist-history` is explicitly supplied. That switch approves loading and saving the named conversation history for that call; it does not authorize filesystem tools or arbitrary model actions. The CLI writes streamed answer text to stdout and completion metadata to stderr. The library API (`LocalAIPlatform.stream_chat`) supports the same consent flag and per-turn generation controls. To erase persisted history, use the local memory store's conversation deletion API; deleting the application data directory also deletes its database, but take care not to remove unrelated user data.

## Windows workflow scripts and acceptance run

The operator workflows are in `tools/windows/riishe/`; they deliberately refuse to overwrite source/model directories and put runtime logs, transcripts, metadata, and reports under `%LOCALAPPDATA%\BEAN-LYF\verification` (model weights remain outside Git):

1. In a normal PowerShell session, run `Preflight.ps1` and review CPU, total/available RAM, each NVIDIA GPU's total/free VRAM and driver, reported CUDA compatibility, and model-volume free space. It also writes a timestamped JSON snapshot. `-RequireCuda` fails closed if CUDA inventory is incomplete.
2. In an x64 Visual Studio Developer PowerShell, run `Build-Runtime.ps1 -Mode CUDA` (or `CPU` only for a separately identified CPU validation). It clones full upstream history, checks out the exact commit, checks the full-history revision count, builds `llama-server.exe`, and records its identity. `Verify-Runtime.ps1` independently checks the pinned version and, for CUDA, device visibility. These checks do not prove model compatibility or inference.
3. Run `Resolve-Model.ps1`, manually review the saved immutable model-card evidence/license, and record the exact 40-character candidate revision. Only then run `Install-Model.ps1` with that revision, operator-measured RAM/VRAM thresholds, and `-AcceptThirdPartyLicense`. The script independently rechecks the candidate/base/converter metadata, expected file size and SHA-256, then inspects GGUF architecture, quantization, context, vocabulary size, tokenizer model/pre-tokenizer, BOS/EOS IDs, and a hash/size for the embedded chat template before creating the manifest. No alternate model or quantization is selected.
4. Run `Validate-Model.ps1`, then perform an interactive real turn with `Run-Riishe.ps1`. It runs `bean-ai chat` (not a direct HTTP/curl probe), records the human-readable transcript and unique raw server log, and relies on the BEAN LYF backend's per-turn orderly shutdown. `Cancel-Riishe.ps1` delegates to `cancel_chat.py`, which sends CTRL+BREAK only after observing actual streamed stdout; it records exit and transcript evidence and never force-kills the CLI.
5. With all dependencies installed, close other local GPU workloads, manually disconnect external networking, and run `Test-Riishe-E2E.ps1 ... -ConfirmNetworkDisconnected`. This performs real BEAN LYF RIISHE model turns, verifies no history rows were saved without consent, verifies contextual recall with explicit history consent, enforces the requested CUDA layer-offload evidence, checks the controlled timeout, cancellation and model-process shutdown, and writes a JSON transcript/performance/resource record. Every turn starts and closes its own server; do not accept the report if process checks, token-rate/resource fields, hash, or completion metadata are missing. The switch is an operator attestation, not an OS-level network-isolation measurement.

Example (replace paths and layer count only after reviewing preflight/model measurements):

```powershell
.\tools\windows\riishe\Preflight.ps1 -RequireCuda
.\tools\windows\riishe\Build-Runtime.ps1 -Mode CUDA
.\tools\windows\riishe\Resolve-Model.ps1
# Review the saved lock/card, then copy its exact full conversion_revision.
$Revision = Read-Host 'Reviewed 40-character GGUF repository revision'
$RamBytes = [long](Read-Host 'Measured required system RAM in bytes')
$VramBytes = [long](Read-Host 'Measured required GPU VRAM in bytes')
$GpuLayers = [int](Read-Host 'Explicit GPU layer offload count from resource measurements')
$DeviceIndex = [int](Read-Host 'NVIDIA device index selected from preflight')
.\tools\windows\riishe\Install-Model.ps1 -RepositoryRevision $Revision `
  -MinimumRamBytes $RamBytes -MinimumVramBytes $VramBytes -AcceptThirdPartyLicense
.\tools\windows\riishe\Test-Riishe-E2E.ps1 `
  -Executable "$env:LOCALAPPDATA\BEAN-LYF\runtime-source\llama.cpp-b12854\build\bin\Release\llama-server.exe" `
  -ModelDirectory "$env:LOCALAPPDATA\BEAN-LYF\models\riishe-qwen35-9b-q4km" `
  -GpuLayers $GpuLayers -DeviceIndex $DeviceIndex -ConfirmNetworkDisconnected
```

The quoted revision and numeric values are operator inputs, not defaults to copy from this documentation. Review the immutable candidate lock and every log/report locally, then provide those artifacts to the maintainer without sending the model weights. A successful script is still subject to review of the evidence itself.

## Tests and remaining gates

The synthetic tests cover GGUF header bounds and identity checks, chat request validation, consent-gated history, SSE parsing, fail-closed configuration, runtime log capture, and Windows shutdown signal behavior using a fake process. A passing test suite is an **adapter check only**. Before describing a real installation as operational, record the exact GGUF hash and provenance, run the pinned binary against it on the intended Windows hardware, capture startup/device/context and resource measurements, complete a real RIISHE prompt, and preserve logs without including model weights. Windows install/build, CUDA placement, model conversion, quality, and actual neural inference remain unverified until those steps are performed.
