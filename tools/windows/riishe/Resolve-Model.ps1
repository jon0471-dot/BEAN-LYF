[CmdletBinding()]
param()
$ErrorActionPreference = 'Stop'
$repo = 'SoAIHQ/Qwen3.5-9B-GGUF'
$expectedRepositoryRevision = '5032137e231885dbd88e43b118c87b804b461a61'
$expectedFileSha = 'ef6f244d63abcba4f8d30b7cbd9369e9e798fc33cf21109889373f59af329c93'
$expectedFileSizeDisplayGb = 5.78
$expectedBaseRevision = 'c202236235762e1c871ad0ccb60c8ee5ba337b9a'
$expectedConversionRevision = '7fe450e19305b828c199d602c23a8337aaa1f03b'
$verificationRoot = Join-Path $env:LOCALAPPDATA 'BEAN-LYF\verification'
New-Item -ItemType Directory -Force -Path $verificationRoot | Out-Null

$repoData = Invoke-RestMethod -Uri "https://huggingface.co/api/models/$repo/revision/$expectedRepositoryRevision`?blobs=true" -TimeoutSec 30
if ($repoData.id -ne $repo -or $repoData.sha -ne $expectedRepositoryRevision) {
    throw 'Hugging Face immutable model revision does not match the approved RIISHE lock.'
}
$repoRevision = $expectedRepositoryRevision
$baseData = Invoke-RestMethod -Uri 'https://huggingface.co/api/models/Qwen/Qwen3.5-9B/revision/c202236235762e1c871ad0ccb60c8ee5ba337b9a' -TimeoutSec 30
if ($baseData.id -ne 'Qwen/Qwen3.5-9B' -or $baseData.sha -ne $expectedBaseRevision -or
    $baseData.cardData.license -ne 'apache-2.0') {
    throw "Original Qwen model revision/license mismatch: expected $expectedBaseRevision with Apache-2.0, got $($baseData.sha) / $($baseData.cardData.license)"
}
$conversionData = Invoke-RestMethod -Uri "https://api.github.com/repos/ggml-org/llama.cpp/commits/$expectedConversionRevision" -Headers @{ 'User-Agent' = 'BEAN-LYF-M5.1-verifier' } -TimeoutSec 30
if ($conversionData.sha -ne $expectedConversionRevision) { throw 'Conversion backend immutable commit did not resolve to the expected full SHA.' }
$license = [string]$repoData.cardData.license
if ($license -ne 'apache-2.0') {
    throw "The third-party GGUF repository does not declare Apache-2.0 in metadata (found '$license'). Review its license manually; no download occurred."
}
$file = @($repoData.siblings | Where-Object { $_.rfilename -eq 'Qwen3.5-9B-Q4_K_M.gguf' }) | Select-Object -First 1
if (-not $file) { throw 'The pinned repository revision does not list the requested GGUF file.' }
if ($file.lfs.sha256 -ne $expectedFileSha -or [long]$file.lfs.size -le 0) {
    throw "Hub LFS checksum/size metadata does not match the approved RIISHE artifact."
}
$reportedSizeGb = [math]::Round([double]$file.lfs.size / 1e9, 2)
if ($reportedSizeGb -ne $expectedFileSizeDisplayGb) {
    throw "Immutable Hub file size is $reportedSizeGb GB; the approved candidate is 5.78 GB."
}
$readmeResponse = Invoke-WebRequest -Uri "https://huggingface.co/$repo/resolve/$repoRevision/README.md" -TimeoutSec 30
$readme = [string]$readmeResponse.Content
foreach ($requiredEvidence in @('Qwen/Qwen3.5-9B', 'c202236235', '7fe450e19', 'Q4_K_M')) {
    if ($readme -notmatch [regex]::Escape($requiredEvidence)) {
        throw "Pinned conversion README is missing provenance evidence '$requiredEvidence'; no model was downloaded."
    }
}
$readmeBytes = [Text.UTF8Encoding]::new($false).GetBytes($readme)
$sha = [Security.Cryptography.SHA256]::Create()
try { $readmeSha = ([BitConverter]::ToString($sha.ComputeHash($readmeBytes))).Replace('-', '').ToLowerInvariant() }
finally { $sha.Dispose() }
$readmePath = Join-Path $verificationRoot "model-card-$repoRevision.md"
$readmeFile = [IO.File]::Open($readmePath, [IO.FileMode]::CreateNew, [IO.FileAccess]::Write, [IO.FileShare]::Read)
try { $readmeFile.Write($readmeBytes, 0, $readmeBytes.Length) } finally { $readmeFile.Dispose() }
$record = [ordered]@{
    resolved_utc = [DateTime]::UtcNow.ToString('o')
    conversion_repository = $repo
    conversion_revision = $repoRevision
    conversion_license = $license
    gguf_filename = $file.rfilename
    expected_sha256 = $expectedFileSha
    expected_bytes = [long]$file.lfs.size
    expected_size_decimal_gb = $reportedSizeGb
    model_card_sha256 = $readmeSha
    model_card_path = $readmePath
    base_model_repository = 'Qwen/Qwen3.5-9B'
    base_model_revision = $baseData.sha
    base_model_license = 'apache-2.0'
    conversion_backend = 'https://github.com/ggml-org/llama.cpp'
    conversion_backend_revision = $conversionData.sha
    model_card_url = "https://huggingface.co/$repo/tree/$repoRevision"
    source_model_url = "https://huggingface.co/Qwen/Qwen3.5-9B/tree/$($baseData.sha)"
    note = 'Third-party conversion. Review the pinned model card/license manually before passing -AcceptThirdPartyLicense to Install-Model.ps1.'
}
$path = Join-Path $verificationRoot "model-lock-$repoRevision.json"
$stream = [IO.File]::Open($path, [IO.FileMode]::CreateNew, [IO.FileAccess]::Write, [IO.FileShare]::Read)
try {
    $bytes = [Text.UTF8Encoding]::new($false).GetBytes(($record | ConvertTo-Json -Depth 8) + [Environment]::NewLine)
    $stream.Write($bytes, 0, $bytes.Length)
} finally { $stream.Dispose() }
$record | ConvertTo-Json -Depth 8
Write-Host "Saved immutable model lock: $path"
Write-Host "No weights were downloaded. Review provenance and then pass the full conversion_revision to Install-Model.ps1."
