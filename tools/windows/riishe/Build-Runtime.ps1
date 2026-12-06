[CmdletBinding()]
param(
    [ValidateSet('CPU', 'CUDA')][string]$Mode = 'CPU',
    [string]$SourceRoot = (Join-Path $env:LOCALAPPDATA 'BEAN-LYF\runtime-source\llama.cpp-b12854'),
    [ValidateRange(1, 32)][int]$BuildJobs = 4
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
    $preflight = Get-ChildItem -LiteralPath $verificationRoot -Filter 'hardware-preflight-*.json' -File -ErrorAction SilentlyContinue |
        Sort-Object LastWriteTimeUtc -Descending | Select-Object -First 1
    if (-not $preflight) { throw 'Run Preflight.ps1 -RequireCuda within the last 24 hours before the CUDA source build.' }
    if ($preflight.LastWriteTimeUtc -lt [DateTime]::UtcNow.AddHours(-24)) {
        throw 'Run Preflight.ps1 -RequireCuda within the last 24 hours before the CUDA source build.'
    }
    $hardware = Get-Content -LiteralPath $preflight.FullName -Raw | ConvertFrom-Json
    if ($hardware.cuda_driver_toolkit_compatible -ne $true -or -not $hardware.cuda_compatibility_version -or
        -not $hardware.cuda_toolkit_version) {
        throw 'Latest hardware preflight did not verify driver/CUDA Toolkit compatibility. No build was started.'
    }
}
$sourceCreatedByThisRun = $false
$stamp = [DateTime]::UtcNow.ToString('yyyyMMddTHHmmssZ')
$transcriptPath = Join-Path $verificationRoot "runtime-build-$stamp.log"
Start-Transcript -LiteralPath $transcriptPath -NoClobber | Out-Null
try {
    $parent = Split-Path -Parent $SourceRoot
    New-Item -ItemType Directory -Force -Path $parent | Out-Null
    $sourceCreatedByThisRun = $true
    & git clone 'https://github.com/ggml-org/llama.cpp.git' $SourceRoot
    if ($LASTEXITCODE -ne 0) { throw 'Official llama.cpp source clone failed.' }
    & git -C $SourceRoot checkout --detach $Commit
    if ($LASTEXITCODE -ne 0) { throw 'Could not checkout the pinned llama.cpp commit.' }
    $actualCommit = (& git -C $SourceRoot rev-parse HEAD | Out-String).Trim()
    if ($actualCommit -ne $Commit) { throw "Pinned source mismatch: expected $Commit, got $actualCommit" }
    $sourceTree = (& git -C $SourceRoot rev-parse 'HEAD^{tree}' | Out-String).Trim()
    if ($sourceTree -ne '240b2ec6828ead36be45c2b168aa486e41e97880') {
        throw "Pinned source tree mismatch: expected 240b2ec6828ead36be45c2b168aa486e41e97880, got $sourceTree"
    }
    $qwen35Path = Join-Path $SourceRoot 'src\models\qwen35.cpp'
    $modelDispatchPath = Join-Path $SourceRoot 'src\llama-model.cpp'
    $archRegistrationPath = Join-Path $SourceRoot 'src\llama-arch.cpp'
    $modelCmakePath = Join-Path $SourceRoot 'src\CMakeLists.txt'
    $serverCmakePath = Join-Path $SourceRoot 'tools\server\CMakeLists.txt'
    foreach ($sourceFile in @($qwen35Path, $modelDispatchPath, $archRegistrationPath, $modelCmakePath, $serverCmakePath)) {
        if (-not (Test-Path -LiteralPath $sourceFile -PathType Leaf)) {
            throw "Pinned source is missing required Qwen/server build source: $sourceFile"
        }
    }
    $qwen35Source = Get-Content -LiteralPath $qwen35Path -Raw
    $modelDispatch = Get-Content -LiteralPath $modelDispatchPath -Raw
    $archRegistration = Get-Content -LiteralPath $archRegistrationPath -Raw
    $modelCmake = Get-Content -LiteralPath $modelCmakePath -Raw
    $serverCmake = Get-Content -LiteralPath $serverCmakePath -Raw
    if ($qwen35Source -notmatch 'llm_build_delta_net_base' -or
        $qwen35Source -notmatch 'build_recurrent_attn' -or
        $modelDispatch -notmatch 'LLM_ARCH_QWEN35' -or
        $archRegistration -notmatch '"qwen35"' -or
        $modelCmake -notmatch 'LLAMA_MODELS_SOURCES' -or
        $serverCmake -notmatch 'add_executable\(\$\{TARGET\} main\.cpp\)') {
        throw 'Pinned source lacks expected Qwen3.5 recurrent/architecture/server CMake evidence.'
    }
    $commitCount = (& git -C $SourceRoot rev-list --count HEAD | Out-String).Trim()
    if ($commitCount -ne $BuildNumber) {
        throw "Full-history build count mismatch: expected $BuildNumber, got $commitCount. Refusing a binary that cannot report $BuildTag."
    }
    $buildRoot = Join-Path $SourceRoot 'build'
    if (Test-Path -LiteralPath $buildRoot) { throw "Build directory unexpectedly exists: $buildRoot" }
    $cudaFlag = if ($Mode -eq 'CUDA') { 'ON' } else { 'OFF' }
    $cmakeOptions = @(
        '-DLLAMA_BUILD_SERVER=ON', '-DLLAMA_BUILD_COMMON=ON', '-DLLAMA_BUILD_TOOLS=ON',
        '-DGGML_NATIVE=OFF', '-DCMAKE_BUILD_TYPE=Release', '-DCMAKE_MSVC_RUNTIME_LIBRARY=MultiThreadedDLL'
    )
    $cmakeOptions += "-DGGML_CUDA=$cudaFlag"
    & cmake -S $SourceRoot -B $buildRoot @cmakeOptions
    if ($LASTEXITCODE -ne 0) { throw 'Pinned llama.cpp CMake configure failed.' }
    & cmake --build $buildRoot --config Release --target llama-server --parallel $BuildJobs
    if ($LASTEXITCODE -ne 0) { throw 'Pinned llama-server build failed.' }
    $matches = @(Get-ChildItem -LiteralPath $buildRoot -Filter 'llama-server.exe' -File -Recurse)
    if ($matches.Count -ne 1) { throw "Expected exactly one llama-server.exe in $buildRoot, found $($matches.Count)." }
    $exe = $matches[0].FullName
    $version = (& $exe --version 2>&1 | Out-String).Trim()
    if ($LASTEXITCODE -ne 0 -or $version -notmatch '(?:\bb12854(?:\D|$)|\bbuild\s+12854(?:\D|$))' -or $version -notmatch '9fcc40d') {
        throw "Built executable does not prove the exact runtime pin: $version"
    }
    $executableSha256 = (Get-FileHash -LiteralPath $exe -Algorithm SHA256).Hash.ToLowerInvariant()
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
        source_tree = $sourceTree
        source_commit_count = $commitCount
        qwen35_source_evidence = @(
            'src/models/qwen35.cpp gated-delta-net and recurrent-attention implementation',
            'src/llama-arch.cpp qwen35 architecture registration',
            'src/llama-model.cpp Qwen3.5 architecture dispatch',
            'src/CMakeLists.txt includes models/*.cpp in llama library',
            'tools/server/CMakeLists.txt defines llama-server executable target'
        )
        expected_build = $BuildTag
        configuration = [ordered]@{
            cmake_options = $cmakeOptions
            build_configuration = 'Release'
            build_target = 'llama-server'
            build_jobs = $BuildJobs
            ggml_native = $false
            cuda_enabled = ($Mode -eq 'CUDA')
            msvc_runtime = 'MultiThreadedDLL'
            cmake_version = ((& cmake --version | Select-Object -First 1) -join '').Trim()
        }
        executable = $exe
        executable_sha256 = $executableSha256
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
} catch {
    if ($sourceCreatedByThisRun -and (Test-Path -LiteralPath $SourceRoot)) {
        Remove-Item -LiteralPath $SourceRoot -Recurse -Force
        Write-Warning "Removed incomplete source/build directory created by this failed run: $SourceRoot"
    }
    throw
} finally {
    Stop-Transcript | Out-Null
}
