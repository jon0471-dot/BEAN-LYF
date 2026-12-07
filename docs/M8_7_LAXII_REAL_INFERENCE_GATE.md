# M8.7 — LAXII real-inference acceptance gate

This milestone hardens the opt-in real-model integration test. It does not install, download, convert or execute any model or runtime by itself.

## Acceptance prerequisites

1. Complete the M8.6 local preflight with the exact user-supplied model directory, reviewed lock, native runtime and SHA-256 sidecar.
2. Make all four environment variables below available to the test process. They must identify the same model/runtime that passed preflight.
3. Use the native runtime built from the pinned `stable-diffusion.cpp` source revision. Python `.py` scripts and portable shims are rejected before execution. The native-format and hash checks do not authenticate the executable's publisher or prove how it was built; the owner must supply a trusted native build from the pinned runtime source.

```powershell
$env:BEAN_LAXII_MODEL_ROOT = (Resolve-Path "$env:LOCALAPPDATA\BEAN-LYF\ai\models\YOUR-MODEL-DIRECTORY").Path
$env:BEAN_LAXII_LOCK_JSON = "$env:LOCALAPPDATA\BEAN-LYF\ai\laxii\image-model-lock.json"
$env:BEAN_LAXII_CLI = "$env:LOCALAPPDATA\BEAN-LYF\ai\runtime\sd-cli.exe"
$env:BEAN_LAXII_CLI_SHA256 = (Get-Content "$env:LOCALAPPDATA\BEAN-LYF\ai\laxii\sd-cli.sha256" -Raw).Trim()
python -m unittest tests.test_laxii_real_inference -v
```

## Fail-closed behaviour

- When none of the four variables is set, the opt-in integration test explicitly skips. A skip is not acceptance evidence.
- When only some variables are set, the test fails and names the missing values. Partial configuration is not treated as a successful skip.
- Before launching inference, the test requires the configured executable to pass the pinned-revision, native-format and exact SHA-256 proof-eligibility check. Python `.py` shims and synthetic CLI fixtures are rejected before execution.
- After actual generation, the test requires a decoded 256×256 PNG, exact model hash and pinned runtime revision in provenance, a persisted asset with origin `generated-unapproved`, and a LAXII route that became `operational` only after the successful generation was recorded.

The generated image remains unapproved. Human review and a separate explicit approval action are still required before an image can become a companion portrait. The native-format/hash check is a local integrity gate, not cryptographic build or publisher attestation. A malicious native executable with a matching sidecar could theoretically mimic output, so the runtime's build origin remains a trust requirement. Human inspection of the resulting image and provenance is mandatory.

## Scope

No model weights, converted artifacts, runtime binaries, credentials or generated artwork belong in Git. This gate does not authorize a download, license decision, redistribution or automatic portrait update.
