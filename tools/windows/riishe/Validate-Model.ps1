[CmdletBinding()]
param(
    [Parameter(Mandatory = $true)][string]$ModelDirectory,
    [ValidateRange(512, 262144)][int]$ContextSize = 4096
)
$ErrorActionPreference = 'Stop'
$directory = (Resolve-Path -LiteralPath $ModelDirectory).Path
$manifestPath = Join-Path $directory 'model.bean-model.json'
if (-not (Test-Path -LiteralPath $manifestPath -PathType Leaf)) { throw "Missing manifest: $manifestPath" }
$manifest = Get-Content -LiteralPath $manifestPath -Raw | ConvertFrom-Json
$modelPath = Join-Path $directory $manifest.model_file
if (-not (Test-Path -LiteralPath $modelPath -PathType Leaf)) { throw "Missing model file: $modelPath" }
if ($manifest.model_id -ne 'riishe-qwen35-9b-q4km' -or $manifest.runtime -ne 'llama.cpp-server' -or
    $manifest.capabilities -notcontains 'RIISHE') { throw 'Model manifest is not the expected RIISHE llama.cpp adapter manifest.' }
$actualSha = (Get-FileHash -LiteralPath $modelPath -Algorithm SHA256).Hash.ToLowerInvariant()
if ($actualSha -ne $manifest.sha256 -or $actualSha -ne 'ef6f244d63abcba4f8d30b7cbd9369e9e798fc33cf21109889373f59af329c93') {
    throw "Model integrity verification failed. Expected pinned SHA $($manifest.sha256), got $actualSha."
}
$python = Get-Command python -ErrorAction SilentlyContinue
if (-not $python) { throw 'Python with bean-ai installed is required for GGUF metadata inspection.' }
$inspectCode = 'import json,sys; from bean_ai.gguf import read_gguf_identity; x=read_gguf_identity(sys.argv[1]); print(json.dumps({"architecture":x.architecture,"quantization":x.quantization,"context_length":x.context_length,"version":x.version,"tokenizer_model":x.tokenizer_model,"tokenizer_pre":x.tokenizer_pre,"token_count":x.token_count,"chat_template_sha256":x.chat_template_sha256,"chat_template_bytes":x.chat_template_bytes,"bos_token_id":x.bos_token_id,"eos_token_id":x.eos_token_id}))'
$identityJson = & $python.Source -c $inspectCode $modelPath | Out-String
if ($LASTEXITCODE -ne 0) { throw 'GGUF identity parser rejected the model file.' }
$identity = $identityJson | ConvertFrom-Json
if ($identity.architecture -ne $manifest.architecture -or $identity.quantization -ne $manifest.metadata.quantization -or
    $identity.architecture -ne 'qwen35' -or $identity.quantization -ne 'Q4_K_M' -or
    -not $identity.tokenizer_model -or $identity.tokenizer_model -ne $manifest.metadata.tokenizer_model -or
    -not $identity.tokenizer_pre -or $identity.tokenizer_pre -ne $manifest.metadata.tokenizer_pre -or
    [long]$identity.token_count -le 0 -or [long]$identity.token_count -ne [long]$manifest.metadata.tokenizer_vocabulary_size -or
    [long]$identity.bos_token_id -lt 0 -or [long]$identity.bos_token_id -ge [long]$identity.token_count -or
    [long]$identity.bos_token_id -ne [long]$manifest.metadata.tokenizer_bos_token_id -or
    [long]$identity.eos_token_id -lt 0 -or [long]$identity.eos_token_id -ge [long]$identity.token_count -or
    [long]$identity.eos_token_id -ne [long]$manifest.metadata.tokenizer_eos_token_id -or
    $identity.chat_template_sha256 -notmatch '^[0-9a-f]{64}$' -or
    $identity.chat_template_sha256 -ne $manifest.metadata.chat_template_sha256 -or
    [long]$identity.chat_template_bytes -le 0 -or
    [long]$identity.chat_template_bytes -ne [long]$manifest.metadata.chat_template_bytes) {
    throw "GGUF/manifest model, tokenizer, or chat-template identity mismatch: $identityJson"
}
if (-not $identity.context_length -or $ContextSize -gt $identity.context_length) {
    throw "Context size $ContextSize exceeds GGUF metadata context $($identity.context_length)."
}
if ([long]$manifest.minimum_ram_bytes -lt 1 -or [long]$manifest.minimum_vram_bytes -lt 1) {
    throw 'CUDA model requires explicit positive RAM and VRAM admission thresholds.'
}
[pscustomobject]@{
    model_path = $modelPath
    sha256 = $actualSha
    architecture = $identity.architecture
    quantization = $identity.quantization
    gguf_context = $identity.context_length
    requested_context = $ContextSize
    upstream_revision = $manifest.metadata.upstream_revision
    conversion_revision = $manifest.metadata.conversion_revision
    conversion_repository_revision = $manifest.metadata.conversion_repository_revision
    tokenizer_model = $identity.tokenizer_model
    tokenizer_pre = $identity.tokenizer_pre
    tokenizer_vocabulary_size = $identity.token_count
    tokenizer_bos_token_id = $identity.bos_token_id
    tokenizer_eos_token_id = $identity.eos_token_id
    chat_template_sha256 = $identity.chat_template_sha256
    chat_template_bytes = $identity.chat_template_bytes
} | ConvertTo-Json -Depth 5
