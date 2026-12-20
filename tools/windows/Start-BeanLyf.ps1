# Launch the release build with optional assets from an earlier local checkout.
# Configuration lasts for this child process only. No files are downloaded.
[CmdletBinding()]
param(
    [string]$AssetRoot,
    [switch]$LowMemory,
    [switch]$CheckOnly
)
$ErrorActionPreference = 'Stop'
if ($MyInvocation.MyCommand.Name -eq 'Start-Local.ps1') {
    # The portable artifact puts this launcher beside the desktop binary.
    $executable = Join-Path $PSScriptRoot 'bean-lyf-desktop.exe'
} else {
    $repository = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..\..')).Path
    $executable = Join-Path $repository 'app\src-tauri\target\release\bean-lyf-desktop.exe'
}
if (-not (Test-Path -LiteralPath $executable -PathType Leaf)) {
    throw 'Missing desktop executable. Extract the complete portable package or build the Windows application from app with npm run tauri -- build.'
}
$start = [System.Diagnostics.ProcessStartInfo]::new()
$start.FileName = $executable
$start.UseShellExecute = $false
$start.WorkingDirectory = Split-Path -Parent $executable
if ($LowMemory) { $start.EnvironmentVariables['BEAN_LOW_MEMORY'] = '1' }
if ($AssetRoot) {
    $root = (Resolve-Path -LiteralPath $AssetRoot).Path
    $speechModel = '.models\ggml-large-v3-turbo-q5_0.bin'
    if (-not (Test-Path -LiteralPath (Join-Path $root $speechModel) -PathType Leaf)) {
        $speechModel = '.models\ggml-tiny.bin'
    }
    $paths = [ordered]@{
        BEAN_QWEN = Join-Path $root '.models\qwen.gguf'
        BEAN_SD_MODEL = Join-Path $root '.models\sd15.safetensors'
        BEAN_SD_CLI = Join-Path $root '.tools\sd\sd-cli.exe'
        BEAN_WHISPER_MODEL = Join-Path $root $speechModel
        BEAN_ESPEAK = Join-Path $root '.venv\Lib\site-packages\espeakng_loader\espeak-ng.dll'
    }
    $tools = @{BEAN_LLAMA = 'llama-completion.exe'; BEAN_FFMPEG = 'ffmpeg.exe'}
    foreach ($name in $tools.Keys) {
        $tool = Get-Command $tools[$name] -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
        if ($tool) {
            $item = Get-Item -LiteralPath $tool.Source
            $paths[$name] = if ($item.LinkType) { $item.Target | Select-Object -First 1 } else { $item.FullName }
        } else {
            Write-Warning ("Missing local runtime " + $tools[$name])
        }
    }
    foreach ($pair in $paths.GetEnumerator()) {
        if ($pair.Value -and (Test-Path -LiteralPath $pair.Value -PathType Leaf)) {
            $start.EnvironmentVariables[$pair.Key] = $pair.Value
            if ($CheckOnly) { Write-Output ($pair.Key + ' found') }
        } else {
            Write-Warning ($pair.Key + ' missing. The associated adapter may be unavailable.')
        }
    }
}
if ($CheckOnly) {
    Write-Output 'Release executable found. The app verifies artifact hashes at inference time.'
} else {
    [void][System.Diagnostics.Process]::Start($start)
}
