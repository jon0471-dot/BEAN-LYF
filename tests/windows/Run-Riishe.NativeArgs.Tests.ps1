#requires -Version 5.1
#requires -Modules Pester

Describe 'RIISHE native CLI argument forwarding' {
    BeforeAll {
        $script:tempRoot = Join-Path ([IO.Path]::GetTempPath()) ("bean-ai-argv-" + [guid]::NewGuid().ToString('N'))
        New-Item -ItemType Directory -Path $script:tempRoot | Out-Null
        $script:stubExe = Join-Path $script:tempRoot 'bean-ai-stub.exe'
        $script:recordPath = Join-Path $script:tempRoot 'received-argv.base64.txt'
        $script:launchScript = Join-Path $PSScriptRoot '..\..\tools\windows\riishe\Run-Riishe.ps1'
        $script:oldRecord = $env:BEAN_AI_STUB_ARGV
        $script:oldExit = $env:BEAN_AI_STUB_EXIT
        $env:BEAN_AI_STUB_ARGV = $script:recordPath

        $source = @'
using System;
using System.IO;
using System.Text;
public static class BeanAiArgvStub {
    public static int Main(string[] args) {
        string target = Environment.GetEnvironmentVariable("BEAN_AI_STUB_ARGV");
        if (String.IsNullOrEmpty(target)) return 91;
        string[] encoded = new string[args.Length];
        for (int i = 0; i < args.Length; i++) {
            encoded[i] = Convert.ToBase64String(Encoding.UTF8.GetBytes(args[i]));
        }
        File.WriteAllLines(target, encoded, new UTF8Encoding(false));
        string configured = Environment.GetEnvironmentVariable("BEAN_AI_STUB_EXIT");
        return String.IsNullOrEmpty(configured) ? 0 : Int32.Parse(configured);
    }
}
'@
        Add-Type -TypeDefinition $source -OutputAssembly $script:stubExe -OutputType ConsoleApplication -ErrorAction Stop
    }

    AfterAll {
        if ($null -eq $script:oldRecord) { Remove-Item Env:BEAN_AI_STUB_ARGV -ErrorAction SilentlyContinue }
        else { $env:BEAN_AI_STUB_ARGV = $script:oldRecord }
        if ($null -eq $script:oldExit) { Remove-Item Env:BEAN_AI_STUB_EXIT -ErrorAction SilentlyContinue }
        else { $env:BEAN_AI_STUB_EXIT = $script:oldExit }
        if (Test-Path -LiteralPath $script:tempRoot) {
            Remove-Item -LiteralPath $script:tempRoot -Recurse -Force
        }
    }

    BeforeEach {
        Remove-Item -LiteralPath $script:recordPath -Force -ErrorAction SilentlyContinue
        Remove-Item Env:BEAN_AI_STUB_EXIT -ErrorAction SilentlyContinue
    }

    It 'passes the exact ordered argv vector, preserving paths and prompts with spaces' {
        $expected = [string[]]@(
            'chat', '--data-dir', 'C:\Users\Test User\AppData\Local\BEAN LYF\ai',
            '--model-dir', 'D:\Model Store\riishe qwen',
            '--llama-server', 'D:\Tools\llama cpp\llama-server.exe',
            '--device-mode', 'cuda', '--runtime-log-dir', 'C:\Logs\RIISHE Run',
            '--context-size', '4096', '--gpu-layers', '48', '--device-index', '0',
            '--conversation-id', 'launch-regression', '--model-id', 'riishe-qwen35-9b-q4km',
            '--prompt', 'Explain why argv boundaries preserve this complete prompt.',
            '--max-tokens', '256', '--timeout', '180', '--persist-history'
        )
        & $script:stubExe @expected
        $LASTEXITCODE | Should -Be 0

        $received = [string[]]@(
            Get-Content -LiteralPath $script:recordPath | ForEach-Object {
                [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($_))
            }
        )
        (ConvertTo-Json -InputObject $received -Compress) |
            Should -Be (ConvertTo-Json -InputObject $expected -Compress)
    }

    It 'preserves a nonzero native child-process exit code' {
        $env:BEAN_AI_STUB_EXIT = '37'
        $failureArgs = [string[]]@('chat', '--prompt', 'failure with spaces')
        & $script:stubExe @failureArgs
        $LASTEXITCODE | Should -Be 37
        $received = [string[]]@(
            Get-Content -LiteralPath $script:recordPath | ForEach-Object {
                [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($_))
            }
        )
        (ConvertTo-Json -InputObject $received -Compress) |
            Should -Be (ConvertTo-Json -InputObject ([string[]]@('chat', '--prompt', 'failure with spaces')) -Compress)
    }

    It 'keeps Run-Riishe bound to its explicit chatArgs array and captures the native status' {
        $scriptText = Get-Content -LiteralPath $script:launchScript -Raw
        $scriptText | Should -Match '\& \$beanAi\.Source @chatArgs'
        $scriptText | Should -Match '\$nativeExitCode = \[int\]\$LASTEXITCODE'
        $scriptText | Should -Match '\$global:LASTEXITCODE = \$nativeExitCode'
        $scriptText | Should -Not -Match '(?m)\$beanAi\.Source\s+@args\b'
        $scriptText | Should -Not -Match '(?m)\$beanAi\.Source\s+\$args\b'
    }
}
