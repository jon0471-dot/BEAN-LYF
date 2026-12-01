# M5.1 — RIISHE local chat and llama.cpp adapter

> This document is the separate M5.1-F exact-lock local acceptance. The optional hosted OVHcloud provider does not satisfy this gate; see [`M5_1_G_PROVIDER_PRIVACY.md`](M5_1_G_PROVIDER_PRIVACY.md) for provider configuration, consent, privacy scope, and simulated/live acceptance distinctions.

## Scope and evidence boundary

M5.1-F extends the existing `bean_ai/` platform: it adds bounded GGUF identity checks, a managed `llama-server` process, streamed text chat, RIISHE multi-turn orchestration, and per-call consent for local conversation-history reads/writes. It does not replace the M5 Godot integration or add GIFTZ/other specialist integrations. This exact-lock local inference path has no hosted inference, Ollama dependency, model download in the Python backend, bundled weight, or automatic fallback; the separate optional M5.1-G OVHcloud provider is a distinct explicit route, documented separately. The Windows operator workflow downloads only the fixed immutable local model lock.

**Adapter status is not inference evidence.** Python tests exercise validation and protocol behavior with synthetic fixtures/fakes. They do not prove that a Qwen GGUF was converted correctly, that a GPU/CUDA build runs, that Windows is ready, or that a real model can answer prompts. No model weights have been downloaded and no neural inference has been run for M5.1. The current machine has not been established as suitable for the candidate.

## Pinned llama.cpp interface

