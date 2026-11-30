[CmdletBinding()]
param(
    [Parameter(Mandatory = $true)][string]$Executable,
    [Parameter(Mandatory = $true)][string]$ModelDirectory,
    [ValidateSet('CPU', 'CUDA')][string]$DeviceMode = 'CPU',
    [ValidateRange(0, 10000)][int]$GpuLayers = 0,
    [ValidateRange(0, 31)][int]$DeviceIndex = 0,
    [ValidateRange(512, 262144)][int]$ContextSize = 4096,
    [switch]$ConfirmNetworkDisconnected
)
$ErrorActionPreference = 'Stop'
if (($DeviceMode -eq 'CPU' -and $GpuLayers -ne 0) -or ($DeviceMode -eq 'CUDA' -and $GpuLayers -lt 1)) {
    throw 'CPU mode requires GpuLayers=0; CUDA mode requires a positive explicit GpuLayers value.'
}
$deviceModeLower = $DeviceMode.ToLowerInvariant()
if (-not $ConfirmNetworkDisconnected) {
    throw 'For the offline acceptance test, install/verify everything first, disconnect external network access manually, then rerun with -ConfirmNetworkDisconnected.'
}
$runtimePath = (Resolve-Path -LiteralPath $Executable).Path
$modelPath = (Resolve-Path -LiteralPath $ModelDirectory).Path
& (Join-Path $PSScriptRoot 'Validate-Model.ps1') -ModelDirectory $modelPath -DeviceMode $DeviceMode -ContextSize $ContextSize
& (Join-Path $PSScriptRoot 'Verify-Runtime.ps1') -Executable $runtimePath -Mode $DeviceMode -DeviceIndex $DeviceIndex
$beanAi = Get-Command bean-ai -ErrorAction SilentlyContinue
if (-not $beanAi) { throw 'bean-ai must be installed and on PATH.' }
$verificationRoot = Join-Path $env:LOCALAPPDATA 'BEAN-LYF\verification'
New-Item -ItemType Directory -Force -Path $verificationRoot | Out-Null
$hardwareRecordFile = Get-ChildItem -LiteralPath $verificationRoot -Filter 'hardware-preflight-*.json' -File |
    Sort-Object LastWriteTimeUtc -Descending | Select-Object -First 1
if (-not $hardwareRecordFile) { throw 'Run Preflight.ps1 within the last 24 hours; no current hardware/resource evidence exists.' }
if ($hardwareRecordFile.LastWriteTimeUtc -lt [DateTime]::UtcNow.AddHours(-24)) {
    throw 'Run Preflight.ps1 within the last 24 hours; no current hardware/resource evidence exists.'
}
$hardwareRecord = Get-Content -LiteralPath $hardwareRecordFile.FullName -Raw | ConvertFrom-Json
if ($DeviceMode -eq 'CUDA' -and ($hardwareRecord.cuda_driver_toolkit_compatible -ne $true -or @($hardwareRecord.gpus).Count -eq 0)) {
    throw 'CUDA acceptance requires fresh compatible NVIDIA GPU/driver/Toolkit preflight evidence.'
}
$dataRoot = Join-Path $env:LOCALAPPDATA 'BEAN-LYF\ai'
$stamp = [DateTime]::UtcNow.ToString('yyyyMMddTHHmmssZ')

