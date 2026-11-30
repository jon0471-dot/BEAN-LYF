[CmdletBinding()]
param(
    [Parameter(Mandatory = $true)][string]$ModelDirectory,
    [ValidateSet('CPU', 'CUDA')][string]$DeviceMode = 'CPU',
    [ValidateRange(512, 262144)][int]$ContextSize = 4096
)
$ErrorActionPreference = 'Stop'
$directory = (Resolve-Path -LiteralPath $ModelDirectory).Path
$manifestPath = Join-Path $directory 'model.bean-model.json'
if (-not (Test-Path -LiteralPath $manifestPath -PathType Leaf)) { throw "Missing manifest: $manifestPath" }
$manifest = Get-Content -LiteralPath $manifestPath -Raw | ConvertFrom-Json
$expectedRepositoryRevision = '5032137e231885dbd88e43b118c87b804b461a61'
$expectedBaseRevision = 'c202236235762e1c871ad0ccb60c8ee5ba337b9a'
$expectedConversionRevision = '7fe450e19305b828c199d602c23a8337aaa1f03b'
$modelPath = Join-Path $directory $manifest.model_file
if (-not (Test-Path -LiteralPath $modelPath -PathType Leaf)) { throw "Missing model file: $modelPath" }
if ($manifest.model_id -ne 'riishe-qwen35-9b-q4km' -or $manifest.version -ne $expectedRepositoryRevision -or
    $manifest.publisher -ne 'Qwen' -or
    $manifest.metadata.conversion_publisher -ne 'SoAIHQ' -or
    $manifest.metadata.publisher_role -ne 'publisher is original Qwen model creator; SoAIHQ is only the third-party GGUF converter/publisher' -or
    [IO.Path]::GetFullPath([string]$manifest.metadata.installed_model_path) -ne [IO.Path]::GetFullPath($modelPath) -or
    $manifest.runtime -ne 'llama.cpp-server' -or $manifest.capabilities -notcontains 'RIISHE' -or
    $manifest.license_id -ne 'Apache-2.0' -or
    $manifest.metadata.conversion_repository_revision -ne $expectedRepositoryRevision -or
    $manifest.metadata.upstream_model_id -ne 'Qwen/Qwen3.5-9B' -or
    $manifest.metadata.upstream_publisher -ne 'Qwen' -or
    $manifest.metadata.upstream_revision -ne $expectedBaseRevision -or
    $manifest.metadata.upstream_license_id -ne 'Apache-2.0' -or
    $manifest.metadata.conversion_revision -ne $expectedConversionRevision) {
    throw 'Model manifest provenance is not the approved immutable RIISHE conversion.'
}
$actualSize = (Get-Item -LiteralPath $modelPath).Length
if ([long]$manifest.metadata.expected_file_bytes -le 0 -or $actualSize -ne [long]$manifest.metadata.expected_file_bytes -or
    [math]::Round([double]$actualSize / 1e9, 2) -ne 5.78) {
    throw "Model file size $actualSize does not match pinned manifest size/5.78 GB."
}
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
if ([long]$manifest.minimum_ram_bytes -lt 1) { throw 'Model manifest requires a positive measured minimum_ram_bytes threshold.' }
if ($DeviceMode -eq 'CPU' -and [long]$manifest.minimum_vram_bytes -ne 0) {
    throw 'CPU mode requires minimum_vram_bytes=0; no CUDA resource claim is permitted.'
}
if ($DeviceMode -eq 'CUDA' -and [long]$manifest.minimum_vram_bytes -lt 1) {
    throw 'CUDA mode requires a positive measured minimum_vram_bytes threshold.'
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
