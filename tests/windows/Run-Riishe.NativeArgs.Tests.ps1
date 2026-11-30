#requires -Version 5.1
#requires -Modules Pester

Describe 'RIISHE Windows launch and lifecycle' {
    BeforeAll {
        $script:tempRoot = Join-Path ([IO.Path]::GetTempPath()) ("bean-ai-argv-" + [guid]::NewGuid().ToString('N'))
        $script:launchRoot = Join-Path $script:tempRoot 'workflow copy'
        $script:stubBin = Join-Path $script:tempRoot 'native cli stub'
        $script:modelPath = Join-Path $script:tempRoot 'Model Store\riishe qwen'
        $script:runtimePath = Join-Path $script:tempRoot 'Runtime Tools\llama-server.exe'
        New-Item -ItemType Directory -Force -Path $script:launchRoot, $script:stubBin, $script:modelPath, (Split-Path $script:runtimePath) | Out-Null
        Set-Content -LiteralPath $script:runtimePath -Value 'test-only placeholder; runtime verifier is stubbed' -Encoding ASCII

        $sourceLaunch = Join-Path $PSScriptRoot '..\..\tools\windows\riishe\Run-Riishe.ps1'
        $script:launchScript = Join-Path $script:launchRoot 'Run-Riishe.ps1'
        Copy-Item -LiteralPath $sourceLaunch -Destination $script:launchScript
        $sourceHash = (Get-FileHash -LiteralPath $sourceLaunch -Algorithm SHA256).Hash
        $copyHash = (Get-FileHash -LiteralPath $script:launchScript -Algorithm SHA256).Hash
        if ($sourceHash -ne $copyHash) { throw 'The test copy differs from the committed Run-Riishe.ps1.' }

        # The real committed Run-Riishe.ps1 is executed byte-for-byte. Only its
        # model/runtime preflight dependencies are stubbed so no model is needed.
        @'
[CmdletBinding()]
param([string]$ModelDirectory, [string]$DeviceMode, [int]$ContextSize)
if (-not (Test-Path -LiteralPath $ModelDirectory -PathType Container)) { throw 'stub model path missing' }
Write-Host "STUB_VALIDATE_MODE=$DeviceMode CONTEXT=$ContextSize"
'@ | Set-Content -LiteralPath (Join-Path $script:launchRoot 'Validate-Model.ps1') -Encoding UTF8
        @'
[CmdletBinding()]
param([string]$Executable, [string]$Mode, [int]$DeviceIndex)
if (-not (Test-Path -LiteralPath $Executable -PathType Leaf)) { throw 'stub runtime path missing' }
Write-Output "STUB_RUNTIME_MODE=$Mode DEVICE=$DeviceIndex"
'@ | Set-Content -LiteralPath (Join-Path $script:launchRoot 'Verify-Runtime.ps1') -Encoding UTF8

        $script:stubExe = Join-Path $script:stubBin 'bean-ai.exe'
        $script:recordPath = Join-Path $script:tempRoot 'received-argv.base64.txt'
        $script:cancelMarker = Join-Path $script:tempRoot 'cancel-signal.txt'
        $stubProject = Join-Path $script:tempRoot 'NativeStub.csproj'
        @'
<Project Sdk="Microsoft.NET.Sdk">
  <PropertyGroup>
    <OutputType>Exe</OutputType>
    <TargetFramework>net8.0</TargetFramework>
    <AssemblyName>bean-ai</AssemblyName>
    <UseAppHost>true</UseAppHost>
    <ImplicitUsings>disable</ImplicitUsings>
    <Nullable>disable</Nullable>
  </PropertyGroup>
</Project>
'@ | Set-Content -LiteralPath $stubProject -Encoding UTF8
        @'
using System;
using System.Diagnostics;
using System.IO;
using System.Text;
using System.Threading;

internal static class BeanAiArgvStub
{
    private static volatile bool cancellationReceived;

    private static int Main(string[] args)
    {
        string target = Environment.GetEnvironmentVariable("BEAN_AI_STUB_ARGV");
        if (String.IsNullOrEmpty(target)) return 91;
        string[] encoded = new string[args.Length];
        for (int i = 0; i < args.Length; i++)
            encoded[i] = Convert.ToBase64String(Encoding.UTF8.GetBytes(args[i]));
        File.WriteAllLines(target, encoded, new UTF8Encoding(false));

        if (String.Equals(Environment.GetEnvironmentVariable("BEAN_AI_STUB_MODE"), "cancel", StringComparison.OrdinalIgnoreCase))
        {
            int pid = Process.GetCurrentProcess().Id;
            string marker = Environment.GetEnvironmentVariable("BEAN_AI_STUB_CANCEL_MARKER");
            File.WriteAllText(Environment.GetEnvironmentVariable("BEAN_AI_STUB_PID"), pid.ToString());
            Console.CancelKeyPress += delegate(object sender, ConsoleCancelEventArgs e)
            {
                File.WriteAllText(marker, "ctrl-break-pid=" + pid.ToString());
                cancellationReceived = true;
                e.Cancel = false;
            };
            Console.Out.WriteLine("RIISHE_STUB_READY_FOR_CTRL_BREAK");
            Console.Out.Flush();
            DateTime deadline = DateTime.UtcNow.AddSeconds(12);
            while (!cancellationReceived && DateTime.UtcNow < deadline) Thread.Sleep(25);
            return cancellationReceived ? 0 : 42;
        }

        Console.Out.WriteLine("RIISHE_STUB_STDOUT_MARKER");
        Console.Out.Flush();
        Console.Error.WriteLine("RIISHE_STUB_STDERR_MARKER");
        Console.Error.Flush();
        if (String.Equals(Environment.GetEnvironmentVariable("BEAN_AI_STUB_MODE"), "timeout", StringComparison.OrdinalIgnoreCase))
        {
            Thread.Sleep(150);
            Console.Error.WriteLine("RIISHE_STUB_SIMULATED_CLI_TIMEOUT");
            Console.Error.Flush();
            return 124;
        }

        string configured = Environment.GetEnvironmentVariable("BEAN_AI_STUB_EXIT");
        return String.IsNullOrEmpty(configured) ? 0 : Int32.Parse(configured);
    }
}
'@ | Set-Content -LiteralPath (Join-Path $script:tempRoot 'Program.cs') -Encoding UTF8
        & dotnet build $stubProject --configuration Release --output $script:stubBin --nologo
        if ($LASTEXITCODE -ne 0 -or -not (Test-Path -LiteralPath $script:stubExe -PathType Leaf)) {
            throw 'Could not build the Windows-native RIISHE CLI stub with dotnet.'
        }

        $script:oldPath = $env:PATH
        $script:oldLocalAppData = $env:LOCALAPPDATA
        $script:oldArgv = $env:BEAN_AI_STUB_ARGV
        $script:oldExit = $env:BEAN_AI_STUB_EXIT
        $script:oldMode = $env:BEAN_AI_STUB_MODE
        $script:oldCancelMarker = $env:BEAN_AI_STUB_CANCEL_MARKER
        $script:oldPid = $env:BEAN_AI_STUB_PID
        $env:PATH = "$script:stubBin;$($script:oldPath)"
        $env:BEAN_AI_STUB_ARGV = $script:recordPath
        Remove-Item Env:BEAN_AI_STUB_EXIT, Env:BEAN_AI_STUB_MODE, Env:BEAN_AI_STUB_CANCEL_MARKER, Env:BEAN_AI_STUB_PID -ErrorAction SilentlyContinue
    }

    AfterAll {
        foreach ($entry in @(
            @{ Name = 'PATH'; Value = $script:oldPath },
            @{ Name = 'LOCALAPPDATA'; Value = $script:oldLocalAppData },
            @{ Name = 'BEAN_AI_STUB_ARGV'; Value = $script:oldArgv },
            @{ Name = 'BEAN_AI_STUB_EXIT'; Value = $script:oldExit },
            @{ Name = 'BEAN_AI_STUB_MODE'; Value = $script:oldMode },
            @{ Name = 'BEAN_AI_STUB_CANCEL_MARKER'; Value = $script:oldCancelMarker },
            @{ Name = 'BEAN_AI_STUB_PID'; Value = $script:oldPid }
        )) {
            if ($null -eq $entry.Value) { Remove-Item "Env:$($entry.Name)" -ErrorAction SilentlyContinue }
            else { Set-Item "Env:$($entry.Name)" $entry.Value }
        }
        if (Test-Path -LiteralPath $script:tempRoot) {
            if ($env:RIISHE_EVIDENCE) {
                $evidenceRoot = Join-Path $env:RIISHE_EVIDENCE 'native-launch-tests'
                foreach ($file in (Get-ChildItem -LiteralPath $script:tempRoot -File -Recurse | Where-Object {
                    $_.Name -like 'riishe-*.log' -or $_.Name -like 'cancel-*.*' -or $_.Name -eq 'received-argv.base64.txt'
                })) {
                    $relativePath = $file.FullName.Substring($script:tempRoot.Length).TrimStart([char]'\')
                    $destination = Join-Path $evidenceRoot $relativePath
                    New-Item -ItemType Directory -Force -Path (Split-Path -Parent $destination) | Out-Null
                    Copy-Item -LiteralPath $file.FullName -Destination $destination -Force
                }
            }
            Remove-Item -LiteralPath $script:tempRoot -Recurse -Force
        }
    }

    BeforeEach {
        Remove-Item -LiteralPath $script:recordPath, $script:cancelMarker -Force -ErrorAction SilentlyContinue
        Remove-Item Env:BEAN_AI_STUB_EXIT, Env:BEAN_AI_STUB_MODE, Env:BEAN_AI_STUB_CANCEL_MARKER, Env:BEAN_AI_STUB_PID -ErrorAction SilentlyContinue
        $env:BEAN_AI_STUB_ARGV = $script:recordPath
        $env:LOCALAPPDATA = Join-Path $script:tempRoot ("Local App Data " + [guid]::NewGuid().ToString('N'))
        New-Item -ItemType Directory -Force -Path $env:LOCALAPPDATA | Out-Null
    }

    It 'runs the committed launch script and passes basic chat argv exactly' {
        $prompt = 'Hello RIISHE.'
        $conversation = 'basic-launch'
        $launchOutput = @(& $script:launchScript -Executable $script:runtimePath -ModelDirectory $script:modelPath `
            -Prompt $prompt -ConversationId $conversation -GpuLayers 24 2>&1)
        $LASTEXITCODE | Should -Be 0
        $capturedOutput = [string]::Join([Environment]::NewLine, @($launchOutput | ForEach-Object { $_.ToString() }))

        $dataPath = Join-Path $env:LOCALAPPDATA 'BEAN-LYF\ai'
        $verification = Join-Path $env:LOCALAPPDATA 'BEAN-LYF\verification'
        $expected = [string[]]@(
            'chat', '--data-dir', $dataPath, '--model-dir', (Resolve-Path -LiteralPath $script:modelPath).Path,
            '--llama-server', (Resolve-Path -LiteralPath $script:runtimePath).Path, '--device-mode', 'cuda',
            '--runtime-log-dir', $verification, '--context-size', '4096', '--gpu-layers', '24', '--device-index', '0',
            '--conversation-id', $conversation, '--model-id', 'riishe-qwen35-9b-q4km',
            '--prompt', $prompt, '--max-tokens', '256', '--timeout', '180'
        )
        $received = [string[]]@(
            Get-Content -LiteralPath $script:recordPath | ForEach-Object {
                [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($_))
            }
        )
        (ConvertTo-Json -InputObject $received -Compress) | Should -Be (ConvertTo-Json -InputObject $expected -Compress)
        $transcript = Get-ChildItem -LiteralPath $verification -Filter 'riishe-*.log' | Select-Object -First 1
        $transcript | Should -Not -BeNullOrEmpty
        $transcriptText = Get-Content -LiteralPath $transcript.FullName -Raw
        $loggedJson = [regex]::Match($transcriptText, 'BEAN_AI_ARGUMENTS_JSON=(\[[^\r\n]+\])').Groups[1].Value
        (ConvertTo-Json -InputObject ([string[]]($loggedJson | ConvertFrom-Json)) -Compress) |
            Should -Be (ConvertTo-Json -InputObject $expected -Compress)
        $capturedOutput | Should -Match 'RIISHE_STUB_STDOUT_MARKER'
        $capturedOutput | Should -Match 'RIISHE_STUB_STDERR_MARKER'
        $transcriptText | Should -Match 'BEAN_AI_NATIVE_EXIT_CODE=0'
    }

    It 'supports explicit CPU mode with zero GPU layers and verifies the runtime as CPU' {
        $launchOutput = @(& $script:launchScript -Executable $script:runtimePath -ModelDirectory $script:modelPath `
            -Prompt 'CPU mode stays CPU' -ConversationId 'cpu-launch' -DeviceMode CPU -GpuLayers 0 2>&1)
        $LASTEXITCODE | Should -Be 0
        $capturedOutput = [string]::Join([Environment]::NewLine, @($launchOutput | ForEach-Object { $_.ToString() }))
        $capturedOutput | Should -Match 'STUB_RUNTIME_MODE=CPU'
        $received = [string[]]@(
            Get-Content -LiteralPath $script:recordPath | ForEach-Object {
                [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($_))
            }
        )
        $deviceModeIndex = [Array]::IndexOf($received, '--device-mode')
        $deviceModeIndex | Should -BeGreaterOrEqual 0
        $received[$deviceModeIndex + 1] | Should -Be 'cpu'
        $gpuLayersIndex = [Array]::IndexOf($received, '--gpu-layers')
        $gpuLayersIndex | Should -BeGreaterOrEqual 0
        $received[$gpuLayersIndex + 1] | Should -Be '0'
    }

    It 'preserves spaced prompt/model paths, optional context/model controls, and argument order' {
        $prompt = 'Question with spaces: keep every word in one argv entry.'
        $conversation = 'combined-options'
        & $script:launchScript -Executable $script:runtimePath -ModelDirectory $script:modelPath `
            -Prompt $prompt -ConversationId $conversation -GpuLayers 48 -DeviceIndex 1 `
            -ContextSize 8192 -MaxTokens 777 -TimeoutSeconds 45.5 -PersistHistory
        $LASTEXITCODE | Should -Be 0

        $received = [string[]]@(
            Get-Content -LiteralPath $script:recordPath | ForEach-Object {
                [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($_))
            }
        )
        $expected = [string[]]@(
            'chat', '--data-dir', (Join-Path $env:LOCALAPPDATA 'BEAN-LYF\ai'),
            '--model-dir', (Resolve-Path -LiteralPath $script:modelPath).Path,
            '--llama-server', (Resolve-Path -LiteralPath $script:runtimePath).Path,
            '--device-mode', 'cuda', '--runtime-log-dir', (Join-Path $env:LOCALAPPDATA 'BEAN-LYF\verification'),
            '--context-size', '8192', '--gpu-layers', '48', '--device-index', '1',
            '--conversation-id', $conversation, '--model-id', 'riishe-qwen35-9b-q4km',
            '--prompt', $prompt, '--max-tokens', '777', '--timeout', '45.5', '--persist-history'
        )
        (ConvertTo-Json -InputObject $received -Compress) | Should -Be (ConvertTo-Json -InputObject $expected -Compress)
    }

    It 'fails invalid parameters clearly and preserves a nonzero native exit code' {
        { & $script:launchScript -Executable $script:runtimePath -ModelDirectory $script:modelPath `
            -Prompt '' -ConversationId 'bad-prompt' -GpuLayers 24 } | Should -Throw '*Prompt*'

        $env:BEAN_AI_STUB_EXIT = '37'
        $caught = $null
        try {
            & $script:launchScript -Executable $script:runtimePath -ModelDirectory $script:modelPath `
                -Prompt 'native failure status' -ConversationId 'exit-37' -GpuLayers 24
        } catch { $caught = $_.Exception.Message }
        $caught | Should -Match 'native exit code 37'
        $global:LASTEXITCODE | Should -Be 37
        $transcript = Get-ChildItem -Path (Join-Path $env:LOCALAPPDATA 'BEAN-LYF\verification') -Filter 'riishe-*.log' |
            Select-Object -First 1
        (Get-Content -LiteralPath $transcript.FullName -Raw) | Should -Match 'BEAN_AI_NATIVE_EXIT_CODE=37'
    }

    It 'forwards the short timeout to the native CLI and propagates its timeout exit code' {
        $env:BEAN_AI_STUB_MODE = 'timeout'
        $caught = $null
        $timeoutOutput = [System.Collections.Generic.List[string]]::new()
        try {
            & $script:launchScript -Executable $script:runtimePath -ModelDirectory $script:modelPath `
                -Prompt 'timeout regression' -ConversationId 'timeout-stub' -GpuLayers 24 -TimeoutSeconds 0.1 2>&1 |
                ForEach-Object { $timeoutOutput.Add($_.ToString()) }
        } catch { $caught = $_.Exception.Message }
        $caught | Should -Match 'native exit code 124'
        $timeoutOutputText = [string]::Join([Environment]::NewLine, $timeoutOutput)
        $global:LASTEXITCODE | Should -Be 124
        $received = [string[]]@(
            Get-Content -LiteralPath $script:recordPath | ForEach-Object {
                [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($_))
            }
        )
        $timeoutIndex = [Array]::IndexOf($received, '--timeout')
        $timeoutIndex | Should -BeGreaterOrEqual 0
        $received[$timeoutIndex + 1] | Should -Be '0.1'
        $transcript = Get-ChildItem -Path (Join-Path $env:LOCALAPPDATA 'BEAN-LYF\verification') -Filter 'riishe-*.log' |
            Select-Object -First 1
        $transcriptText = Get-Content -LiteralPath $transcript.FullName -Raw
        $timeoutOutputText | Should -Match 'RIISHE_STUB_STDOUT_MARKER'
        $timeoutOutputText | Should -Match 'RIISHE_STUB_STDERR_MARKER'
        $timeoutOutputText | Should -Match 'RIISHE_STUB_SIMULATED_CLI_TIMEOUT'
        $transcriptText | Should -Match 'BEAN_AI_NATIVE_EXIT_CODE=124'
    }

    It 'routes CTRL+BREAK to the actual disposable CLI child and confirms that process exits' {
        $env:BEAN_AI_STUB_MODE = 'cancel'
        $env:BEAN_AI_STUB_CANCEL_MARKER = $script:cancelMarker
        $pidRecord = Join-Path $script:tempRoot 'cancel-child.pid'
        $env:BEAN_AI_STUB_PID = $pidRecord
        $python = (Get-Command python -ErrorAction Stop).Source
        $cancelHelper = Join-Path $PSScriptRoot '..\..\tools\windows\riishe\cancel_chat.py'
        $verification = Join-Path $env:LOCALAPPDATA 'cancel verification'
        $cancelData = Join-Path $env:LOCALAPPDATA 'cancel-data'
        New-Item -ItemType Directory -Force -Path $verification, $cancelData | Out-Null
        & $python $cancelHelper --data-dir $cancelData `
            --model-dir $script:modelPath --llama-server $script:runtimePath --conversation-id 'cancel-native-stub' `
            --gpu-layers 24 --device-index 0 --context-size 4096 --timeout 5 --verification-dir $verification
        $LASTEXITCODE | Should -Be 0
        $record = Get-Content -LiteralPath (Get-ChildItem -LiteralPath $verification -Filter 'cancel-*.result.txt' | Select-Object -First 1).FullName -Raw
        $childPid = [int]([regex]::Match($record, 'chat_pid=(\d+)').Groups[1].Value)
        (Get-Content -LiteralPath $script:cancelMarker -Raw) | Should -Be "ctrl-break-pid=$childPid"
        Get-Process -Id $childPid -ErrorAction SilentlyContinue | Should -BeNullOrEmpty
    }

    It 'keeps the controlled timeout path and script-side lifecycle checks intact' {
        $e2ePath = Join-Path $PSScriptRoot '..\..\tools\windows\riishe\Test-Riishe-E2E.ps1'
        $e2e = Get-Content -LiteralPath $e2ePath -Raw
        $e2e | Should -Match "'--timeout', '0\.1'"
        $e2e | Should -Match 'timed out'
        $e2e | Should -Match '& \$beanAi\.Source @timeoutArgs'
        $stopPath = Join-Path $PSScriptRoot '..\..\tools\windows\riishe\Stop-Riishe.ps1'
        (Get-Content -LiteralPath $stopPath -Raw) | Should -Match 'CommandLine\.IndexOf\(\$resolvedModel'
    }

    It 'pins Windows runtime source identity and refuses a changed built executable' {
        $runtimeRoot = Join-Path $PSScriptRoot '..\..\tools\windows\riishe'
        $build = Get-Content -LiteralPath (Join-Path $runtimeRoot 'Build-Runtime.ps1') -Raw
        $verify = Get-Content -LiteralPath (Join-Path $runtimeRoot 'Verify-Runtime.ps1') -Raw
        $build | Should -Match '9fcc40d3d4c42d8187e567243f840899985929e0'
        $build | Should -Match '240b2ec6828ead36be45c2b168aa486e41e97880'
        $build | Should -Match 'src\\models\\qwen35\.cpp'
        $build | Should -Match 'LLAMA_BUILD_SERVER=ON'
        $build | Should -Match 'Get-FileHash -LiteralPath \$exe -Algorithm SHA256'
        $build | Should -Match 'executable_sha256 = \$executableSha256'
        $verify | Should -Match 'Get-FileHash -LiteralPath \$exePath -Algorithm SHA256'
        $verify | Should -Match 'differs from the successful pinned build record'
        $verify | Should -Match 'matched_build_record = \[bool\]\$matchingBuildRecord'
    }

    It 'packages and hashes the pinned runtime payload and refuses unrecorded dependencies' {
        $runtimeRoot = Join-Path $PSScriptRoot '..\..\tools\windows\riishe'
        $package = Get-Content -LiteralPath (Join-Path $runtimeRoot 'Package-Runtime.ps1') -Raw
        $verifyPackage = Get-Content -LiteralPath (Join-Path $runtimeRoot 'Test-RuntimePackage.ps1') -Raw
        $package | Should -Match 'dependency_files'
        $package | Should -Match 'Get-FileHash -LiteralPath \(Join-Path \$stage \$_\.Name\)'
        $package | Should -Match 'Refusing to overwrite existing runtime package'
        $verifyPackage | Should -Match 'Compare-Object'
        $verifyPackage | Should -Match 'Packaged file integrity mismatch'
        $verifyPackage | Should -Match 'model_load_verified = \$false'
    }

    It 'offers explicit CPU or CUDA real acceptance and writes staged evidence without model downloads' {
        $runtimeRoot = Join-Path $PSScriptRoot '..\..\tools\windows\riishe'
        $accept = Get-Content -LiteralPath (Join-Path $runtimeRoot 'Accept-Riishe.ps1') -Raw
        $e2e = Get-Content -LiteralPath (Join-Path $runtimeRoot 'Test-Riishe-E2E.ps1') -Raw
        $resources = Get-Content -LiteralPath (Join-Path $runtimeRoot 'Test-Riishe-Resources.ps1') -Raw
        $accept | Should -Match 'exact-locked-model-sha-and-gguf-identity'
        $accept | Should -Match 'conservative-measured-resource-preflight'
        $accept | Should -Match 'real-riishe-token-stream-contextual-followup-and-lifecycle'
        $accept | Should -Match 'ConfirmNetworkDisconnected'
        $accept | Should -Match 'Structured acceptance record'
        $accept | Should -Not -Match 'Install-Model\.ps1|Resolve-Model\.ps1'
        $e2e | Should -Match "DeviceMode -eq 'CPU'"
        $e2e | Should -Match 'contextual'
        $resources | Should -Match 'not a fit guarantee'
        $validate = Get-Content -LiteralPath (Join-Path $runtimeRoot 'Validate-Model.ps1') -Raw
        $validate | Should -Match "DeviceMode -eq 'CPU'"
        $validate | Should -Match 'minimum_vram_bytes=0'
        $validate | Should -Match "DeviceMode -eq 'CUDA'"
    }
}