function Invoke-RealTurn([string]$Label, [string]$Prompt, [string]$ConversationId, [double]$Timeout, [bool]$Persist) {
    $stdoutPath = Join-Path $verificationRoot "$Label-$stamp.stdout.txt"
    $stderrPath = Join-Path $verificationRoot "$Label-$stamp.stderr.txt"
    $chatArgs = @(
        'chat', '--data-dir', $dataRoot, '--model-dir', $modelPath,
'--llama-server', $runtimePath, '--device-mode', $deviceModeLower,
        '--runtime-log-dir', $verificationRoot,
        '--context-size', "$ContextSize", '--gpu-layers', "$GpuLayers", '--device-index', "$DeviceIndex",
        '--conversation-id', $ConversationId, '--model-id', 'riishe-qwen35-9b-q4km',
        '--prompt', $Prompt, '--max-tokens', '256', '--timeout', "$Timeout"
    )
    if ($Persist) { $chatArgs += '--persist-history' }
    $clock = [Diagnostics.Stopwatch]::StartNew()
    & $beanAi.Source @chatArgs 1> $stdoutPath 2> $stderrPath
    $exitCode = $LASTEXITCODE
    $clock.Stop()
    if ($exitCode -ne 0) { throw "$Label bean-ai chat failed (exit $exitCode). Inspect $stderrPath and server logs." }
    $text = Get-Content -LiteralPath $stdoutPath -Raw
    if (-not $text.Trim()) { throw "$Label produced no model text." }
    $jsonLine = Get-Content -LiteralPath $stderrPath | Where-Object { $_.TrimStart().StartsWith('{') } | Select-Object -Last 1
    if (-not $jsonLine) { throw "$Label had no bean-ai completion metadata." }
    $completion = $jsonLine | ConvertFrom-Json
    if ($completion.status -ne 'chat_completed' -or $completion.specialist -ne 'RIISHE') {
        throw "$Label completion metadata does not prove successful RIISHE routing."
    }
    $metadata = $completion.metadata
    if ($metadata.backend_id -ne 'llama.cpp-server' -or $metadata.device_mode -ne $deviceModeLower -or
        ($DeviceMode -eq 'CUDA' -and $metadata.cuda_device -ne "CUDA$DeviceIndex") -or
        $metadata.model_version -ne '5032137e231885dbd88e43b118c87b804b461a61' -or
        $metadata.model_sha256 -ne 'ef6f244d63abcba4f8d30b7cbd9369e9e798fc33cf21109889373f59af329c93') {
        throw "$Label metadata does not identify the expected local model/runtime."
    }
    if ($DeviceMode -eq 'CUDA' -and ([long]$metadata.gpu_layers_reported -lt 1 -or [long]$metadata.gpu_layers_total -lt 1)) {
        throw "$Label did not report actual GPU layer offload; do not claim CUDA inference."
    }
    if ($DeviceMode -eq 'CPU' -and ([long]$metadata.gpu_layers_reported -ne 0)) {
        throw "$Label reported GPU offload in explicit CPU mode."
    }
    if ([bool]$metadata.memory_persisted -ne $Persist) {
        throw "$Label memory_persisted=$($metadata.memory_persisted) does not match explicit consent=$Persist."
    }
    if (-not $metadata.runtime_log_path -or -not (Test-Path -LiteralPath $metadata.runtime_log_path -PathType Leaf)) {
        throw "$Label runtime log path was not recorded or the log file is missing."
    }
    $requiredMetrics = @('peak_process_rss_bytes', 'server_prompt_tokens', 'server_prompt_ms',
                         'server_generated_tokens', 'server_generation_ms')
    if ($DeviceMode -eq 'CUDA') { $requiredMetrics += 'peak_device_memory_used_bytes' }
    foreach ($field in $requiredMetrics) {
        if ($null -eq $metadata.$field -or [double]$metadata.$field -le 0) {
            throw "$Label lacks positive measured resource/performance field '$field'; no complete evidence report can be issued."
        }
    }
    $stopScript = Join-Path $PSScriptRoot 'Stop-Riishe.ps1'
    & $stopScript -ModelPath $modelPath
    if ($LASTEXITCODE -ne 0) { throw "$Label left a server process running for this model." }
    return [pscustomobject]@{
        label = $Label
        prompt_text = $Prompt
        assistant_text = $text.Trim()
        completion = $completion
        elapsed_seconds = [math]::Round($clock.Elapsed.TotalSeconds, 3)
        stdout_log = $stdoutPath
        stderr_log = $stderrPath
        runtime_log = $metadata.runtime_log_path
        prompt_tokens_per_second = if ($metadata.server_prompt_ms -gt 0) {
            [math]::Round(1000.0 * $metadata.server_prompt_tokens / $metadata.server_prompt_ms, 3)
        } else { $null }
        generation_tokens_per_second = if ($metadata.server_generation_ms -gt 0) {
            [math]::Round(1000.0 * $metadata.server_generated_tokens / $metadata.server_generation_ms, 3)
        } else { $null }
        peak_process_rss_bytes = $metadata.peak_process_rss_bytes
        peak_device_memory_used_bytes = $metadata.peak_device_memory_used_bytes
        gpu_layers_reported = $metadata.gpu_layers_reported
        gpu_layers_total = $metadata.gpu_layers_total
        context_size = $metadata.context_size
    }
}

$noConsentConversation = "m51-no-consent-$stamp"
$noConsent = Invoke-RealTurn 'riishe-no-consent' 'This one-time test phrase is not approved for storage: velvet-otter-73. Reply briefly.' $noConsentConversation 900 $false
$databasePath = Join-Path $dataRoot 'bean-ai.sqlite3'
$storedCount = & python -c 'import sqlite3,sys; c=sqlite3.connect(sys.argv[1]); print(c.execute("SELECT COUNT(*) FROM conversation_messages WHERE conversation_id=?", (sys.argv[2],)).fetchone()[0]); c.close()' $databasePath $noConsentConversation
if ($LASTEXITCODE -ne 0 -or [int]($storedCount | Out-String).Trim() -ne 0) {
    throw 'Conversation rows were found for the real no-consent turn; memory-consent verification failed.'
}
$conversation = "m51-e2e-$stamp"
$first = Invoke-RealTurn 'riishe-first' 'For this local memory test, remember the exact code word cobalt. Reply only ACK.' $conversation 900 $true
$followup = Invoke-RealTurn 'riishe-followup' 'What exact code word did I ask you to remember? Reply with that word only.' $conversation 900 $true
if ($followup.assistant_text -notmatch '(?i)\bcobalt\b') {
    throw "Follow-up did not demonstrate contextual history retrieval. See $($followup.stdout_log)."
}

