#Requires -Version 5.1
<#
.SYNOPSIS
Provision BEAN LYF locally, or verify an existing installation without downloads.
.EXAMPLE
.\Setup.ps1 -Check
.EXAMPLE
.\Setup.ps1 -CoreOnly
#>
[CmdletBinding()]
param([switch]$Check, [switch]$CoreOnly)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
if ($env:OS -ne 'Windows_NT' -or -not [Environment]::Is64BitProcess) {
    throw 'Run this script from a 64-bit Windows PowerShell or PowerShell 7 session.'
}

$Tools = Join-Path $PSScriptRoot '.tools'
$Models = Join-Path $PSScriptRoot '.models'
$EnvironmentDir = Join-Path $PSScriptRoot '.venv'
$Python = Join-Path $EnvironmentDir 'Scripts\python.exe'
$Requirements = Join-Path $PSScriptRoot 'requirements.txt'
$Problems = [System.Collections.Generic.List[string]]::new()

function Test-BeanComponent {
    param([string]$Name, [scriptblock]$Action)
    try {
        & $Action
        Write-Host "[OK] $Name"
    } catch {
        $Problems.Add("$Name - $($_.Exception.Message)")
        Write-Host "[FAILED] $Name - $($_.Exception.Message)" -ForegroundColor Red
    }
}

function Confirm-BeanFile {
    param([string]$Path, [string]$Digest, [string]$Algorithm = 'SHA256')
    if (-not (Test-Path -LiteralPath $Path -PathType Leaf)) { throw "Missing $Path" }
    if ((Get-FileHash -Algorithm $Algorithm -LiteralPath $Path).Hash -ne $Digest) {
        throw "Unexpected $Algorithm hash at $Path. Preserve it separately before installing the pinned version."
    }
}

function Get-BeanAsset {
    param([string]$Path, [string]$Url, [string]$Digest, [string]$Algorithm = 'SHA256')
    if ($Check -or (Test-Path -LiteralPath $Path)) {
        Confirm-BeanFile $Path $Digest $Algorithm
        return
    }
    $Curl = (Get-Command 'curl.exe' -CommandType Application -ErrorAction Stop).Source
    $Partial = "$Path.$([Guid]::NewGuid().ToString('N')).partial"
    try {
        Write-Host "Downloading $([IO.Path]::GetFileName($Path))"
        & $Curl --disable --fail --location --proto '=https' --proto-redir '=https' --retry 2 --connect-timeout 30 --output $Partial $Url
        if ($LASTEXITCODE -ne 0) { throw "Download failed with curl exit code $LASTEXITCODE." }
        Confirm-BeanFile $Partial $Digest $Algorithm
        [IO.File]::Move($Partial, $Path)
    } finally {
        if (Test-Path -LiteralPath $Partial -PathType Leaf) { Remove-Item -LiteralPath $Partial }
    }
}

function Sync-BeanArchive {
    param([string]$Path, [string]$Folder, [string]$Filter, [string]$MainFile)
    # Called only after verifying the whole archive against its pinned digest.
    Add-Type -AssemblyName System.IO.Compression.FileSystem
    if (-not $Check) { [void][IO.Directory]::CreateDirectory($Folder) }
    $Archive = [IO.Compression.ZipFile]::OpenRead($Path)
    try {
        $Found = $false
        foreach ($Entry in $Archive.Entries) {
            if ($Entry.FullName -ne $Entry.Name -or $Entry.Name -notmatch $Filter) { continue }
            if ($Entry.Name -eq $MainFile) { $Found = $true }
            $Target = Join-Path $Folder $Entry.Name
            if (-not $Check -and -not (Test-Path -LiteralPath $Target)) {
                [IO.Compression.ZipFileExtensions]::ExtractToFile($Entry, $Target, $false)
            }
            $Stream = $Entry.Open()
            try { $Digest = (Get-FileHash -Algorithm SHA256 -InputStream $Stream).Hash }
            finally { $Stream.Dispose() }
            Confirm-BeanFile $Target $Digest
        }
        if (-not $Found) { throw "The archive did not contain $MainFile." }
    } finally { $Archive.Dispose() }
}

if ($Check) {
    Write-Host 'BEAN LYF offline installation check'
} else {
    Write-Host 'BEAN LYF project-local setup'
    [void][IO.Directory]::CreateDirectory($Tools)
    if (-not $CoreOnly) { [void][IO.Directory]::CreateDirectory($Models) }
}

Test-BeanComponent 'Python environment and pinned packages' {
    if (-not (Test-Path -LiteralPath $Python -PathType Leaf)) {
        if ($Check) { throw "Missing $Python" }
        $SystemPython = (Get-Command 'python.exe' -CommandType Application -ErrorAction Stop).Source
        & $SystemPython -I -B -c 'import sys; sys.exit(0 if sys.version_info >= (3,12) and sys.maxsize > 2**32 else 1)'
        if ($LASTEXITCODE -ne 0) { throw 'Python 3.12 or newer for Windows x64 is required.' }
        & $SystemPython -I -B -m venv $EnvironmentDir
        if ($LASTEXITCODE -ne 0) { throw 'Could not create the project virtual environment.' }
    }
    & $Python -I -B -c 'import sys; sys.exit(0 if sys.prefix != sys.base_prefix and sys.version_info >= (3,12) and sys.maxsize > 2**32 else 1)'
    if ($LASTEXITCODE -ne 0) { throw 'The project requires an x64 Python 3.12+ virtual environment.' }
    if (-not $Check) {
        & $Python -I -m pip --isolated --disable-pip-version-check --no-cache-dir --require-virtualenv install --only-binary=:all: --requirement $Requirements
        if ($LASTEXITCODE -ne 0) { throw 'Installing the pinned Python dependencies failed.' }
    }
    $Verify = @'
from importlib.metadata import version
from pathlib import Path
import sys
from PIL import Image
import espeakng_loader
for line in Path(sys.argv[1]).read_text(encoding='utf-8-sig').splitlines():
    if line.strip() and not line.lstrip().startswith('#'):
        package, expected = line.strip().split('==')
        if version(package) != expected:
            raise SystemExit('Wrong version of ' + package)
'@
    & $Python -I -B -c $Verify $Requirements
    if ($LASTEXITCODE -ne 0) { throw 'Python imports or package versions did not match requirements.txt.' }
}

