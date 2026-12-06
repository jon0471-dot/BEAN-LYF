[CmdletBinding()]
param(
    [Parameter(Mandatory = $true)][string]$ModelDirectory,
    [Parameter(Mandatory = $true)][string]$HardwareSnapshot,
    [ValidateSet('CPU', 'CUDA')][string]$DeviceMode = 'CPU',
    [ValidateRange(0, 31)][int]$DeviceIndex = 0
)
$ErrorActionPreference = 'Stop'
$modelRoot = (Resolve-Path -LiteralPath $ModelDirectory).Path
$hardwarePath = (Resolve-Path -LiteralPath $HardwareSnapshot).Path
$manifest = Get-Content -LiteralPath (Join-Path $modelRoot 'model.bean-model.json') -Raw | ConvertFrom-Json
$hardware = Get-Content -LiteralPath $hardwarePath -Raw | ConvertFrom-Json
$modelPath = Join-Path $modelRoot ([string]$manifest.model_file)
$modelBytes = [long](Get-Item -LiteralPath $modelPath).Length
$ramAvailable = [long]$hardware.available_ram_bytes
if ($ramAvailable -le 0) { throw 'Available RAM is unknown; conservative resource preflight cannot pass.' }
$ramRequired = [long]$manifest.minimum_ram_bytes
if ($DeviceMode -eq 'CPU') {
    # Planning margin, not a fit guarantee: 1.5x GGUF size plus 2 GiB for runtime/context overhead.
    $ramRequired = [Math]::Max($ramRequired, [long][Math]::Ceiling($modelBytes * 1.5) + 2GB)
    $ramPass = $ramAvailable -ge $ramRequired
    $vramAvailable = $null; $vramRequired = 0L; $gpu = $null; $vramPass = $true
} else {
    if (@($hardware.gpus).Count -le $DeviceIndex) { throw "Selected CUDA device index $DeviceIndex is not present in the preflight inventory." }
    $gpu = $hardware.gpus[$DeviceIndex]
    if ($gpu.vendor -ne 'nvidia' -or $null -eq $gpu.free_vram_bytes) { throw 'Selected CUDA device has no measured NVIDIA free-VRAM value.' }
    $ramRequired = [long]$manifest.minimum_ram_bytes + 1GB
    $vramAvailable = [long]$gpu.free_vram_bytes
    $vramRequired = [long]$manifest.minimum_vram_bytes + 1GB
    $ramPass = $ramAvailable -ge $ramRequired
    $vramPass = $vramAvailable -ge $vramRequired
}
$record = [ordered]@{
    checked_utc = [DateTime]::UtcNow.ToString('o'); device_mode = $DeviceMode; device_index = if ($DeviceMode -eq 'CUDA') { $DeviceIndex } else { $null }
    hardware_snapshot = $hardwarePath; model_manifest = (Join-Path $modelRoot 'model.bean-model.json')
    model_sha256_from_verified_manifest = $manifest.sha256; model_bytes = $modelBytes
    available_ram_bytes = $ramAvailable; estimated_ram_required_bytes = $ramRequired; ram_threshold_passed = $ramPass
    gpu_name = if ($gpu) { $gpu.name } else { $null }; available_vram_bytes = $vramAvailable
    estimated_vram_required_bytes = $vramRequired; vram_threshold_passed = $vramPass
    result = if ($ramPass -and $vramPass) { 'measured-thresholds-pass-no-fit-guarantee' } else { 'blocked-insufficient-or-unknown-resources' }
    note = 'Preflight uses current measured availability plus conservative planning margins. A pass is not a guarantee of model load, stability, speed, or quality.'
}
$record | ConvertTo-Json -Depth 7
if (-not $ramPass -or -not $vramPass) { throw "Resource preflight blocked: measured resources do not meet the conservative $DeviceMode thresholds. No inference or model download was attempted." }
