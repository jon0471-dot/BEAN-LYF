param([Parameter(Mandatory)][ValidateRange(1, 2147483647)][int]$ProcessId)
Import-Module (Join-Path $PSScriptRoot 'ApprovalOwner.psm1') -Force
$result = Get-ApprovalProcessInstance -ProcessId $ProcessId
if ($result.status -eq 'dead') { [Console]::Out.WriteLine('dead'); exit 0 }
if ($result.status -eq 'alive' -and $result.identity -match '^windows-start:[0-9]+$') {
    [Console]::Out.WriteLine('alive|' + $result.identity); exit 0
}
[Console]::Out.WriteLine('unknown')
exit 2
