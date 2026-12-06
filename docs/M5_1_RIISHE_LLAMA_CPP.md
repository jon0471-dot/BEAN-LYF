# RIISHE local model provenance and setup boundary

This document records the immutable M5.1-C model lock for local RIISHE. It is not evidence of an installed model or a successful generation. Do not download large model weights without owner approval.

- Upstream model: `Qwen/Qwen3.5-9B`, revision `c202236235762e1c871ad0ccb60c8ee5ba337b9a`.
- GGUF conversion revision: `7fe450e19305b828c199d602c23a8337aaa1f03b`.
- Approved GGUF: `SoAIHQ/Qwen3.5-9B-GGUF`, revision `5032137e231885dbd88e43b118c87b804b461a61`, filename `Qwen3.5-9B-Q4_K_M.gguf`.
- Approved artifact SHA-256: `ef6f244d63abcba4f8d30b7cbd9369e9e798fc33cf21109889373f59af329c93`; display size 5.78 GB.
- Approved llama.cpp source commit: `9fcc40d3d4c42d8187e567243f840899985929e0`, build b12854.

The Windows installer packages the genuine local worker, not the model weights or llama-server runtime. RIISHE is unavailable until the exact approved model and verified local runtime are installed. A status or a synthetic test response is not proof of actual inference; capture generated tokens from the installed, approved model before claiming it works. Other specialists need separately verified local model locks and direct runtime routes; do not substitute RIISHE or a fixture response for them.
