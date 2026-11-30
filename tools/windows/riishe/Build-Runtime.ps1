[CmdletBinding()]
param(
    [ValidateSet('CPU', 'CUDA')][string]$Mode = 'CUDA',
    [string]$SourceRoot = (Join-Path $env:LOCALAPPDATA 'BEAN-LYF\runtime-source\llama.cpp-b12854')
)
$ErrorActionPreference = 'Stop'
$Commit = '9fcc40d3d4c42d8187e567243f840899985929e0'
$BuildNumber = '12854'
$BuildTag = 'b12854'
$SourceRoot = [IO.Path]::GetFullPath($SourceRoot)
$verificationRoot = Join-Path $env:LOCALAPPDATA 'BEAN-LYF\verification'
New-Item -ItemType Directory -Force -Path $verificationRoot | Out-Null
if (Test-Path -LiteralPath $SourceRoot) { throw "Refusing to overwrite existing source/build directory: $SourceRoot" }
foreach ($command in @('git', 'cmake', 'cl')) {
    if (-not (Get-Command $command -ErrorAction SilentlyContinue)) {
        throw "Required command '$command' is missing. Use an x64 Visual Studio Developer PowerShell with Git and CMake installed."
    }
}
if ($Mode -eq 'CUDA') {
    if (-not (Get-Command nvidia-smi -ErrorAction SilentlyContinue)) { throw 'CUDA mode requires a working NVIDIA driver and nvidia-smi.' }
    if (-not (Get-Command nvcc -ErrorAction SilentlyContinue)) { throw 'CUDA mode requires an installed CUDA Toolkit (nvcc). No CPU fallback will be used.' }
}
$stamp = [DateTime]::UtcNow.ToString('yyyyMMddTHHmmssZ')
$transcriptPath = Join-Path $verificationRoot "runtime-build-$stamp.log"
Start-Transcript -LiteralPath $transcriptPath -NoClobber | Out-Null
try {
    $parent = Split-Path -Parent $SourceRoot
    New-Item -ItemType Directory -Force -Path $parent | Out-Null
    & git clone 'https://github.com/ggml-org/llama.cpp.git' $SourceRoot
    if ($LASTEXITCODE -ne 0) { throw 'Official llama.cpp source clone failed.' }
    & git -C $SourceRoot checkout --detach $Commit
    if ($LASTEXITCODE -ne 0) { throw 'Could not checkout the pinned llama.cpp commit.' }
    $actualCommit = (& git -C $SourceRoot rev-parse HEAD | Out-String).Trim()
    if ($actualCommit -ne $Commit) { throw "Pinned source mismatch: expected $Commit, got $actualCommit" }
    $commitCount = (& git -C $SourceRoot rev-list --count HEAD | Out-String).Trim()
    if ($commitCount -ne $BuildNumber) {
        throw "Full-history build count mismatch: expected $BuildNumber, got $commitCount. Refusing a binary that cannot report $BuildTag."
    }
    $buildRoot = Join-Path $SourceRoot 'build'
    if (Test-Path -LiteralPath $buildRoot) { throw "Build directory unexpectedly exists: $buildRoot" }
    $cudaFlag = if ($Mode -eq 'CUDA') { 'ON' } else { 'OFF' }
    & cmake -S $SourceRoot -B $buildRoot "-DGGML_CUDA=$cudaFlag" '-DCMAKE_BUILD_TYPE=Release'
    if ($LASTEXITCODE -ne 0) { throw 'Pinned llama.cpp CMake configure failed.' }
    & cmake --build $buildRoot --config Release --target llama-server --parallel
    if ($LASTEXITCODE -ne 0) { throw 'Pinned llama-server build failed.' }
    $matches = @(Get-ChildItem -LiteralPath $buildRoot -Filter 'llama-server.exe' -File -Recurse)
    if ($matches.Count -ne 1) { throw "Expected exactly one llama-server.exe in $buildRoot, found $($matches.Count)." }
    $exe = $matches[0].FullName
    $version = (& $exe --version 2>&1 | Out-String).Trim()
    if ($LASTEXITCODE -ne 0 -or $version -notmatch '\bb12854(?:\D|$)' -or $version -notmatch '9fcc40d') {
        throw "Built executable does not prove the exact runtime pin: $version"
    }
    if ($Mode -eq 'CUDA') {
        $devices = (& $exe --list-devices 2>&1 | Out-String)
        if ($LASTEXITCODE -ne 0 -or $devices -notmatch '(?m)^\s*CUDA0\s*:') {
            throw 'CUDA build did not expose CUDA0; no CPU fallback or alternate binary was selected.'
        }
    }
    $record = [ordered]@{
        built_utc = [DateTime]::UtcNow.ToString('o')
        mode = $Mode
        source_url = 'https://github.com/ggml-org/llama.cpp'
        source_commit = $actualCommit
        source_commit_count = $commitCount
        expected_build = $BuildTag
        executable = $exe
        version_output = $version
    }
    $recordPath = Join-Path $verificationRoot "runtime-build-$stamp.json"
    $recordJson = $record | ConvertTo-Json -Depth 5
    $file = [IO.File]::Open($recordPath, [IO.FileMode]::CreateNew, [IO.FileAccess]::Write, [IO.FileShare]::Read)
    try {
        $bytes = [Text.UTF8Encoding]::new($false).GetBytes($recordJson + [Environment]::NewLine)
        $file.Write($bytes, 0, $bytes.Length)
    } finally { $file.Dispose() }
    Write-Host "Pinned runtime built and verified: $exe"
    Write-Host "Local build record: $recordPath"
} finally {
    Stop-Transcript | Out-Null
}
