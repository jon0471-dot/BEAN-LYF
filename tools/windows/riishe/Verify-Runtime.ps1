[CmdletBinding()]
param(
    [Parameter(Mandatory = $true)][string]$Executable,
    [ValidateSet('CPU', 'CUDA')][string]$Mode = 'CUDA',
    [ValidateRange(0, 31)][int]$DeviceIndex = 0
)
$ErrorActionPreference = 'Stop'
$expectedCommit = '9fcc40d3d4c42d8187e567243f840899985929e0'
$exePath = (Resolve-Path -LiteralPath $Executable).Path
if (-not (Test-Path -LiteralPath $exePath -PathType Leaf) -or [IO.Path]::GetExtension($exePath) -ne '.exe') {
    throw 'Executable must resolve to a local llama-server.exe file.'
}
$verificationRoot = Join-Path $env:LOCALAPPDATA 'BEAN-LYF\verification'
New-Item -ItemType Directory -Force -Path $verificationRoot | Out-Null
$stamp = [DateTime]::UtcNow.ToString('yyyyMMddTHHmmssZ')
$version = (& $exePath --version 2>&1 | Out-String).Trim()
if ($LASTEXITCODE -ne 0) { throw "llama-server --version failed: $version" }
if ($version -notmatch '(?:\bb12854(?:\D|$)|\bbuild\s+12854(?:\D|$))' -or $version -notmatch '9fcc40d') {
    throw "Runtime pin mismatch. Required b12854 from $expectedCommit; got: $version"
}
$executableSha256 = (Get-FileHash -LiteralPath $exePath -Algorithm SHA256).Hash.ToLowerInvariant()
$matchingBuildRecord = $null
foreach ($candidate in (Get-ChildItem -LiteralPath $verificationRoot -Filter 'runtime-build-*.json' -File -ErrorAction SilentlyContinue |
        Sort-Object LastWriteTimeUtc -Descending)) {
    try {
        $record = Get-Content -LiteralPath $candidate.FullName -Raw | ConvertFrom-Json
        if ($record.source_commit -eq $expectedCommit -and
            [IO.Path]::GetFullPath([string]$record.executable) -eq [IO.Path]::GetFullPath($exePath)) {
            $matchingBuildRecord = $record
            break
        }
    } catch { continue }
}
if ($matchingBuildRecord -and $matchingBuildRecord.executable_sha256 -ne $executableSha256) {
    throw 'Runtime executable SHA-256 differs from the successful pinned build record; refusing the modified binary.'
}
$deviceOutput = $null
if ($Mode -eq 'CUDA') {
    $deviceOutput = (& $exePath --list-devices 2>&1 | Out-String)
    if ($LASTEXITCODE -ne 0) { throw "llama-server --list-devices failed: $deviceOutput" }
    if ($deviceOutput -notmatch "(?m)^\s*CUDA$DeviceIndex\s*:") {
        throw "Pinned CUDA device CUDA$DeviceIndex is not exposed by this binary. No fallback was attempted."
    }
    if (-not (Get-Command nvidia-smi -ErrorAction SilentlyContinue)) { throw 'nvidia-smi is required for CUDA verification.' }
    $gpu = & nvidia-smi '--query-gpu=name,memory.total,memory.free,driver_version' '--format=csv,noheader,nounits'
    if ($LASTEXITCODE -ne 0) { throw 'nvidia-smi inventory failed.' }
}
$record = [ordered]@{
    verified_utc = [DateTime]::UtcNow.ToString('o')
    executable = $exePath
    mode = $Mode
    expected_source_commit = $expectedCommit
    executable_sha256 = $executableSha256
    matched_build_record = [bool]$matchingBuildRecord
    version_output = $version
    device_index = if ($Mode -eq 'CUDA') { $DeviceIndex } else { $null }
    llama_devices = $deviceOutput
    nvidia_smi = if ($Mode -eq 'CUDA') { @($gpu) } else { $null }
    model_props_verified = $false
    note = 'Model path, /health and /props are verified during bean-ai chat startup; this script does not claim a model load.'
}
$recordPath = Join-Path $verificationRoot "runtime-verify-$stamp.json"
$stream = [IO.File]::Open($recordPath, [IO.FileMode]::CreateNew, [IO.FileAccess]::Write, [IO.FileShare]::Read)
try {
    $bytes = [Text.UTF8Encoding]::new($false).GetBytes(($record | ConvertTo-Json -Depth 6) + [Environment]::NewLine)
    $stream.Write($bytes, 0, $bytes.Length)
} finally { $stream.Dispose() }
$record | ConvertTo-Json -Depth 6
Write-Host "Saved local verification record: $recordPath"
