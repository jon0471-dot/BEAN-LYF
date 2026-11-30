[CmdletBinding()]
param(
    [Parameter(Mandatory = $true)][string]$PackageDirectory,
    [Parameter(Mandatory = $true)][string]$ModelDirectory,
    [ValidateSet('CPU', 'CUDA')][string]$DeviceMode = 'CPU',
    [ValidateRange(0, 10000)][int]$GpuLayers = 0,
    [ValidateRange(0, 31)][int]$DeviceIndex = 0,
    [ValidateRange(512, 262144)][int]$ContextSize = 4096,
    [long]$MinimumFreeDiskBytes = 8589934592,
    [switch]$ConfirmNetworkDisconnected
)
$ErrorActionPreference = 'Stop'
if (($DeviceMode -eq 'CPU' -and $GpuLayers -ne 0) -or ($DeviceMode -eq 'CUDA' -and $GpuLayers -lt 1)) {
    throw 'CPU mode requires GpuLayers=0; CUDA mode requires a positive explicit GpuLayers value.'
}
if (-not $ConfirmNetworkDisconnected) {
    throw 'Manually disconnect external networking after installation, then rerun with -ConfirmNetworkDisconnected. No network isolation is performed by this script.'
}
if (-not $env:LOCALAPPDATA) { throw 'LOCALAPPDATA is required for local verification evidence.' }
$verificationRoot = Join-Path $env:LOCALAPPDATA 'BEAN-LYF\verification'
New-Item -ItemType Directory -Force -Path $verificationRoot | Out-Null
$stamp = [DateTime]::UtcNow.ToString('yyyyMMddTHHmmssZ')
$reportPath = Join-Path $verificationRoot "riishe-acceptance-$stamp.json"
$script:stages = [System.Collections.Generic.List[object]]::new()
function Invoke-AcceptanceStage([string]$Name, [scriptblock]$Action) {
    $clock = [Diagnostics.Stopwatch]::StartNew()
    try {
        $detail = & $Action
        $clock.Stop()
        $script:stages.Add([pscustomobject]@{ stage = $Name; status = 'passed'; elapsed_seconds = [math]::Round($clock.Elapsed.TotalSeconds, 3); evidence = $detail })
        return $detail
    } catch {
        $clock.Stop()
        $script:stages.Add([pscustomobject]@{ stage = $Name; status = 'failed'; elapsed_seconds = [math]::Round($clock.Elapsed.TotalSeconds, 3); error = $_.Exception.Message })
        throw
    }
}
function Save-AcceptanceReport([string]$Status, [string]$Failure) {
    $report = [ordered]@{
        schema = 1; completed_utc = [DateTime]::UtcNow.ToString('o'); status = $Status
        capability = if ($Status -eq 'passed') { 'genuine-local-inference-acceptance-passed-for-this-run' } else { 'incomplete-or-blocked-no-completion-claim' }
        device_mode = $DeviceMode; requested_gpu_layers = $GpuLayers; device_index = if ($DeviceMode -eq 'CUDA') { $DeviceIndex } else { $null }
        llama_cpp = [ordered]@{ source_commit = '9fcc40d3d4c42d8187e567243f840899985929e0'; source_tree = '240b2ec6828ead36be45c2b168aa486e41e97880'; build = 'b12854' }
        model_lock = [ordered]@{ repository = 'SoAIHQ/Qwen3.5-9B-GGUF'; revision = '5032137e231885dbd88e43b118c87b804b461a61'; filename = 'Qwen3.5-9B-Q4_K_M.gguf'; sha256 = 'ef6f244d63abcba4f8d30b7cbd9369e9e798fc33cf21109889373f59af329c93' }
        stages = @($script:stages); failure = $Failure
        limitations = @('CPU/CUDA build and device enumeration are not model inference.', 'A passing resource preflight is not a fit guarantee.', 'The script does not perform OS-level network isolation.', 'Genuine acceptance requires the exact locked artifact to load and generate real RIISHE tokens, including contextual follow-up.')
    }
    $json = $report | ConvertTo-Json -Depth 14
    [IO.File]::WriteAllText($reportPath, $json + [Environment]::NewLine, [Text.UTF8Encoding]::new($false))
    Write-Host "Structured acceptance record: $reportPath"
}
$failureMessage = ''
try {
    $preflightPath = Invoke-AcceptanceStage 'hardware-preflight' {
        & (Join-Path $PSScriptRoot 'Preflight.ps1') -ModelRoot (Split-Path -Parent ([IO.Path]::GetFullPath($ModelDirectory))) -MinimumFreeDiskBytes $MinimumFreeDiskBytes | Out-Null
        (Get-ChildItem -LiteralPath $verificationRoot -Filter 'hardware-preflight-*.json' -File | Sort-Object LastWriteTimeUtc -Descending | Select-Object -First 1).FullName
    }
    if (-not $preflightPath -or -not (Test-Path -LiteralPath $preflightPath -PathType Leaf)) { throw 'Hardware preflight returned no saved snapshot.' }

    $null = Invoke-AcceptanceStage 'exact-locked-model-sha-and-gguf-identity' {
        & (Join-Path $PSScriptRoot 'Validate-Model.ps1') -ModelDirectory $ModelDirectory -DeviceMode $DeviceMode -ContextSize $ContextSize | Out-Null
        $manifest = Get-Content -LiteralPath (Join-Path $ModelDirectory 'model.bean-model.json') -Raw | ConvertFrom-Json
        if ($manifest.version -ne '5032137e231885dbd88e43b118c87b804b461a61' -or $manifest.sha256 -ne 'ef6f244d63abcba4f8d30b7cbd9369e9e798fc33cf21109889373f59af329c93') {
            throw 'Installed manifest differs from the locked RIISHE model identity.'
        }
        [ordered]@{ manifest = (Join-Path (Resolve-Path $ModelDirectory).Path 'model.bean-model.json'); verified_sha256 = $manifest.sha256; revision = $manifest.version }
    }

    $runtimeEvidence = Invoke-AcceptanceStage 'runtime-package-dependencies-and-pinned-identity' {
        $output = & (Join-Path $PSScriptRoot 'Test-RuntimePackage.ps1') -PackageDirectory $PackageDirectory -Mode $DeviceMode -DeviceIndex $DeviceIndex | Out-String
        $packageCheck = $output | ConvertFrom-Json
        $path = Join-Path (Resolve-Path $PackageDirectory).Path 'llama-server.exe'
        $null = & (Join-Path $PSScriptRoot 'Verify-Runtime.ps1') -Executable $path -Mode $DeviceMode -DeviceIndex $DeviceIndex
        [ordered]@{ executable = $path; package_check = $packageCheck }
    }
    $runtimePath = $runtimeEvidence.executable

    $null = Invoke-AcceptanceStage 'conservative-measured-resource-preflight' {
        $resourceOutput = & (Join-Path $PSScriptRoot 'Test-Riishe-Resources.ps1') -ModelDirectory $ModelDirectory `
            -HardwareSnapshot $preflightPath -DeviceMode $DeviceMode -DeviceIndex $DeviceIndex | Out-String
        $resourceOutput | ConvertFrom-Json
    }

    $null = Invoke-AcceptanceStage 'real-riishe-token-stream-contextual-followup-and-lifecycle' {
        & (Join-Path $PSScriptRoot 'Test-Riishe-E2E.ps1') -Executable $runtimePath -ModelDirectory $ModelDirectory `
            -DeviceMode $DeviceMode -GpuLayers $GpuLayers -DeviceIndex $DeviceIndex -ContextSize $ContextSize `
            -ConfirmNetworkDisconnected
        $latest = Get-ChildItem -LiteralPath $verificationRoot -Filter 'riishe-e2e-*.json' -File |
            Sort-Object LastWriteTimeUtc -Descending | Select-Object -First 1
        if (-not $latest) { throw 'E2E suite returned without its structured inference evidence record.' }
        $latest.FullName
    }
    Save-AcceptanceReport 'passed' ''
} catch {
    $failureMessage = $_.Exception.Message
    try { Save-AcceptanceReport 'blocked-or-failed' $failureMessage } catch { Write-Warning "Could not save acceptance evidence: $($_.Exception.Message)" }
    throw
}
