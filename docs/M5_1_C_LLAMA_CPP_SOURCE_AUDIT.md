# M5.1-C — pinned llama.cpp source audit (not runtime evidence)

Audited checkout: upstream `ggml-org/llama.cpp`, commit `9fcc40d3d4c42d8187e567243f840899985929e0`, tree `240b2ec6828ead36be45c2b168aa486e41e97880`. The local reference checkout was clean and HEAD matched the exact pin. All paths and line numbers below are relative to that commit.

## Qwen3.5 model support evidence

- `src/models/qwen35.cpp` exists and defines `llama_model_qwen35`.
- `src/llama-arch.cpp:45-46` maps `LLM_ARCH_QWEN35` to GGUF architecture string `qwen35` and `LLM_ARCH_QWEN35MOE` to `qwen35moe`.
- `src/llama-model.cpp:370-373` dispatches those two architecture identifiers to `llama_model_qwen35` and `llama_model_qwen35moe`.
- `src/models/qwen35.cpp:8-23` reads linear-attention/gated-delta-net hyperparameters and obtains or constructs the recurrent-layer mask. `:78-97` loads the linear-attention tensors for recurrent layers. `:144-145` builds the Qwen3.5 graph from `llm_build_delta_net_base`; `:173-180` selects recurrent gated-delta-net vs full attention per layer. `:357-491` constructs recurrent attention, including recurrent state, convolution, delta-net update, and output projection; `:474` calls `build_recurrent_attn`.
- `src/CMakeLists.txt:9-10, 47-52` globs `src/models/*.cpp` into `LLAMA_MODELS_SOURCES` and compiles that list into `llama`; this includes `src/models/qwen35.cpp` without a separate registration list.
- `tools/CMakeLists.txt:24-29` conditionally includes the server project when `LLAMA_BUILD_SERVER` is enabled. `tools/server/CMakeLists.txt:70-78` creates executable target `llama-server` and links it to `llama-server-impl`. The server implementation links shared llama/common targets, so it uses the same compiled model registry and architecture implementation.
- The pinned CMake build-info logic is `cmake/build-info.cmake:18-39`: it derives the reported build number from the checked-out Git revision count and commit from `git rev-parse --short HEAD`. The local reference checkout used for this audit was shallow (`git rev-list --count HEAD` returned `1`), so it cannot verify the full-history count or independently substantiate `b12854`. The Windows build script requires a full clone, checks its count against that expected build tag, and rejects a mismatch; this is a runtime gate to be verified on Windows, not a fact established by this shallow source audit. Do not spoof the build number for shallow/modified source.

This is source-level dispatch and build-graph evidence only. It does **not** prove that the supplied SoAIHQ GGUF loads, that CUDA kernels work on a particular PC, or that a binary was built or run. Binary `--version`, CUDA device enumeration, model `/props`, GGUF loading, and real RIISHE generation remain target-Windows gates.

## Build commands recorded by the Windows script

`Build-Runtime.ps1` performs a full upstream clone, detached checkout of the exact commit, verifies the full source SHA and build revision count, and configures the CUDA or CPU backend explicitly. The exact-source supported target is `llama-server` (the pinned `tools/server/CMakeLists.txt` target). The script runs the build from the source root and requires exactly one resulting `llama-server.exe` before recording it. The intended commands are:

```powershell
cmake -S $SourceRoot -B $buildRoot `
  -DGGML_CUDA=ON -DLLAMA_BUILD_SERVER=ON -DLLAMA_BUILD_COMMON=ON -DLLAMA_BUILD_TOOLS=ON `
  -DCMAKE_BUILD_TYPE=Release
cmake --build $buildRoot --config Release --target llama-server --parallel
```

For CPU-only source validation, the script changes only `GGML_CUDA` to `OFF`; it does not substitute a revision or model. The Windows build and resulting commands have not been executed in this environment.
