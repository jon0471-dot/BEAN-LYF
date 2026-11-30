# BEAN LYF independent AI platform — executable foundation

## Boundary and runtime

`bean_ai/` is a separate Python package. It does not import, launch, parse, or require Godot. Python 3.11+ and the standard library are enough for core operation, the local RPC boundary, SQLite memory, the deterministic n-gram trainer, and automated tests. Optional llama.cpp use requires an operator-installed trusted runtime and a verified local GGUF manifest. Local inference remains the default. An optional, explicitly configured OVHcloud Qwen3.5-9B provider is now available server-side only; it is disabled unless `BEAN_RIISHE_PROVIDER=ovhcloud` is selected and still requires separate per-session UI consent. No remote provider call is made by default.

The CLI runs directly from the checkout:

```sh
python3 -m bean_ai hardware
python3 -m bean_ai validate-dataset path/to/local-dataset.jsonl
python3 -m bean_ai train-ngram path/to/dataset.jsonl /external/models/demo.checkpoint.json \
  --model-id local-ngram-demo --license-id CC0-1.0 --source 'operator-provided local corpus' \
  --publisher 'operator' --order 3
python3 -m bean_ai generate-ngram /external/models/demo.checkpoint.json 'a prompt' --seed 7
python3 -m unittest discover -s tests -v
```

The Godot desktop shell has a dedicated RIISHE page that uses the independent Python platform over authenticated loopback JSON-RPC. Start the service separately, pointing `--connection-file` to the app's `user://ai/connection.json` (the page displays its resolved location):

```sh
python3 -m bean_ai serve --data-dir <local-ai-data> --model-dir <model-dir> \
  --llama-server <pinned-llama-server> --device-mode cpu \
  --connection-file <BEAN-LYF-user-data>/ai/connection.json
```

CUDA mode requires explicit positive `--gpu-layers` and a compatible locally built runtime. The service can start without a model/runtime to expose an honest unavailable status; it will not synthesize an answer. It writes an exclusive connection record containing a random bearer token and removes that record on orderly shutdown. The desktop client accepts only `http://127.0.0.1:<port>` and the token from that file.

The training command requires the operator to supply provenance/license labels; it does not verify rights. Model files, checkpoints, manifests, SQLite data, and runtime executables belong in user-selected external data/model directories, not source control.

