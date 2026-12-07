# M8.6 — LAXII local setup preflight

This adds a local-only configuration check for a curator-supplied LAXII model and sd-cli executable. It does not download files, launch the runtime, load model weights, generate images or mark LAXII operational.

## Command

Install the BEAN LYF Python package in the same environment used by the desktop worker, then run:

~~~powershell
$preflightArgs = @(
  '--model-directory', "$env:LOCALAPPDATA\BEAN-LYF\ai\models\YOUR-MODEL-DIRECTORY",
  '--lock-json', "$env:LOCALAPPDATA\BEAN-LYF\ai\laxii\image-model-lock.json",
  '--runtime-executable', "$env:LOCALAPPDATA\BEAN-LYF\ai\runtime\sd-cli.exe",
  '--runtime-sha256-file', "$env:LOCALAPPDATA\BEAN-LYF\ai\laxii\sd-cli.sha256",
  '--accept-model-license'
)
bean-laxii-preflight @preflightArgs
~~~

Replace YOUR-MODEL-DIRECTORY with the exact installed model directory containing model.bean-model.json and model.safetensors. The lock JSON must be the same reviewed lock used by the worker. The SHA sidecar must contain one lowercase 64-character SHA-256 and a newline.

## What it checks

- Requires the operator to acknowledge the model license for this command invocation.
- Parses the lock through the strict ImageModelLock validator, including immutable source revision and allowed model license.
- Re-registers the local manifest from the supplied model directory and verifies the checkpoint's SHA-256 against both manifest and lock.
- Verifies the local executable's native file signature and its SHA-256 against the explicit sidecar.
- Rejects missing files, symlinks, malformed JSON, invalid hashes, scripts and mismatched checkpoint/runtime bytes.
- Does not persist license consent, download anything, execute sd-cli, inspect upstream publisher authenticity, or claim that the model can load.

A successful report deliberately says status=configured_unverified, real_inference_verified=false, and operational=false. It confirms only local setup integrity. The real-model integration test remains the next gate:

~~~powershell
$env:BEAN_LAXII_MODEL_ROOT = (Resolve-Path "$env:LOCALAPPDATA\BEAN-LYF\ai\models").Path
$env:BEAN_LAXII_LOCK_JSON = "$env:LOCALAPPDATA\BEAN-LYF\ai\laxii\image-model-lock.json"
$env:BEAN_LAXII_CLI = "$env:LOCALAPPDATA\BEAN-LYF\ai\runtime\sd-cli.exe"
$env:BEAN_LAXII_CLI_SHA256 = (Get-Content "$env:LOCALAPPDATA\BEAN-LYF\ai\laxii\sd-cli.sha256" -Raw).Trim()
python -m unittest tests.test_laxii_real_inference -v
~~~

A skipped test or synthetic fixture is not inference evidence. Inspect the output image and provenance before treating LAXII as operational. Runtime publisher authenticity and actual Windows generation are not established by preflight.
