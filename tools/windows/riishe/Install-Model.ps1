[CmdletBinding()]
param(
    [Parameter(Mandatory = $true)][ValidatePattern('^[0-9a-f]{40}$')][string]$RepositoryRevision,
    [Parameter(Mandatory = $true)][ValidateRange(1, 1099511627776)][long]$MinimumRamBytes,
    [Parameter(Mandatory = $true)][ValidateRange(0, 1099511627776)][long]$MinimumVramBytes,
    [string]$ModelRoot = (Join-Path $env:LOCALAPPDATA 'BEAN-LYF\models'),
    [ValidateRange(512, 262144)][int]$InitialContextSize = 4096,
    [switch]$AcceptThirdPartyLicense
)
$ErrorActionPreference = 'Stop'
if (-not $AcceptThirdPartyLicense) {
    throw 'Review the immutable model card and conversion license, then rerun with -AcceptThirdPartyLicense. No download occurred.'
}
$repo = 'SoAIHQ/Qwen3.5-9B-GGUF'
$expectedRepositoryRevision = '5032137e231885dbd88e43b118c87b804b461a61'
$filename = 'Qwen3.5-9B-Q4_K_M.gguf'
$expectedSha256 = 'ef6f244d63abcba4f8d30b7cbd9369e9e798fc33cf21109889373f59af329c93'
$expectedSizeDisplayGb = 5.78
$expectedBaseRevision = 'c202236235762e1c871ad0ccb60c8ee5ba337b9a'
$expectedBaseLicense = 'apache-2.0'
$expectedConversionLicense = 'apache-2.0'
$expectedConversionRevision = '7fe450e19305b828c199d602c23a8337aaa1f03b'
if ($RepositoryRevision -ne $expectedRepositoryRevision) {
    throw "RepositoryRevision must be the approved immutable revision $expectedRepositoryRevision; no download occurred."
}
$verificationRoot = Join-Path $env:LOCALAPPDATA 'BEAN-LYF\verification'
New-Item -ItemType Directory -Force -Path $verificationRoot | Out-Null
$ModelRoot = [IO.Path]::GetFullPath($ModelRoot)
$repoRoot = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..\..\..'))
if ($ModelRoot.Equals($repoRoot, [StringComparison]::OrdinalIgnoreCase) -or
    $ModelRoot.StartsWith($repoRoot.TrimEnd('\') + '\', [StringComparison]::OrdinalIgnoreCase)) {
    throw 'ModelRoot must be outside the Git checkout; no model download occurred.'
}
$lockPath = Join-Path $verificationRoot "model-lock-$RepositoryRevision.json"
if (-not (Test-Path -LiteralPath $lockPath -PathType Leaf)) {
    throw "Missing immutable model lock $lockPath. Run Resolve-Model.ps1, review its output, and use the exact revision."
}
$lock = Get-Content -LiteralPath $lockPath -Raw | ConvertFrom-Json
if ($lock.conversion_repository -ne $repo -or $lock.conversion_license -ne $expectedConversionLicense -or
    $lock.conversion_revision -ne $RepositoryRevision -or
    $lock.gguf_filename -ne $filename -or $lock.expected_sha256 -ne $expectedSha256 -or
    [long]$lock.expected_bytes -le 0 -or [double]$lock.expected_size_decimal_gb -ne $expectedSizeDisplayGb -or
    $lock.base_model_repository -ne 'Qwen/Qwen3.5-9B' -or
    $lock.base_model_revision -ne $expectedBaseRevision -or $lock.base_model_license -ne $expectedBaseLicense -or
    $lock.conversion_backend -ne 'https://github.com/ggml-org/llama.cpp' -or
    $lock.conversion_backend_revision -ne $expectedConversionRevision) {
    throw 'Immutable model lock is inconsistent with the reviewed candidate provenance; no download occurred.'
}
$modelCard = Get-Content -LiteralPath $lock.model_card_path -Raw
$cardBytes = [Text.UTF8Encoding]::new($false).GetBytes($modelCard)
$shaTool = [Security.Cryptography.SHA256]::Create()
try { $actualCardSha = ([BitConverter]::ToString($shaTool.ComputeHash($cardBytes))).Replace('-', '').ToLowerInvariant() }
finally { $shaTool.Dispose() }
if ($actualCardSha -ne $lock.model_card_sha256) { throw 'Saved model card checksum mismatch; no download occurred.' }
foreach ($evidence in @('Qwen/Qwen3.5-9B', 'c202236235', '7fe450e19', 'Q4_K_M')) {
    if ($modelCard -notmatch [regex]::Escape($evidence)) { throw "Model card lost required provenance evidence '$evidence'." }
}
$api = Invoke-RestMethod -Uri "https://huggingface.co/api/models/$repo/revision/$RepositoryRevision`?blobs=true" -TimeoutSec 30
if ($api.sha -ne $RepositoryRevision -or $api.id -ne $repo -or $api.cardData.license -ne $expectedConversionLicense) {
    throw 'Hugging Face immutable revision or conversion license does not match the reviewed model lock.'
}
$fileMetadata = @($api.siblings | Where-Object { $_.rfilename -eq $filename }) | Select-Object -First 1
if (-not $fileMetadata -or $fileMetadata.lfs.sha256 -ne $expectedSha256 -or [long]$fileMetadata.lfs.size -le 0) {
    throw 'Pinned model file SHA-256 or size is not confirmed by repository LFS metadata.'
}
if ([long]$lock.expected_bytes -ne [long]$fileMetadata.lfs.size) {
    throw 'Model-lock file size differs from immutable Hugging Face LFS metadata; no download occurred.'
}
$reportedSizeGb = [math]::Round([double]$fileMetadata.lfs.size / 1e9, 2)
if ($reportedSizeGb -ne $expectedSizeDisplayGb) {
    throw "Pinned GGUF size is $reportedSizeGb GB; expected 5.78 GB."
}
$drive = New-Object System.IO.DriveInfo([IO.Path]::GetPathRoot($ModelRoot))
if ($drive.AvailableFreeSpace -lt ([long]$fileMetadata.lfs.size + 1GB)) {
    throw 'Insufficient free disk space for the pinned GGUF and validation margin; no download occurred.'
}
$python = Get-Command python -ErrorAction SilentlyContinue
if (-not $python) { throw 'Python 3 is required before downloading, to inspect GGUF metadata.' }
if ($env:PYTHONPATH) { $env:PYTHONPATH = "$repoRoot;$env:PYTHONPATH" }
else { $env:PYTHONPATH = $repoRoot }
& $python.Source -c 'import bean_ai.model_lock, bean_ai.gguf' 2>$null
if ($LASTEXITCODE -ne 0) { throw 'bean_ai is not importable from the selected Python interpreter; no download occurred.' }
$base = Invoke-RestMethod -Uri 'https://huggingface.co/api/models/Qwen/Qwen3.5-9B/revision/c202236235762e1c871ad0ccb60c8ee5ba337b9a' -TimeoutSec 30
if ($base.sha -ne $expectedBaseRevision -or $base.cardData.license -ne $expectedBaseLicense) {
    throw 'Official Qwen base-model revision/license no longer matches the reviewed provenance.'
}

$targetDirectory = Join-Path $ModelRoot 'riishe-qwen35-9b-q4km'
if (Test-Path -LiteralPath $targetDirectory) { throw "Refusing to overwrite existing model directory: $targetDirectory" }
New-Item -ItemType Directory -Force -Path $ModelRoot | Out-Null
$targetPath = Join-Path $targetDirectory $filename
# Stable external staging destination lets download_model.py resume a verified
# byte-range transfer on a later explicit installer invocation.
$partialPath = Join-Path $ModelRoot '.riishe-qwen35-9b-q4km.download-staging'
$url = "https://huggingface.co/$repo/resolve/$RepositoryRevision/$filename?download=true"
$expectedBytes = [string][long]$fileMetadata.lfs.size
$downloadHelper = Join-Path $PSScriptRoot 'download_model.py'
& $python.Source $downloadHelper --url $url --destination $partialPath `
    --expected-bytes $expectedBytes --expected-sha256 $expectedSha256 `
    --model-filename $filename
if ($LASTEXITCODE -ne 0) {
    throw "Pinned model download did not complete and verify (exit $LASTEXITCODE). Safe partial bytes from an interrupted transfer remain outside the Git checkout for range resume; checksum-invalid staging data is discarded. Rerun this explicit installer step to continue, or remove the hidden .download-staging partial and .partial.json files to restart from zero."
}
$download = Get-Item -LiteralPath $partialPath
if ([long]$download.Length -ne [long]$fileMetadata.lfs.size -or
    [long]$download.Length -ne [long]$lock.expected_bytes) {
    Remove-Item -LiteralPath $partialPath -Force
    throw "Downloaded file size $($download.Length) differs from the exact pinned size; no model was installed."
}
$actualSha = (Get-FileHash -LiteralPath $partialPath -Algorithm SHA256).Hash.ToLowerInvariant()
if ($actualSha -ne $expectedSha256) {
    Remove-Item -LiteralPath $partialPath -Force
    throw "Model SHA-256 mismatch: expected $expectedSha256, got $actualSha. The verified target was not installed."
}
$inspectCode = 'import json,sys; from bean_ai.gguf import read_gguf_identity; x=read_gguf_identity(sys.argv[1]); print(json.dumps({"architecture":x.architecture,"quantization":x.quantization,"context_length":x.context_length,"version":x.version,"tokenizer_model":x.tokenizer_model,"tokenizer_pre":x.tokenizer_pre,"token_count":x.token_count,"chat_template_sha256":x.chat_template_sha256,"chat_template_bytes":x.chat_template_bytes,"bos_token_id":x.bos_token_id,"eos_token_id":x.eos_token_id}))'
try {
    $identityJson = & $python.Source -c $inspectCode $partialPath | Out-String
    if ($LASTEXITCODE -ne 0) { throw 'GGUF metadata inspection failed after checksum verification.' }
    $identity = $identityJson | ConvertFrom-Json
    if ($identity.architecture -ne 'qwen35' -or $identity.quantization -ne 'Q4_K_M' -or
        -not $identity.context_length -or $InitialContextSize -gt $identity.context_length -or
        -not $identity.tokenizer_model -or -not $identity.tokenizer_pre -or
        [long]$identity.token_count -le 0 -or [long]$identity.bos_token_id -lt 0 -or
        [long]$identity.bos_token_id -ge [long]$identity.token_count -or
        [long]$identity.eos_token_id -lt 0 -or [long]$identity.eos_token_id -ge [long]$identity.token_count -or
        [long]$identity.chat_template_bytes -le 0 -or $identity.chat_template_sha256 -notmatch '^[0-9a-f]{64}$') {
        throw "Candidate GGUF tokenizer/template/model identity mismatch: $identityJson"
    }
} catch {
    if (Test-Path -LiteralPath $partialPath) { Remove-Item -LiteralPath $partialPath -Force }
    throw
}
# Create the final directory only after every download and model check has passed.
if (Test-Path -LiteralPath $targetDirectory) { throw "Refusing to overwrite a model directory created during validation: $targetDirectory" }
New-Item -ItemType Directory -Path $targetDirectory | Out-Null
try {
    # Install only after checksum and GGUF identity checks; Move never replaces a destination.
    [IO.File]::Move($partialPath, $targetPath)
} catch {
    if ((Test-Path -LiteralPath $targetDirectory) -and
        -not (Get-ChildItem -LiteralPath $targetDirectory -Force | Select-Object -First 1)) {
        Remove-Item -LiteralPath $targetDirectory -Force
    }
    throw
}
$manifest = [ordered]@{
    model_id = 'riishe-qwen35-9b-q4km'
    version = $RepositoryRevision
    model_file = $filename
    sha256 = $actualSha
    architecture = $identity.architecture
    model_format = 'gguf'
    modalities = @('text')
    capabilities = @('RIISHE')
    license_id = 'Apache-2.0'
    source = "https://huggingface.co/$repo/tree/$RepositoryRevision"
    publisher = 'Qwen'
    runtime = 'llama.cpp-server'
    minimum_ram_bytes = $MinimumRamBytes
    minimum_vram_bytes = $MinimumVramBytes
    metadata = @{
        conversion_publisher = 'SoAIHQ'
        publisher_role = 'publisher is original Qwen model creator; SoAIHQ is only the third-party GGUF converter/publisher'
        installed_model_path = $targetPath
        installed_utc = [DateTime]::UtcNow.ToString('o')
        expected_file_bytes = [long]$fileMetadata.lfs.size
        expected_size_decimal_gb = $reportedSizeGb
        quantization = $identity.quantization
        upstream_model_id = 'Qwen/Qwen3.5-9B'
        upstream_publisher = 'Qwen'
        upstream_revision = $base.sha
        upstream_license_id = 'Apache-2.0'
        conversion_source = "https://github.com/ggml-org/llama.cpp/tree/$expectedConversionRevision"
        conversion_revision = $expectedConversionRevision
        conversion_repository = $repo
        conversion_repository_revision = $RepositoryRevision
        hardware_requirement_values_are_operator_supplied = $true
        intended_initial_context = $InitialContextSize
        gguf_training_context = $identity.context_length
        tokenizer_model = $identity.tokenizer_model
        tokenizer_pre = $identity.tokenizer_pre
        tokenizer_vocabulary_size = $identity.token_count
        tokenizer_bos_token_id = $identity.bos_token_id
        tokenizer_eos_token_id = $identity.eos_token_id
        chat_template_sha256 = $identity.chat_template_sha256
        chat_template_bytes = $identity.chat_template_bytes
    }
}
$manifestPath = Join-Path $targetDirectory 'model.bean-model.json'
$manifestBytes = [Text.UTF8Encoding]::new($false).GetBytes(($manifest | ConvertTo-Json -Depth 8) + [Environment]::NewLine)
$manifestStream = [IO.File]::Open($manifestPath, [IO.FileMode]::CreateNew, [IO.FileAccess]::Write, [IO.FileShare]::Read)
try { $manifestStream.Write($manifestBytes, 0, $manifestBytes.Length) } finally { $manifestStream.Dispose() }
Write-Host "Verified and installed model: $targetPath"
Write-Host "SHA-256: $actualSha"
Write-Host "GGUF: architecture=$($identity.architecture), quantization=$($identity.quantization), training_context=$($identity.context_length)"
Write-Host "Manifest: $manifestPath"
