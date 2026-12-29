# Assemble exactly the Windows release files. Never include a profile, model cache or checkout.
[CmdletBinding()]
param([Parameter(Mandatory)][string]$Destination)
$ErrorActionPreference = 'Stop'
$root = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..\..')).Path
$release = Join-Path $root 'app\src-tauri\target\release'
$files = [ordered]@{
    'Start-Local.ps1' = Join-Path $PSScriptRoot 'Start-BeanLyf.ps1'
    'START-HERE.txt' = Join-Path $PSScriptRoot 'START-HERE.txt'
}
foreach ($name in 'bean-lyf-desktop.exe', 'bean-brain.exe', 'bean-profile.exe') {
    $files[$name] = Join-Path $release $name
}
foreach ($name in 'PET_STUDIO.md', 'CREATION_FIDELITY.md', 'LIVING_COMPANION.md', 'PET_CHAT.md', 'NATIVE_MODELS.md', 'WINDOWS_NATIVE_ACCEPTANCE.md', 'WINDOWS_CONTROL.md', 'PROFILE_BACKUP.md', 'BRAIN.md', 'NGRAM_TRAINING.md') {
    $files[$name] = Join-Path (Join-Path $root 'docs') $name
}
foreach ($source in $files.Values) {
    if (-not (Test-Path -LiteralPath $source -PathType Leaf)) { throw "Missing release file $source" }
}
if (Test-Path -LiteralPath $Destination) { throw 'Choose a new output folder.' }
$folder = (New-Item -ItemType Directory -Path $Destination).FullName
$hashes = foreach ($pair in $files.GetEnumerator()) {
    $copy = Join-Path $folder $pair.Key
    [IO.File]::Copy($pair.Value, $copy, $false)
    $hash = (Get-FileHash -LiteralPath $copy -Algorithm SHA256).Hash
    if ($hash -ne (Get-FileHash -LiteralPath $pair.Value -Algorithm SHA256).Hash) {
        throw "Release copy mismatch for $($pair.Key)"
    }
    "$($hash.ToLowerInvariant())  $($pair.Key)"
}
$hashes | Set-Content -LiteralPath (Join-Path $folder 'SHA256SUMS.txt') -Encoding ascii
& (Join-Path $folder 'Start-Local.ps1') -CheckOnly