To build the optional text adapter from the upstream [llama.cpp](https://github.com/ggml-org/llama.cpp) source, follow its platform-specific build instructions. A typical CMake build is:

```sh
git clone https://github.com/ggml-org/llama.cpp.git
cmake -S llama.cpp -B llama.cpp/build -DCMAKE_BUILD_TYPE=Release
cmake --build llama.cpp/build --config Release --target llama-cli -j
llama.cpp/build/bin/llama-cli --version
```

This only builds the runtime; it does not obtain model weights or verify a model license. Select a GGUF from its publisher's official distribution, review its specific license and provenance, calculate the actual file SHA-256, then write a manifest beside it. Minimal manifest shape:

```json
{
  "model_id": "operator-reviewed-id",
  "version": "publisher-revision",
  "model_file": "model.gguf",
  "sha256": "<64 lowercase hex characters from the actual file>",
  "architecture": "publisher-declared architecture",
  "model_format": "gguf",
  "modalities": ["text"],
  "capabilities": ["RIISHE"],
  "license_id": "<verified SPDX id or precise license name>",
  "source": "<publisher source URL or archival provenance>",
  "publisher": "<publisher>",
  "runtime": "llama.cpp-cli",
  "minimum_ram_bytes": 4294967296,
  "minimum_vram_bytes": 0,
  "metadata": {"quantization": "<publisher-declared value>"}
}
```

The 4 GiB RAM figure above is illustrative only; replace it with a measured requirement for the exact model/quantization and never use the example as a compatibility claim. Do not copy the example identity/capability into a real manifest without checking the actual model. `minimum_ram_bytes`/`minimum_vram_bytes` must be measured requirements for that exact model/quantization. The registry verifies bytes and routing metadata; it cannot independently certify the license or model quality. Then run `python3 -m bean_ai infer --data-dir <user-data> --model-dir <model-dir> --specialist RIISHE --model-id <id> --prompt '...' --llama-cli <path-to-llama-cli>`. A successful local inference is needed before the router records this exact model/backend as inference-verified. The CLI is per-request and loads/unloads the model process for each run.

## What is implemented now

- `core.py`: typed config, lifecycle state, deterministic service startup/shutdown and event bus.
- `hardware.py`: local CPU count, OS memory availability (Linux `/proc`, Windows API, macOS system tools), NVIDIA `nvidia-smi`, and AMD sysfs VRAM probes. Unsupported/unreadable fields stay `null` with notes; unknown is never reported as zero.
- `models.py`: strict JSON manifests, safe root-constrained paths, model SHA-256 verification at registration and before each execution, version disambiguation, modalities, capabilities, architecture, runtime, license and source provenance.
- `resources.py`: FIFO asynchronous RAM/VRAM admission, concurrency limits, cancellation-safe leases, queue timeout, and release on request failure.
- `runtime.py`: validated requests, async event stream, cancellation/error paths, process lifecycle, `llama.cpp` CLI invocation without a shell, and per-run model load/unload by child-process lifecycle.
- `ngram_backend.py` / `training.py`: a genuinely trained count-based n-gram text baseline with held-out evaluation, deterministic seeded generation, JSON checkpoint hash, and version derived from trained counts. This is a tiny statistical model, not a neural language model, specialist-grade assistant, fine-tune, or foundation model.
- `specialists.py`: immutable owner responsibilities and strict model modality/capability routing. Configured-but-unverified is distinct from operational; the latter requires a successful actual backend stream with non-empty output and a proof tied to model hash, version, backend, request digest and output digest.
- `agents.py` / `skills.py` / `memory.py`: persistent agent definition/state, goals, hashed declarative skills, tool allowlists, SQLite history and lexical retrieval. Memory and chat history writes require explicit per-call user approval.
- `modalities.py` / `adapters.py`: validated typed requests and verified local file references for text/image/audio/video/3D, with bounded operation parameters. The text adapter dispatches only to the matching verified n-gram or llama.cpp backend; the other modality adapters explicitly fail closed until a real compatible adapter is installed. No multimodal model is claimed.
- `tools.py`: bounded JSON-schema subset, in-process allowlisted handlers, dual agent/invocation grants, digest-only audit, and a read-only path-confined file reader. There is no generic shell tool or arbitrary code execution sandbox.
- `api.py` / `system.py`: authenticated loopback-only JSON RPC on 127.0.0.1, bounded bodies, no CORS and no payload logging. RIISHE endpoints provide status, consent-gated conversation list/read/delete, generation start/poll/cancel/close, and job cleanup; token events are returned in bounded polls. `bean-ai serve` writes an exclusive connection record for the Godot UI and removes it on orderly shutdown. Provider selection is explicit; no cloud fallback exists.
- `providers.py`: typed provider boundary, local-runtime adapter, and optional fixed-endpoint OVHcloud Qwen3.5-9B HTTP/SSE provider. Remote calls require server configuration plus explicit per-session UI consent, bounded active-thread context/output/time/response, no retries, and sanitized failures. No credential is sent to Godot.
- `app/scripts/ai/riishe_chat.gd` / `riishe_chat_client.gd`: dedicated BEAN LYF navigation page and local RPC client. The UI presents real runtime output only, with separate local-history consent and remote-session disclosure/activation, provider identity, conversation switching/deletion, streamed token updates, and cancellation. The independent Python service remains required. Remote context is limited to the active thread and never causes an SQLite history lookup.
- `life_core.py`: optional explicit-consent, read-only snapshot adapter; AI suggestions are detached outputs and never mutate Life Core state.

## Specialist scope and current availability

The ownership table is fixed: RIISHE handles conversation/reasoning/instruction understanding; GIFTZ programming/coding/technical execution; LAXII image creation/editing/visual creation; JAZMII video/editing/motion graphics; NIIKI 3D/VFX/rigging/animation; GANGZII sound/speech/design/audio processing. A route is available only when a verified local manifest declares the exact specialist and required modality and a compatible backend is registered. Current bundled backends are the small text n-gram implementation and optional text-only llama.cpp CLI. No image, video, 3D, or audio model adapter is bundled; those specialists must remain unavailable unless an actual compatible local backend is installed and its inference is demonstrated. The n-gram trainer deliberately tags its output `small_statistical_demo`, not RIISHE or GIFTZ.

No model weights are present in this repository. The Godot UI is an optional client of the authenticated Python RPC bridge; the Python AI platform remains independently usable and does not import or require Godot. Existing local AI foundation files are not silently loaded as alternate inference backends.

## Training boundary

The implemented pipeline validates JSONL records with explicit, non-empty `train` and `validation` splits, hashes source bytes, tokenizes Unicode words/punctuation, measures available RAM before training, enforces dataset/example/transition/memory-estimate limits, trains an n-gram count model from scratch, evaluates held-out perplexity, and writes a JSON checkpoint with a canonical payload SHA-256. It records the selected budget and a peak-memory estimate in the experiment record. It does **not** implement neural fine-tuning or random-initialized large foundation-model training. Those need an evaluated optional native ML backend, explicit resource profiles, architecture/license review and separate tests. No progress is fabricated: callbacks report completed training examples.

## Security and limitations

- The local provider does not make outbound requests. Only the explicitly configured OVHcloud provider makes an outbound request, and only for a generation that passes the explicit remote-consent gate. It uses a fixed HTTPS host with TLS verification, server-side bearer token, bounded streaming, no retries, and no startup/health API call. Local llama.cpp is invoked by executable path and argv, not shell text. This is not a hardened OS sandbox: only use trusted binaries and locally licensed model files.
- Hosted OVHcloud Qwen3.5-9B is not the exact locked local GGUF. Fake HTTP provider tests are simulation only. See `docs/M5_1_G_PROVIDER_PRIVACY.md` for data scope, configuration, terms/privacy caveats and separate acceptance status.
- `SafeFileReader` resolves symlinks and confines reads to an explicitly approved directory. It is read-only. Tool handlers are trusted in-process Python callables; they are not isolated from the platform process.
- Resource admission uses measured free memory at platform startup. Hardware probes vary by OS/driver; unknown GPU VRAM fails closed for GPU-required manifests. No automatic quantization/quality downgrade occurs.
- Llama.cpp CLI flags may change between releases. The adapter reports missing/incompatible executables and nonzero exits; it does not fake text. No real llama.cpp model inference has been executed in this checkout because neither the CLI nor model weights are installed.
- Current actual model execution tests use the locally trained n-gram baseline only. These establish the training/checkpoint/runtime path, not model quality or production readiness for any of the six specialists.
- Windows code paths and GPU probes require native Windows/hardware testing. The local RPC endpoint is bound to loopback and protected by a random bearer token; it does not provide network access controls for separately installed child executables.

## Verification categories

`python3 -m unittest discover -s tests -v` runs independent Python unit/integration tests, including real SQLite, loopback RPC, subprocess/resource lifecycle and real n-gram training/inference. It does not execute Godot, prove llama.cpp compatibility, or verify image/video/3D/audio inference. GUI, Windows packaging, specialist-grade model quality, optional llama.cpp inference, and model licensing review remain explicit future gates.
