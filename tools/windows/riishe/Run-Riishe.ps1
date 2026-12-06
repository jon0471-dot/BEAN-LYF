[CmdletBinding()]
param(
    [Parameter(Mandatory = $true)][string]$Executable,
    [Parameter(Mandatory = $true)][string]$ModelDirectory,
    [Parameter(Mandatory = $true)][ValidateNotNullOrEmpty()][string]$Prompt,
    [Parameter(Mandatory = $true)][ValidatePattern('^[A-Za-z0-9._-]{1,96}$')][string]$ConversationId,
    [ValidateSet('CPU', 'CUDA')][string]$DeviceMode = 'CUDA',
    [ValidateRange(0, 10000)][int]$GpuLayers = 0,
    [ValidateRange(0, 31)][int]$DeviceIndex = 0,
    [ValidateRange(512, 262144)][int]$ContextSize = 4096,
    [ValidateRange(1, 32768)][int]$MaxTokens = 256,
    [ValidateRange(0.1, 1800)][double]$TimeoutSeconds = 180,
    [switch]$PersistHistory
)
$ErrorActionPreference = 'Stop'
if ($DeviceMode -eq 'CUDA' -and $GpuLayers -lt 1) {
    throw 'CUDA mode requires an explicit positive GpuLayers value; no CPU fallback will be selected.'
}
if ($DeviceMode -eq 'CPU' -and $GpuLayers -ne 0) {
    throw 'CPU mode requires GpuLayers=0; no implicit device change will be selected.'
}
if (-not (Test-Path -LiteralPath $Executable -PathType Leaf)) {
    throw "llama-server executable was not found: $Executable"
}
if (-not (Test-Path -LiteralPath $ModelDirectory -PathType Container)) {
    throw "Model directory was not found: $ModelDirectory"
}
$runtimePath = (Resolve-Path -LiteralPath $Executable).Path
$modelPath = (Resolve-Path -LiteralPath $ModelDirectory).Path
if ([IO.Path]::GetFileName($runtimePath) -ne 'llama-server.exe') { throw 'Executable must be the verified llama-server.exe path.' }
& (Join-Path $PSScriptRoot 'Validate-Model.ps1') -ModelDirectory $modelPath -DeviceMode $DeviceMode -ContextSize $ContextSize
& (Join-Path $PSScriptRoot 'Verify-Runtime.ps1') -Executable $runtimePath -Mode $DeviceMode -DeviceIndex $DeviceIndex
$beanAi = Get-Command bean-ai -ErrorAction SilentlyContinue
if (-not $beanAi) { throw 'bean-ai is not installed in this PowerShell environment. See the Windows installation guide.' }
if ($beanAi.CommandType -ne 'Application' -or [string]::IsNullOrWhiteSpace([string]$beanAi.Source) -or
    -not (Test-Path -LiteralPath $beanAi.Source -PathType Leaf)) {
    throw "bean-ai must resolve to an installed native executable; resolved command type/path was $($beanAi.CommandType) '$($beanAi.Source)'."
}
$verificationRoot = Join-Path $env:LOCALAPPDATA 'BEAN-LYF\verification'
New-Item -ItemType Directory -Force -Path $verificationRoot | Out-Null
$stamp = [DateTime]::UtcNow.ToString('yyyyMMddTHHmmssZ')
$transcriptPath = Join-Path $verificationRoot "riishe-$stamp.log"
$dataRoot = Join-Path $env:LOCALAPPDATA 'BEAN-LYF\ai'
$chatArgs = @(
    'chat', '--data-dir', $dataRoot, '--model-dir', $modelPath,
    '--llama-server', $runtimePath, '--device-mode', $DeviceMode.ToLowerInvariant(),
    '--runtime-log-dir', $verificationRoot,
    '--context-size', "$ContextSize", '--gpu-layers', "$GpuLayers", '--device-index', "$DeviceIndex",
    '--conversation-id', $ConversationId, '--model-id', 'riishe-qwen35-9b-q4km',
    '--prompt', $Prompt, '--max-tokens', "$MaxTokens", '--timeout', "$TimeoutSeconds"
)
if ($PersistHistory) { $chatArgs += '--persist-history' }
Write-Host "BEAN LYF will own a loopback-only llama-server for this single turn and shut it down on completion/cancellation."
Write-Host "Do not include secrets in prompts; the local transcript contains command and model output."
$nativeExitCode = $null
$global:LASTEXITCODE = $null
Start-Transcript -LiteralPath $transcriptPath -NoClobber | Out-Null
try {
    $argumentsJson = ConvertTo-Json -InputObject ([string[]]$chatArgs) -Compress
    Write-Host "BEAN_AI_ARGUMENTS_JSON=$argumentsJson"
    $savedErrorActionPreference = $ErrorActionPreference
    $hasNativeExitPreference = Test-Path Variable:PSNativeCommandUseErrorActionPreference
    if ($hasNativeExitPreference) { $savedNativeExitPreference = $PSNativeCommandUseErrorActionPreference }
    try {
        # CLI completion metadata is intentionally written to stderr; keep it visible without
        # letting PowerShell's Stop preference prevent capture of the process exit code.
        $ErrorActionPreference = 'Continue'
        if ($hasNativeExitPreference) { $PSNativeCommandUseErrorActionPreference = $false }
        # Splat the string array directly: paths and prompts containing spaces stay single argv entries.
        & $beanAi.Source @chatArgs
        $nativeExitCode = [int]$LASTEXITCODE
    } finally {
        $ErrorActionPreference = $savedErrorActionPreference
        if ($hasNativeExitPreference) { $PSNativeCommandUseErrorActionPreference = $savedNativeExitPreference }
    }
    Write-Host "BEAN_AI_NATIVE_EXIT_CODE=$nativeExitCode"
} finally {
    Stop-Transcript | Out-Null
}
if ($null -eq $nativeExitCode) {
    throw "bean-ai did not return a native process exit code. See $transcriptPath"
}
# Preserve the actual child-process status for callers that invoke this script with `&`.
$global:LASTEXITCODE = $nativeExitCode
if ($nativeExitCode -ne 0) {
    throw "bean-ai chat failed with native exit code $nativeExitCode. See $transcriptPath"
}
Write-Host "Local transcript: $transcriptPath"