The adapter targets upstream `ggml-org/llama.cpp` source commit [`9fcc40d3d4c42d8187e567243f840899985929e0`](https://github.com/ggml-org/llama.cpp/commit/9fcc40d3d4c42d8187e567243f840899985929e0), reported by that checkout as `b12854`. The adapter accepts upstream's `--version` representation (`build 12854`) and requires the pinned commit prefix before launch; `/props` must report the build identity as `b12854-<commit>`. The binary SHA-256 is measured at first verification, emitted in successful runtime metadata, and rechecked before any later server restart in the same platform lifetime. Another version or a changed executable is refused. The Windows build script records the full source commit/tree, executable path, version and binary SHA; the verify script compares against that build record when present. Rebuilds made from shallow checkouts or altered source may have a different build number and are intentionally rejected.

The implementation was checked against that exact source checkout for these interfaces and options:

- `--host 127.0.0.1 --port 0` (ephemeral single listener), `--ctx-size`, `--parallel 1`, `--alias`, `--no-webui`, `--device`, and `--n-gpu-layers`;
- `GET /health`, `GET /props`, `POST /v1/chat/completions/input_tokens`, and streaming `POST /v1/chat/completions`;
- `/props` fields `model_path`, `model_alias`, and `default_generation_settings.n_ctx`;
- CUDA inventory from `--list-devices` and its `CUDA<n>` device labels.

The server is launched with an IPv4 loopback bind only. The client connects only to `127.0.0.1`, verifies the reported model path, alias, and context, counts input tokens before generation, refuses context overflow instead of silently truncating history, and stops the server on cancellation, timeout, malformed output, or a disconnected stream. The adapter has no endpoint configuration or download path. A local process is not an OS sandbox; use a trusted llama.cpp executable and keep the machine's loopback network trusted.

## Candidate model and provenance

The locked model artifact is the third-party [`SoAIHQ/Qwen3.5-9B-GGUF`](https://huggingface.co/SoAIHQ/Qwen3.5-9B-GGUF) repository at immutable revision [`5032137e231885dbd88e43b118c87b804b461a61`](https://huggingface.co/SoAIHQ/Qwen3.5-9B-GGUF/tree/5032137e231885dbd88e43b118c87b804b461a61), file `Qwen3.5-9B-Q4_K_M.gguf`, displayed size 5.78 GB, expected SHA-256 `ef6f244d63abcba4f8d30b7cbd9369e9e798fc33cf21109889373f59af329c93`. The Windows resolver queries only this immutable revision and records the exact LFS byte count; installation checks that byte count, the 5.78 GB decimal display, and the full digest before GGUF parsing.

The original model is [`Qwen/Qwen3.5-9B`](https://huggingface.co/Qwen/Qwen3.5-9B/tree/c202236235762e1c871ad0ccb60c8ee5ba337b9a) at revision `c202236235762e1c871ad0ccb60c8ee5ba337b9a`, declared Apache-2.0. Conversion provenance is `ggml-org/llama.cpp` commit `7fe450e19305b828c199d602c23a8337aaa1f03b`. SoAIHQ is recorded as the third-party GGUF conversion publisher, **not** as the original model creator; the local manifest separately records original publisher Qwen, original revision/license, converter repository/commit, and conversion repository revision/license.

Before the file is placed in its external model directory, the bounded GGUF reader checks architecture `qwen35`, quantization `Q4_K_M`, context, tokenizer model and pre-tokenizer, token vocabulary size, BOS/EOS IDs against vocabulary bounds, and presence/hash/size of the embedded chat template. This checks structural identity, not template semantic quality. The fixed llama.cpp source has Qwen3.5 architecture registration and recurrent gated-delta-net code, documented separately in [`M5_1_C_LLAMA_CPP_SOURCE_AUDIT.md`](M5_1_C_LLAMA_CPP_SOURCE_AUDIT.md). Those are source-level facts only and do not prove that this specific conversion loads or that a binary can infer with it. The adapter remains text-only and does not ingest the model's vision modality.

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

Use the committed build recipe from the repository root; it clones full upstream history into the external LocalAppData runtime-source directory, verifies the exact commit, source-tree hash, build count, and Qwen3.5 source evidence, then builds the server in Release mode. `GGML_NATIVE=OFF` avoids silently specializing the CPU build to the build host. The JSON record captures the CMake flags, job count, CMake version, source identity, and executable SHA-256. This makes the source/configuration reproducible; MSVC, CMake, Windows SDK and (for CUDA) CUDA Toolkit versions still depend on the operator's installed toolchain, so do not claim bit-for-bit reproducible binaries.

```powershell
.\tools\windows\riishe\Preflight.ps1
.\tools\windows\riishe\Build-Runtime.ps1 -Mode CPU -BuildJobs 4
```

CPU is the default and has no automatic CUDA fallback. For optional CUDA, install a supported NVIDIA driver and CUDA Toolkit compatible with the chosen compiler/source, run `Preflight.ps1 -RequireCuda`, then explicitly build `-Mode CUDA`. That build refuses missing or incompatible preflight evidence and checks `--list-devices`; compilation and device enumeration alone do **not** prove inference or real GPU execution.

Package the runtime to a new external directory (the destination must not already exist). The package contains the executable and adjacent DLL dependencies, individual SHA-256/byte counts, pinned build configuration, and a package manifest. Its isolated `--version` check exercises OS dynamic-library loading; CUDA packaging also runs `--list-devices` against the packaged copy. The package test rehashes every file and rejects missing or unrecorded files. CUDA DLL availability is still checked on the target machine; the successful genuine CUDA turn must report positive layer offload before claiming CUDA execution.

```powershell
$sourceExe = Join-Path $env:LOCALAPPDATA 'BEAN-LYF\runtime-source\llama.cpp-b12854\build\bin\Release\llama-server.exe'
$package = Join-Path $env:LOCALAPPDATA 'BEAN-LYF\runtime-packages\llama-cpp-b12854-cpu'
.\tools\windows\riishe\Package-Runtime.ps1 -Executable $sourceExe -Destination $package -Mode CPU
.\tools\windows\riishe\Test-RuntimePackage.ps1 -PackageDirectory $package -Mode CPU
```

Use separate, clearly named package destinations for CPU and CUDA. Never reuse or overwrite an existing package directory. The build and package scripts do not download model weights. Keep all external source, build, package, and model files outside the Git checkout; do not expose llama-server on a LAN address.
The actual executable path can vary with the selected CMake generator. Upstream `--version` prints `build 12854` and commit `9fcc40d...` (the matching build identity is `b12854-9fcc40d...` in `/props`); both forms are checked against the pin. A different build number or source commit is refused. `--list-devices` is relevant only for CUDA. Keep the executable and build artifacts outside the repository. Do not expose the server on a LAN address or run a second manually managed server for this adapter.

After independently obtaining and verifying an operator-approved GGUF and writing its manifest, a CPU chat invocation has this shape:

```powershell
bean-ai chat `
  --data-dir "$env:LOCALAPPDATA\BEAN-LYF\ai" `
  --model-dir "D:\BEAN-LYF-Models" `
  --llama-server "D:\tools\llama.cpp\build\bin\Release\llama-server.exe" `
  --device-mode cpu --context-size 4096 --gpu-layers 0 `
  --conversation-id "riishe-demo" `
  --prompt "Hello, RIISHE."
```

Each call is stateless unless `--persist-history` is explicitly supplied. That switch approves loading and saving the named conversation history for that call; it does not authorize filesystem tools or arbitrary model actions. The CLI writes streamed answer text to stdout and completion metadata to stderr. The library API (`LocalAIPlatform.stream_chat`) supports the same consent flag and per-turn generation controls. To erase persisted history, use the local memory store's conversation deletion API; deleting the application data directory also deletes its database, but take care not to remove unrelated user data.

## Windows workflow scripts and acceptance run

The operator workflows are in `tools/windows/riishe/`; they deliberately refuse to overwrite source/model directories and put runtime logs, transcripts, metadata, and reports under `%LOCALAPPDATA%\BEAN-LYF\verification` (model weights remain outside Git):

1. In a normal PowerShell session, run `Preflight.ps1` and review CPU, total/available RAM, each NVIDIA GPU's total/free VRAM and driver, driver-reported CUDA compatibility, `nvcc` Toolkit version, and model-volume free space. It also writes a timestamped JSON snapshot. `-RequireCuda` fails closed if the GPU/driver/toolkit inventory is incomplete or the Toolkit version exceeds the driver's reported CUDA compatibility level.
2. In an x64 Visual Studio Developer PowerShell, run `Build-Runtime.ps1 -Mode CPU` first (CUDA is optional and explicitly selected). It clones full upstream history, checks out the exact source/tree/build-count, records a fixed CMake configuration, and builds `llama-server.exe`; `Package-Runtime.ps1` creates a new external package containing the executable and adjacent DLLs, with per-file SHA-256 inventory. `Test-RuntimePackage.ps1` checks package contents, hash integrity, pinned version and dependency loading; for CUDA it also checks the selected device is exposed. These checks do not prove model compatibility or inference. Compiler/SDK/CUDA Toolkit versions are recorded as environment, not pinned to an identical binary output.
3. Run `Resolve-Model.ps1`, review its saved immutable lock and model-card evidence/license, and confirm the fixed revision `5032137e231885dbd88e43b118c87b804b461a61`. Then run `Install-Model.ps1 -RepositoryRevision 5032137e231885dbd88e43b118c87b804b461a61` with operator-measured RAM/VRAM thresholds and `-AcceptThirdPartyLicense`. The script refuses any other revision, rechecks the original model/converter metadata and exact LFS size plus the 5.78 GB display and SHA-256, then inspects GGUF architecture, quantization, context, vocabulary size, tokenizer model/pre-tokenizer, BOS/EOS IDs, and a hash/size for the embedded chat template before creating the manifest. No alternate model or quantization is selected. Failed downloads remove their temporary file; an existing final model directory is never overwritten.
4. Run `Validate-Model.ps1`, then perform an interactive real turn with `Run-Riishe.ps1`. It runs `bean-ai chat` through RIISHE orchestration (not a direct HTTP/curl probe), records the human-readable transcript and unique raw server log, and relies on the BEAN LYF backend's per-turn orderly shutdown. `Cancel-Riishe.ps1` delegates to `cancel_chat.py`, which sends CTRL+BREAK only after observing actual streamed stdout; it records exit and transcript evidence and never force-kills the CLI.
5. After the exact model and a matching CPU/CUDA runtime package are already installed, run the staged one-command acceptance harness below on a **personal development machine only** (never the office PC). It does not build, install, resolve, or download either artifact. It repeats preflight, exact model SHA/GGUF validation, package/dependency verification, conservative current-resource checks, and the real RIISHE two-turn/contextual, consent, timeout, cancellation, and shutdown checks; a timestamped JSON summary links each stage's evidence.

One-command CPU acceptance (after the explicit model install and CPU runtime packaging steps, run this from the repository root after manually disconnecting external networking):

```powershell
.\tools\windows\riishe\Accept-Riishe.ps1 `
  -PackageDirectory "$env:LOCALAPPDATA\BEAN-LYF\runtime-packages\llama-cpp-b12854-cpu" `
  -ModelDirectory "$env:LOCALAPPDATA\BEAN-LYF\models\riishe-qwen35-9b-q4km" `
  -DeviceMode CPU -GpuLayers 0 -ConfirmNetworkDisconnected
```

For CUDA, explicitly use `-DeviceMode CUDA -GpuLayers <measured-positive-count> -DeviceIndex <preflight-index>` with the separately built and packaged CUDA runtime and an installed model manifest with measured positive VRAM requirements. The harness demands fresh compatible CUDA preflight and actual reported GPU-layer offload during every real turn. `-ConfirmNetworkDisconnected` is an operator attestation only; this script does not enforce isolation. A passing resource estimate does not guarantee the model will load or perform acceptably. Inspect the saved `riishe-acceptance-*.json`, linked detailed `riishe-e2e-*.json`, stdout/stderr, and raw llama-server logs. Only the real inference stage can establish a model-generated response; compile/version/device checks are not inference results.

`Install-Model.ps1` uses a stable staging destination under the external model root. `download_model.py` keeps incomplete bytes and a small sidecar bound to the immutable revision, file name, expected length, and SHA-256; it omits URL query strings from that sidecar. On retry it requests `Range` and, when available, `If-Range` using the origin ETag, verifies `206 Content-Range`, and appends only the missing bytes. If the server ignores Range it discards the staged bytes and restarts from byte zero. Invalid metadata, a changed validator, a size mismatch, or a bad final hash never creates the installed model or manifest. A valid file is atomically linked to the installer staging target only after full-file checks, then moved into a newly created model directory. An interrupted transfer is therefore resumable only when the source honors byte ranges; otherwise the transfer safely restarts. The model is never considered installed while it is partial.

For a CPU-only installation on hardware with sufficient measured available RAM, use the exact same locked GGUF and set `minimum_vram_bytes` to zero; do not lower the quantization or claim that the current machine fits it. From an x64 Developer PowerShell after `Preflight.ps1`:

```powershell
.\tools\windows\riishe\Build-Runtime.ps1 -Mode CPU
$sourceExe = "$env:LOCALAPPDATA\BEAN-LYF\runtime-source\llama.cpp-b12854\build\bin\Release\llama-server.exe"
$package = "$env:LOCALAPPDATA\BEAN-LYF\runtime-packages\llama-cpp-b12854-cpu"
.\tools\windows\riishe\Package-Runtime.ps1 -Executable $sourceExe -Destination $package -Mode CPU
.\tools\windows\riishe\Test-RuntimePackage.ps1 -PackageDirectory $package -Mode CPU
.\tools\windows\riishe\Resolve-Model.ps1
$Revision = '5032137e231885dbd88e43b118c87b804b461a61'
$RamBytes = [long](Read-Host 'Measured minimum system RAM required for this exact model/context')
.\tools\windows\riishe\Install-Model.ps1 -RepositoryRevision $Revision `
  -MinimumRamBytes $RamBytes -MinimumVramBytes 0 -AcceptThirdPartyLicense
```

The `bean-ai infer`, `bean-ai chat`, `bean-ai serve`, and Python adapter defaults use a conservative 4096-token context; no advertised maximum context is allocated by default. You may choose a different context explicitly only after assessing memory for that target/model. Run `bean-ai chat --device-mode cpu --gpu-layers 0`; the backend refuses admission if current measured available RAM is below the manifest requirement. CPU mode may be slow and is not evidence that a particular machine can run the 9B model. The Windows E2E harness supports explicit CPU or CUDA; CUDA runs additionally require actual positive layer-offload evidence.

To connect the existing Godot page to genuine local inference, first install/validate the model and runtime as above. Start the independent service with the exact same model/runtime arguments and the connection file path displayed by the RIISHE page:

```powershell
bean-ai serve `
  --data-dir "$env:LOCALAPPDATA\BEAN-LYF\ai" `
  --model-dir "$env:LOCALAPPDATA\BEAN-LYF\models\riishe-qwen35-9b-q4km" `
  --llama-server "$env:LOCALAPPDATA\BEAN-LYF\runtime-packages\llama-cpp-b12854-cpu\llama-server.exe" `
  --device-mode cpu --context-size 4096 --gpu-layers 0 `
  --connection-file "<the user-data path shown by RIISHE Chat>"
```

Keep that service process running while using RIISHE Chat; the RPC server and inference child are bound to `127.0.0.1`, and Ctrl+C requests orderly service/runtime shutdown. The Godot status may say “configured but not yet verified” until a non-empty actual-model turn succeeds. Do not use the fake-provider integration fixture as proof of model readiness. For CUDA, set `--device-mode cuda`, an explicitly measured positive `--gpu-layers`, and the detected `--device-index`; no implicit CUDA-to-CPU fallback is attempted.
5. With all dependencies installed, close other local GPU workloads, manually disconnect external networking, and run `Test-Riishe-E2E.ps1 ... -ConfirmNetworkDisconnected`. This performs real BEAN LYF RIISHE model turns, verifies no history rows were saved without consent, verifies contextual recall with explicit history consent, in CUDA mode enforces the requested positive layer-offload evidence (CPU mode requires zero GPU layers), checks the controlled timeout, cancellation and model-process shutdown, and writes a JSON transcript/performance/resource record. Every turn starts and closes its own server; do not accept the report if process checks, token-rate/resource fields, hash, or completion metadata are missing. The switch is an operator attestation, not an OS-level network-isolation measurement.

### M5.1-D.1 launch and evidence capture

`Run-Riishe.ps1` resolves the installed `bean-ai` native executable, builds one explicit argument array, invokes it with PowerShell array splatting, and leaves native stdout/stderr attached to the terminal/transcript. Its default is explicit CUDA mode to preserve existing behavior; use `-DeviceMode CPU -GpuLayers 0` for a CPU build, or `-DeviceMode CUDA -GpuLayers <positive-measured-count>` for CUDA. The selected mode is also passed to `Verify-Runtime.ps1`; invalid layer/mode combinations fail before launch, without silent fallback. The transcript records `BEAN_AI_ARGUMENTS_JSON` (each argv item separately) and `BEAN_AI_NATIVE_EXIT_CODE`; nonzero CLI status remains in `$global:LASTEXITCODE` and raises a diagnostic rather than being hidden. Do not replace the argument array with a shell command string.

From the repository root, capture the exact PowerShell version and launch one real turn (replace paths and GPU layer count only after reviewing preflight/model measurements):

```powershell
$verification = Join-Path $env:LOCALAPPDATA 'BEAN-LYF\verification'
New-Item -ItemType Directory -Force $verification | Out-Null
$PSVersionTable | ConvertTo-Json -Depth 4 | Set-Content -Encoding UTF8 (Join-Path $verification 'powershell-version.json')
$Launch = @{
  Executable = "$env:LOCALAPPDATA\BEAN-LYF\runtime-packages\llama-cpp-b12854-cpu\llama-server.exe"
  ModelDirectory = "$env:LOCALAPPDATA\BEAN-LYF\models\riishe-qwen35-9b-q4km"
  Prompt = 'Explain how PowerShell preserves a prompt containing spaces.'
  ConversationId = 'riishe-launch-evidence'
  DeviceMode = 'CPU'
  GpuLayers = 0
  DeviceIndex = 0
  ContextSize = 4096
}
& .\tools\windows\riishe\Run-Riishe.ps1 @Launch
$NativeExitCode = $LASTEXITCODE
Write-Host "Captured native bean-ai exit code: $NativeExitCode"
```

The timestamped `riishe-*.log` transcript contains the argument-vector JSON, streamed model stdout, CLI stderr/completion metadata, native exit code, and script diagnostics. The `Test-Riishe-E2E.ps1` report separately links per-turn stdout/stderr, runtime logs, startup/shutdown checks, actual assistant text, cancellation/timeout outcomes, and measured performance fields. Preserve these local artifacts; review and redact private prompt/response content before sharing them.

To verify Windows argument boundaries and native exit-code behavior independently of model inference, run the Pester native stub suite; it writes each actual argv element as Base64 to a temporary record, including values containing spaces:

```powershell
Invoke-Pester .\tests\windows\Run-Riishe.NativeArgs.Tests.ps1 -Output Detailed
```

The committed Pester native-argument suite passed 6/6 in official Windows workflow run `46355656944`; this validates PowerShell argument boundaries against the test stub, not a real model invocation. Python static checks on non-Windows only verify the committed argument-vector definition and invocation; they do **not** prove Windows forwarded arguments to an actual model process.

Run the complete offline E2E command after installation and validation (the switch is only an operator attestation; it does not isolate the network):

```powershell
$E2E = @{
  Executable = "$env:LOCALAPPDATA\BEAN-LYF\runtime-packages\llama-cpp-b12854-cpu\llama-server.exe"
  ModelDirectory = "$env:LOCALAPPDATA\BEAN-LYF\models\riishe-qwen35-9b-q4km"
  DeviceMode = 'CPU'
  GpuLayers = 0
  DeviceIndex = 0
  ContextSize = 4096
  ConfirmNetworkDisconnected = $true
}
& .\tools\windows\riishe\Test-Riishe-E2E.ps1 @E2E
```

Example (replace paths and layer count only after reviewing preflight/model measurements):

```powershell
.\tools\windows\riishe\Preflight.ps1 -RequireCuda
.\tools\windows\riishe\Build-Runtime.ps1 -Mode CUDA
.\tools\windows\riishe\Resolve-Model.ps1
# Review the saved lock/card; install accepts only the fixed immutable revision.
$Revision = '5032137e231885dbd88e43b118c87b804b461a61'
$RamBytes = [long](Read-Host 'Measured required system RAM in bytes')
$VramBytes = [long](Read-Host 'Measured required GPU VRAM in bytes')
.\tools\windows\riishe\Install-Model.ps1 -RepositoryRevision $Revision `
  -MinimumRamBytes $RamBytes -MinimumVramBytes $VramBytes -AcceptThirdPartyLicense
# Then use the single launch command and complete E2E command in the evidence-capture section above.
```

The quoted revision and numeric values are operator inputs, not defaults to copy from this documentation. Review the immutable candidate lock and every log/report locally, then provide those artifacts to the maintainer without sending the model weights. A successful script is still subject to review of the evidence itself.

## Tests and remaining gates

The synthetic tests cover GGUF header bounds and identity checks, chat request validation, consent-gated history, SSE parsing, fail-closed configuration, runtime log capture, and Windows shutdown signal behavior using a fake process. A passing test suite is an **adapter check only**. Before describing a real installation as operational, record the exact GGUF hash and provenance, run the pinned binary against it on the intended Windows hardware, capture startup/device/context and resource measurements, complete a real RIISHE prompt, and preserve logs without including model weights. Windows install/build, CUDA placement, model conversion, quality, and actual neural inference remain unverified until those steps are performed.
