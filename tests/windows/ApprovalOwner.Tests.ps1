#requires -Modules Pester
Describe 'Windows approval owner creation identity' {
    BeforeAll {
        Import-Module (Join-Path $PSScriptRoot '..\..\tools\windows\approval\ApprovalOwner.psm1') -Force
        $script:child = Start-Process -FilePath 'powershell.exe' -ArgumentList '-NoProfile', '-Command', 'Start-Sleep -Seconds 60' -PassThru -WindowStyle Hidden
    }
    AfterAll { if ($script:child -and -not $script:child.HasExited) { Stop-Process -Id $script:child.Id -Force } }
    It 'records creation time for a real live subprocess and preserves it on restart of the probe' {
        $first = Get-ApprovalProcessInstance -ProcessId $script:child.Id
        $second = Get-ApprovalProcessInstance -ProcessId $script:child.Id
        $first.status | Should -Be 'alive'
        $first.identity | Should -Match '^windows-start:[0-9]+$'
        $second.identity | Should -BeExactly $first.identity
        (Test-ApprovalClaimOwner -RecordedIdentity $first.identity -Current $second) | Should -Be 'live'
    }
    It 'simulates a recycled PID without treating it as the previous owner' {
        $pidValue = $script:child.Id
        $first = Get-ApprovalProcessInstance -ProcessId $pidValue
        $reused = Get-ApprovalProcessInstance -ProcessId $pidValue -Probe { param($id) @{ status='alive'; identity='windows-start:1' } }
        (Test-ApprovalClaimOwner -RecordedIdentity $first.identity -Current $reused) | Should -Be 'stale'
        (Test-ApprovalClaimOwner -RecordedIdentity '' -Current $first) | Should -Be 'unknown'
        (Test-ApprovalClaimOwner -RecordedIdentity $first.identity -Current @{status='unknown';identity=''}) | Should -Be 'unknown'
    }
    It 'identifies termination without PID-only fallback' {
        $pidValue = $script:child.Id
        $recorded = (Get-ApprovalProcessInstance -ProcessId $pidValue).identity
        Stop-Process -Id $pidValue -Force
        $script:child.WaitForExit(10000) | Should -BeTrue
        $dead = Get-ApprovalProcessInstance -ProcessId $pidValue
        $dead.status | Should -Be 'dead'
        (Test-ApprovalClaimOwner -RecordedIdentity $recorded -Current $dead) | Should -Be 'stale'
        $replacement = Start-Process -FilePath 'powershell.exe' -ArgumentList '-NoProfile', '-Command', 'Start-Sleep -Seconds 2' -PassThru -WindowStyle Hidden
        try {
            (Get-ApprovalProcessInstance -ProcessId $replacement.Id).identity | Should -Not -BeExactly $recorded
        } finally { Stop-Process -Id $replacement.Id -Force -ErrorAction SilentlyContinue }
    }
}
