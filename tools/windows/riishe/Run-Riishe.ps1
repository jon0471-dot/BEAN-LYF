[CmdletBinding()]
param(
    [Parameter(Mandatory = $true)][string]$Executable,
    [Parameter(Mandatory = $true)][string]$ModelDirectory,
    [Parameter(Mandatory = $true)][ValidateNotNullOrEmpty()][string]$Prompt,
    [Parameter(Mandatory = $true)][ValidatePattern('^[A-Za-z0-9._-]{1,96}$')][string]$ConversationId,
    [Parameter(Mandatory = $true)][ValidateRange(1, 10000)][int]$GpuLayers,
    [ValidateRange(0, 31)][int]$DeviceIndex = 0,
    [ValidateRange(512, 262144)][int]$ContextSize = 4096,
    [ValidateRange(1, 32768)][int]$MaxTokens = 256,
    [ValidateRange(0.1, 1800)][double]$TimeoutSeconds = 180,
    [switch]$PersistHistory
)
$ErrorActionPreference = 'Stop'
$runtimePath = (Resolve-Path -LiteralPath $Executable).Path
$modelPath = (Resolve-Path -LiteralPath $ModelDirectory).Path
if ([IO.Path]::GetFileName($runtimePath) -ne 'llama-server.exe') { throw 'Executable must be the verified llama-server.exe path.' }
& (Join-Path $PSScriptRoot 'Validate-Model.ps1') -ModelDirectory $modelPath -ContextSize $ContextSize
& (Join-Path $PSScriptRoot 'Verify-Runtime.ps1') -Executable $runtimePath -Mode CUDA -DeviceIndex $DeviceIndex
$beanAi = Get-Command bean-ai -ErrorAction SilentlyContinue
if (-not $beanAi) { throw 'bean-ai is not installed in this PowerShell environment. See the Windows installation guide.' }
$verificationRoot = Join-Path $env:LOCALAPPDATA 'BEAN-LYF\verification'
New-Item -ItemType Directory -Force -Path $verificationRoot | Out-Null
$stamp = [DateTime]::UtcNow.ToString('yyyyMMddTHHmmssZ')
$transcriptPath = Join-Path $verificationRoot "riishe-$stamp.log"
$dataRoot = Join-Path $env:LOCALAPPDATA 'BEAN-LYF\ai'
$chatArgs = @(
    'chat', '--data-dir', $dataRoot, '--model-dir', $modelPath,
    '--llama-server', $runtimePath, '--device-mode', 'cuda',
    '--runtime-log-dir', $verificationRoot,
    '--context-size', "$ContextSize", '--gpu-layers', "$GpuLayers", '--device-index', "$DeviceIndex",
    '--conversation-id', $ConversationId, '--model-id', 'riishe-qwen35-9b-q4km',
    '--prompt', $Prompt, '--max-tokens', "$MaxTokens", '--timeout', "$TimeoutSeconds"
)
if ($PersistHistory) { $chatArgs += '--persist-history' }
Write-Host "BEAN LYF will own a loopback-only llama-server for this single turn and shut it down on completion/cancellation."
Write-Host "Do not include secrets in prompts; the local transcript contains command and model output."
Start-Transcript -LiteralPath $transcriptPath -NoClobber | Out-Null
try {
    & $beanAi.Source @args
    $code = $LASTEXITCODE
    if ($code -ne 0) { throw "bean-ai chat failed with exit code $code. See $transcriptPath" }
} finally {
    Stop-Transcript | Out-Null
}
Write-Host "Local transcript: $transcriptPath"
