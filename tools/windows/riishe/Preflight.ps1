[CmdletBinding()]
param(
    [string]$ModelRoot = (Join-Path $env:LOCALAPPDATA 'BEAN-LYF\models'),
    [long]$MinimumFreeDiskBytes = 8589934592,
    [switch]$RequireCuda
)
$ErrorActionPreference = 'Stop'
if (-not $env:LOCALAPPDATA) { throw 'LOCALAPPDATA is required.' }
if ($MinimumFreeDiskBytes -lt 1) { throw 'MinimumFreeDiskBytes must be positive.' }
$ModelRoot = [IO.Path]::GetFullPath($ModelRoot)
$repoRoot = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..\..\..'))
if ($ModelRoot.Equals($repoRoot, [StringComparison]::OrdinalIgnoreCase) -or
    $ModelRoot.StartsWith($repoRoot.TrimEnd('\') + '\', [StringComparison]::OrdinalIgnoreCase)) {
    throw 'ModelRoot must be outside the Git checkout.'
}
$verificationRoot = Join-Path $env:LOCALAPPDATA 'BEAN-LYF\verification'
New-Item -ItemType Directory -Force -Path $verificationRoot | Out-Null
New-Item -ItemType Directory -Force -Path $ModelRoot | Out-Null

$cpu = Get-CimInstance Win32_Processor | Select-Object -First 1
$computer = Get-CimInstance Win32_ComputerSystem
$os = Get-CimInstance Win32_OperatingSystem
$driveRoot = [IO.Path]::GetPathRoot($ModelRoot)
$drive = New-Object System.IO.DriveInfo($driveRoot)
$nvidiaSmi = Get-Command nvidia-smi -ErrorAction SilentlyContinue
$gpus = @()
$cudaCompatibility = $null
$cudaToolkitVersion = $null
$cudaDriverCompatible = $null
$driverHeader = $null
if ($nvidiaSmi) {
    $rows = & $nvidiaSmi.Source '--query-gpu=name,memory.total,memory.free,driver_version' '--format=csv,noheader,nounits'
    if ($LASTEXITCODE -ne 0) { throw 'nvidia-smi GPU inventory query failed.' }
    foreach ($row in $rows) {
        $parts = $row -split ',', 4 | ForEach-Object { $_.Trim() }
        if ($parts.Count -ne 4 -or $parts[1] -notmatch '^\d+$' -or $parts[2] -notmatch '^\d+$') {
            throw "Could not parse nvidia-smi inventory row: $row"
        }
        $gpus += [pscustomobject]@{
            name = $parts[0]
            total_vram_bytes = [long]$parts[1] * 1MB
            free_vram_bytes = [long]$parts[2] * 1MB
            driver_version = $parts[3]
        }
    }
    $driverHeader = (& $nvidiaSmi.Source 2>&1 | Out-String)
    if ($LASTEXITCODE -ne 0) { throw 'nvidia-smi driver/CUDA compatibility query failed.' }
    if ($driverHeader -match 'CUDA Version:\s*([0-9]+(?:\.[0-9]+)*)') {
        $cudaCompatibility = $Matches[1]
    }
}
$nvcc = Get-Command nvcc -ErrorAction SilentlyContinue
if ($nvcc) {
    $nvccOutput = & $nvcc.Source '--version' 2>&1 | Out-String
    if ($LASTEXITCODE -ne 0) { throw 'CUDA Toolkit nvcc version query failed.' }
    if ($nvccOutput -match 'release\s+([0-9]+(?:\.[0-9]+)*)') {
        $cudaToolkitVersion = $Matches[1]
    } else {
        throw 'Could not parse CUDA Toolkit version from nvcc --version.'
    }
}
if ($cudaCompatibility -and $cudaToolkitVersion) {
    $cudaDriverCompatible = ([version]$cudaToolkitVersion -le [version]$cudaCompatibility)
}
$beanAi = Get-Command bean-ai -ErrorAction SilentlyContinue
$beanAiHardware = $null
if ($beanAi) {
    $hardwareJson = & $beanAi.Source hardware | Out-String
    if ($LASTEXITCODE -ne 0) { throw 'bean-ai hardware inventory failed.' }
    $beanAiHardware = $hardwareJson | ConvertFrom-Json
}
$report = [ordered]@{
    captured_utc = [DateTime]::UtcNow.ToString('o')
    computer_name = $env:COMPUTERNAME
    cpu_model = $cpu.Name
    logical_processors = [int]$computer.NumberOfLogicalProcessors
    total_ram_bytes = [long]$computer.TotalPhysicalMemory
    available_ram_bytes = [long]$os.FreePhysicalMemory * 1KB
    gpus = $gpus
    cuda_compatibility_version = $cudaCompatibility
    cuda_toolkit_version = $cudaToolkitVersion
    cuda_driver_toolkit_compatible = $cudaDriverCompatible
    model_volume = $driveRoot
    model_volume_free_bytes = [long]$drive.AvailableFreeSpace
    minimum_free_disk_required_bytes = $MinimumFreeDiskBytes
    bean_ai_hardware = $beanAiHardware
    runtime_detected = [bool](Get-Command llama-server -ErrorAction SilentlyContinue)
}
$stamp = [DateTime]::UtcNow.ToString('yyyyMMddTHHmmssZ')
$reportPath = Join-Path $verificationRoot "hardware-preflight-$stamp.json"
$stream = [IO.File]::Open($reportPath, [IO.FileMode]::CreateNew, [IO.FileAccess]::Write, [IO.FileShare]::Read)
try {
    $json = $report | ConvertTo-Json -Depth 8
    $bytes = [Text.UTF8Encoding]::new($false).GetBytes($json + [Environment]::NewLine)
    $stream.Write($bytes, 0, $bytes.Length)
} finally { $stream.Dispose() }
$report | ConvertTo-Json -Depth 8
Write-Host "Saved local report: $reportPath"
if ($drive.AvailableFreeSpace -lt $MinimumFreeDiskBytes) { throw "Insufficient free space on $driveRoot; no model download was attempted." }
if ($RequireCuda -and ($gpus.Count -eq 0 -or -not $cudaCompatibility -or -not $cudaToolkitVersion)) {
    throw 'CUDA preflight needs an NVIDIA GPU, reported driver CUDA compatibility, and nvcc Toolkit version; no download/runtime was started.'
}
if ($RequireCuda -and $cudaDriverCompatible -ne $true) {
    throw "CUDA Toolkit $cudaToolkitVersion is not proven compatible with driver CUDA level $cudaCompatibility; no build or model download was started."
}