Test-BeanComponent 'Godot 4.7.2 x64 and console executable' {
    $ArchivePath = Join-Path $Tools 'Godot.zip'
    $Url = 'https://github.com/godotengine/godot-builds/releases/download/4.7.2-stable/Godot_v4.7.2-stable_win64.exe.zip'
    $Digest = '83decd58fdf67b9d657958a1ae6bf1929c20785315a81effe245874cdc57acb709bf868e00778a96984338c1b29dafdb453c6847747694621c6ecf5da2259993'
    Get-BeanAsset $ArchivePath $Url $Digest 'SHA512'
    Sync-BeanArchive $ArchivePath $Tools '^Godot_v4\.7\.2-stable_win64(_console)?\.exe$' 'Godot_v4.7.2-stable_win64.exe'
}

if (-not $CoreOnly) {
    Test-BeanComponent 'Windows desktop automation assemblies' {
        $Framework = Join-Path ([Environment]::GetFolderPath('Windows')) 'Microsoft.NET\Framework64\v4.0.30319'
        foreach ($Name in @('csc.exe', 'System.Web.Extensions.dll', 'System.Windows.Forms.dll', 'System.Drawing.dll',
                            'WPF\UIAutomationClient.dll', 'WPF\UIAutomationTypes.dll', 'WPF\WindowsBase.dll')) {
            if (-not (Test-Path -LiteralPath (Join-Path $Framework $Name) -PathType Leaf)) { throw "Missing $Name" }
        }
    }
    Test-BeanComponent 'FFmpeg with Whisper, FFprobe and llama-completion on PATH' {
        $FFmpeg = (Get-Command 'ffmpeg.exe' -CommandType Application -ErrorAction Stop).Source
        [void](Get-Command 'ffprobe.exe' -CommandType Application -ErrorAction Stop)
        [void](Get-Command 'llama-completion.exe' -CommandType Application -ErrorAction Stop)
        $Filters = & $FFmpeg -hide_banner -filters
        if ($LASTEXITCODE -ne 0 -or -not ($Filters -match '\swhisper\s')) {
            throw 'FFmpeg must include the whisper audio filter.'
        }
    }
    Test-BeanComponent 'Qwen2.5 1.5B Instruct Q4_K_M' {
        $Url = 'https://huggingface.co/Qwen/Qwen2.5-1.5B-Instruct-GGUF/resolve/91cad51170dc346986eccefdc2dd33a9da36ead9/qwen2.5-1.5b-instruct-q4_k_m.gguf'
        Get-BeanAsset (Join-Path $Models 'qwen.gguf') $Url '6a1a2eb6d15622bf3c96857206351ba97e1af16c30d7a74ee38970e434e9407e'
    }
    Test-BeanComponent 'Stable Diffusion 1.5 FP16 model' {
        $Url = 'https://huggingface.co/Comfy-Org/stable-diffusion-v1-5-archive/resolve/9cfd069101959ca3828bf9c04a4419870832b74f/v1-5-pruned-emaonly-fp16.safetensors'
        Get-BeanAsset (Join-Path $Models 'sd15.safetensors') $Url 'e9476a13728cd75d8279f6ec8bad753a66a1957ca375a1464dc63b37db6e3916'
    }
    Test-BeanComponent 'stable-diffusion.cpp Vulkan CLI and runtime libraries' {
        $ArchivePath = Join-Path $Tools 'sd.zip'
        $Url = 'https://github.com/leejet/stable-diffusion.cpp/releases/download/master-1254-25168e5/sd-master-25168e5-bin-win-vulkan-x64.zip'
        Get-BeanAsset $ArchivePath $Url 'e0f46b175265d4bff5ae3696c7d333db9b9d438ef7ae50f41f0e3b3f65393e0f'
        Sync-BeanArchive $ArchivePath (Join-Path $Tools 'sd') '^(sd-cli\.exe|[a-z0-9_.-]+\.(dll|txt))$' 'sd-cli.exe'
    }
    Test-BeanComponent 'Whisper Tiny multilingual model' {
        $WhisperPath = Join-Path $Models 'ggml-tiny.bin'
        if (-not $Check -and -not (Test-Path -LiteralPath $WhisperPath)) {
            & $Python -I -B (Join-Path $PSScriptRoot 'bean\voice_support\install_whisper.py')
            if ($LASTEXITCODE -ne 0) { throw 'Whisper model installation failed.' }
        }
        Confirm-BeanFile $WhisperPath 'be07e048e1e599ad46341c8d2a135645097a538221678b7acdd1b1919c6e1b21'
    }
}

if ($Problems.Count) { throw "$($Problems.Count) component check(s) failed. See the failures above." }
if ($CoreOnly) { Write-Host 'Core installation verified. External tools and AI models were skipped.' }
else { Write-Host 'Full installation verified. Run the integration tests separately.' }
