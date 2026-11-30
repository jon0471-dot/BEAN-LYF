[CmdletBinding()]
param(
    [Parameter(Mandatory = $true)][string]$Executable,
    [Parameter(Mandatory = $true)][string]$ModelDirectory,
    [Parameter(Mandatory = $true)][ValidatePattern('^[A-Za-z0-9._-]{1,96}$')][string]$ConversationId,
    [ValidateSet('CPU', 'CUDA')][string]$DeviceMode = 'CUDA',
    [ValidateRange(0, 10000)][int]$GpuLayers = 0,
    [ValidateRange(0, 31)][int]$DeviceIndex = 0,
    [ValidateRange(512, 262144)][int]$ContextSize = 4096
)
$ErrorActionPreference = 'Stop'
if (($DeviceMode -eq 'CPU' -and $GpuLayers -ne 0) -or ($DeviceMode -eq 'CUDA' -and $GpuLayers -lt 1)) {
    throw 'CPU mode requires GpuLayers=0; CUDA mode requires a positive explicit GpuLayers value.'
}
$runtimePath = (Resolve-Path -LiteralPath $Executable).Path
$modelPath = (Resolve-Path -LiteralPath $ModelDirectory).Path
& (Join-Path $PSScriptRoot 'Validate-Model.ps1') -ModelDirectory $modelPath -DeviceMode $DeviceMode -ContextSize $ContextSize
& (Join-Path $PSScriptRoot 'Verify-Runtime.ps1') -Executable $runtimePath -Mode $DeviceMode -DeviceIndex $DeviceIndex
$deviceModeLower = $DeviceMode.ToLowerInvariant()
$verificationRoot = Join-Path $env:LOCALAPPDATA 'BEAN-LYF\verification'
New-Item -ItemType Directory -Force -Path $verificationRoot | Out-Null
$helper = Join-Path $PSScriptRoot 'cancel_chat.py'
& python $helper --data-dir (Join-Path $env:LOCALAPPDATA 'BEAN-LYF\ai') `
    --model-dir $modelPath --llama-server $runtimePath --conversation-id $ConversationId --device-mode $deviceModeLower --device-index $DeviceIndex `
    --gpu-layers $GpuLayers --context-size $ContextSize --verification-dir $verificationRoot
if ($LASTEXITCODE -ne 0) { throw "Graceful cancellation check failed with exit code $LASTEXITCODE. Inspect logs under $verificationRoot." }
