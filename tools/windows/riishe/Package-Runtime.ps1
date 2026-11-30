[CmdletBinding()]
param(
    [Parameter(Mandatory = $true)][string]$Executable,
    [Parameter(Mandatory = $true)][string]$Destination,
    [ValidateSet('CPU', 'CUDA')][string]$Mode = 'CPU',
    [ValidateRange(0, 31)][int]$DeviceIndex = 0
)
$ErrorActionPreference = 'Stop'
$expectedCommit = '9fcc40d3d4c42d8187e567243f840899985929e0'
$expectedTree = '240b2ec6828ead36be45c2b168aa486e41e97880'
$source = (Resolve-Path -LiteralPath $Executable).Path
if ([IO.Path]::GetFileName($source) -ne 'llama-server.exe') { throw 'Package source must be llama-server.exe.' }
$buildRecordFile = Get-ChildItem -LiteralPath (Join-Path $env:LOCALAPPDATA 'BEAN-LYF\verification') `
    -Filter 'runtime-build-*.json' -File -ErrorAction SilentlyContinue |
    Sort-Object LastWriteTimeUtc -Descending | Where-Object {
        try {
            $r = Get-Content -LiteralPath $_.FullName -Raw | ConvertFrom-Json
            $r.source_commit -eq $expectedCommit -and [IO.Path]::GetFullPath([string]$r.executable) -eq [IO.Path]::GetFullPath($source)
        } catch { $false }
    } | Select-Object -First 1
if (-not $buildRecordFile) { throw 'No matching successful pinned-source build record exists for this executable.' }
$buildRecord = Get-Content -LiteralPath $buildRecordFile.FullName -Raw | ConvertFrom-Json
if ($buildRecord.source_tree -ne $expectedTree -or $buildRecord.mode -ne $Mode) { throw 'Build record source tree or CPU/CUDA mode mismatch.' }
$sourceSha256 = (Get-FileHash -LiteralPath $source -Algorithm SHA256).Hash.ToLowerInvariant()
if ($sourceSha256 -ne $buildRecord.executable_sha256) { throw 'Build executable changed after the successful pinned build record; refusing to package it.' }
$destination = [IO.Path]::GetFullPath($Destination)
if (Test-Path -LiteralPath $destination) { throw "Refusing to overwrite existing runtime package: $destination" }
$stage = "$destination.staging-$([guid]::NewGuid().ToString('N'))"
try {
    New-Item -ItemType Directory -Path $stage | Out-Null
    # Ship the executable and every adjacent DLL from this exact CMake build output.
    $files = @((Get-Item -LiteralPath $source)) + @(Get-ChildItem -LiteralPath (Split-Path -Parent $source) -Filter '*.dll' -File)
    foreach ($file in $files) { Copy-Item -LiteralPath $file.FullName -Destination (Join-Path $stage $file.Name) }
    $packagedExe = Join-Path $stage 'llama-server.exe'
    $version = (& $packagedExe --version 2>&1 | Out-String).Trim()
    if ($LASTEXITCODE -ne 0 -or $version -notmatch '(?:\bb12854(?:\D|$)|\bbuild\s+12854(?:\D|$))' -or $version -notmatch '9fcc40d') {
        throw "Packaged executable failed its pinned version/dependency load check: $version"
    }
    $deviceOutput = $null
    if ($Mode -eq 'CUDA') {
        $deviceOutput = (& $packagedExe --list-devices 2>&1 | Out-String)
        if ($LASTEXITCODE -ne 0 -or $deviceOutput -notmatch "(?m)^\s*CUDA$DeviceIndex\s*:") {
            throw "Packaged CUDA runtime cannot enumerate CUDA$DeviceIndex. No fallback was attempted."
        }
    }
    $inventory = @($files | Sort-Object Name | ForEach-Object {
        [ordered]@{ name = $_.Name; bytes = [long]$_.Length; sha256 = (Get-FileHash -LiteralPath (Join-Path $stage $_.Name) -Algorithm SHA256).Hash.ToLowerInvariant() }
    })
    $record = [ordered]@{
        schema = 1; packaged_utc = [DateTime]::UtcNow.ToString('o'); mode = $Mode
        source_commit = $expectedCommit; source_tree = $expectedTree; build_number = 'b12854'
        build_record = $buildRecordFile.FullName; build_configuration = $buildRecord.configuration
        executable = 'llama-server.exe'; executable_sha256 = (Get-FileHash -LiteralPath $packagedExe -Algorithm SHA256).Hash.ToLowerInvariant()
        version_output = $version; dependency_files = @($inventory | Where-Object { $_.name -like '*.dll' })
        files = $inventory; cuda_device_index = if ($Mode -eq 'CUDA') { $DeviceIndex } else { $null }
        cuda_device_enumeration = $deviceOutput; inference_verified = $false
    }
    $record | ConvertTo-Json -Depth 8 | Set-Content -LiteralPath (Join-Path $stage 'runtime-package.json') -Encoding UTF8
    [IO.Directory]::Move($stage, $destination)
    Write-Output (Get-Content -LiteralPath (Join-Path $destination 'runtime-package.json') -Raw)
    Write-Host "Pinned llama.cpp runtime package created: $destination"
} catch {
    if (Test-Path -LiteralPath $stage) { Remove-Item -LiteralPath $stage -Recurse -Force }
    throw
}
