[CmdletBinding()]
param(
    [Parameter(Mandatory = $true)][string]$PackageDirectory,
    [ValidateSet('CPU', 'CUDA')][string]$Mode = 'CPU',
    [ValidateRange(0, 31)][int]$DeviceIndex = 0
)
$ErrorActionPreference = 'Stop'
$root = (Resolve-Path -LiteralPath $PackageDirectory).Path
$recordPath = Join-Path $root 'runtime-package.json'
if (-not (Test-Path -LiteralPath $recordPath -PathType Leaf)) { throw 'Runtime package is missing runtime-package.json.' }
$record = Get-Content -LiteralPath $recordPath -Raw | ConvertFrom-Json
if ($record.schema -ne 1 -or $record.source_commit -ne '9fcc40d3d4c42d8187e567243f840899985929e0' -or
    $record.source_tree -ne '240b2ec6828ead36be45c2b168aa486e41e97880' -or
    $record.build_number -ne 'b12854' -or $record.mode -ne $Mode -or $record.inference_verified -ne $false) {
    throw 'Runtime package provenance, selected mode, or capability claims are invalid.'
}
if (-not ($record.files | Where-Object { $_.name -eq 'llama-server.exe' })) { throw 'Package inventory does not contain llama-server.exe.' }
foreach ($entry in $record.files) {
    if ([IO.Path]::GetFileName([string]$entry.name) -ne $entry.name) { throw "Unsafe package inventory path: $($entry.name)" }
    $path = Join-Path $root $entry.name
    if (-not (Test-Path -LiteralPath $path -PathType Leaf)) { throw "Packaged runtime dependency is missing: $($entry.name)" }
    $item = Get-Item -LiteralPath $path
    $actual = (Get-FileHash -LiteralPath $path -Algorithm SHA256).Hash.ToLowerInvariant()
    if ([long]$item.Length -ne [long]$entry.bytes -or $actual -ne $entry.sha256) { throw "Packaged file integrity mismatch: $($entry.name)" }
}
$listed = @(Get-ChildItem -LiteralPath $root -File | Where-Object { $_.Name -ne 'runtime-package.json' } | ForEach-Object Name | Sort-Object)
$recorded = @($record.files | ForEach-Object { [string]$_.name } | Sort-Object)
if ((Compare-Object -ReferenceObject $recorded -DifferenceObject $listed)) { throw 'Runtime package contains unrecorded files or omits an inventory entry.' }
$exe = Join-Path $root 'llama-server.exe'
$version = (& $exe --version 2>&1 | Out-String).Trim()
if ($LASTEXITCODE -ne 0 -or $version -notmatch '(?:\bb12854(?:\D|$)|\bbuild\s+12854(?:\D|$))' -or $version -notmatch '9fcc40d') {
    throw "Packaged executable/dependency load check failed: $version"
}
$devices = $null
if ($Mode -eq 'CUDA') {
    $devices = (& $exe --list-devices 2>&1 | Out-String)
    if ($LASTEXITCODE -ne 0 -or $devices -notmatch "(?m)^\s*CUDA$DeviceIndex\s*:") {
        throw "Packaged runtime did not expose CUDA$DeviceIndex; no fallback was attempted."
    }
}
[pscustomobject]@{
    status = 'verified'; mode = $Mode; source_commit = $record.source_commit; source_tree = $record.source_tree
    build_number = $record.build_number; package_directory = $root; executable_sha256 = $record.executable_sha256
    dependency_dll_count = @($record.dependency_files).Count; dependency_files_hashed = $true
    version_output = $version; cuda_device_index = if ($Mode -eq 'CUDA') { $DeviceIndex } else { $null }
    cuda_device_enumeration = $devices; model_load_verified = $false; inference_verified = $false
} | ConvertTo-Json -Depth 6