# A 100 ms request deadline is intentionally impossible for this model/API path after startup.
$timeoutLog = Join-Path $verificationRoot "riishe-timeout-$stamp.stderr.txt"
$timeoutOut = Join-Path $verificationRoot "riishe-timeout-$stamp.stdout.txt"
$timeoutArgs = @(
    'chat', '--data-dir', $dataRoot, '--model-dir', $modelPath,
    '--llama-server', $runtimePath, '--device-mode', $deviceModeLower, '--runtime-log-dir', $verificationRoot,
    '--context-size', "$ContextSize", '--gpu-layers', "$GpuLayers", '--device-index', "$DeviceIndex",
    '--conversation-id', "timeout-$stamp", '--model-id', 'riishe-qwen35-9b-q4km',
    '--prompt', 'Reply with a short sentence.', '--max-tokens', '256', '--timeout', '0.1'
)
& $beanAi.Source @timeoutArgs 1> $timeoutOut 2> $timeoutLog
$timeoutExit = $LASTEXITCODE
$timeoutText = Get-Content -LiteralPath $timeoutLog -Raw
if ($timeoutExit -eq 0 -or $timeoutText -notmatch '(?i)timed out') {
    throw 'Controlled timeout did not produce the expected fail-closed timeout response.'
}
& (Join-Path $PSScriptRoot 'Stop-Riishe.ps1') -ModelPath $modelPath

$cancelHelper = Join-Path $PSScriptRoot 'cancel_chat.py'
& python $cancelHelper --data-dir $dataRoot --model-dir $modelPath --llama-server $runtimePath `
    --conversation-id "cancel-$stamp" --device-mode $deviceModeLower --device-index $DeviceIndex --gpu-layers $GpuLayers --context-size $ContextSize `
    --verification-dir $verificationRoot
if ($LASTEXITCODE -ne 0) { throw 'Streaming cancellation did not complete cleanly; inspect cancellation logs.' }
$cancellationRecordFile = Get-ChildItem -LiteralPath $verificationRoot -Filter 'cancel-*.result.txt' -File |
    Sort-Object LastWriteTimeUtc -Descending | Select-Object -First 1
if (-not $cancellationRecordFile) { throw 'Cancellation helper returned success without a saved process/result record.' }
& (Join-Path $PSScriptRoot 'Stop-Riishe.ps1') -ModelPath $modelPath

$report = [ordered]@{
    completed_utc = [DateTime]::UtcNow.ToString('o')
    runtime_build = 'b12854 / 9fcc40d3d4c42d8187e567243f840899985929e0'
    model_revision = (Get-Content (Join-Path $modelPath 'model.bean-model.json') -Raw | ConvertFrom-Json).version
    model_sha256 = 'ef6f244d63abcba4f8d30b7cbd9369e9e798fc33cf21109889373f59af329c93'
    hardware_preflight_file = $hardwareRecordFile.FullName
    hardware_preflight = $hardwareRecord
    mode = $DeviceMode
    cuda_device_index = if ($DeviceMode -eq 'CUDA') { $DeviceIndex } else { $null }
    requested_gpu_layers = $GpuLayers
    first_turn = $first
    no_consent_turn = $noConsent
    no_consent_database_rows = [int]($storedCount | Out-String).Trim()
    contextual_followup = $followup
    controlled_timeout_exit = $timeoutExit
    controlled_timeout_stdout = $timeoutOut
    controlled_timeout_stderr = $timeoutLog
    cancellation_result_file = $cancellationRecordFile.FullName
    cancellation = 'cancel_chat.py sent CTRL+BREAK after the first real stdout token; see the result record and linked token/stderr logs.'
    offline = 'User confirmed external networking was disconnected before this script started.'
}
$reportPath = Join-Path $verificationRoot "riishe-e2e-$stamp.json"
$reportBytes = [Text.UTF8Encoding]::new($false).GetBytes(($report | ConvertTo-Json -Depth 12) + [Environment]::NewLine)
$reportStream = [IO.File]::Open($reportPath, [IO.FileMode]::CreateNew, [IO.FileAccess]::Write, [IO.FileShare]::Read)
try { $reportStream.Write($reportBytes, 0, $reportBytes.Length) } finally { $reportStream.Dispose() }
$report | ConvertTo-Json -Depth 12
Write-Host "Real BEAN LYF RIISHE E2E record: $reportPath"
