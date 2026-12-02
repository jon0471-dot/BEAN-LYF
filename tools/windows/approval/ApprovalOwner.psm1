# Windows process-instance probe for the Godot approval claim. No PID-only fallback.
# This module has no dependency on the Python service and can run while offline.
Set-StrictMode -Version Latest

function Get-ApprovalProcessInstance {
    [CmdletBinding()]
    param([Parameter(Mandatory)][ValidateRange(1, 2147483647)][int]$ProcessId,
          [scriptblock]$Probe)
    if ($null -ne $Probe) {
        # Deterministic adapter for simulated PID reuse; production never passes it.
        $result = & $Probe $ProcessId
        if ($result.status -notin @('alive', 'dead', 'unknown') -or
            ($result.status -eq 'alive' -and [string]::IsNullOrEmpty([string]$result.identity))) {
            return @{ status = 'unknown'; identity = '' }
        }
        return @{ status = [string]$result.status; identity = [string]$result.identity }
    }
    try {
        $process = [System.Diagnostics.Process]::GetProcessById($ProcessId)
        $ticks = $process.StartTime.ToUniversalTime().Ticks.ToString([System.Globalization.CultureInfo]::InvariantCulture)
        $process.Refresh()
        if ($process.HasExited) { return @{ status = 'dead'; identity = '' } }
        return @{ status = 'alive'; identity = 'windows-start:' + $ticks }
    } catch [System.ArgumentException] {
        # GetProcessById throws ArgumentException when no process has the PID.
        return @{ status = 'dead'; identity = '' }
    } catch {
        # Access denied, inaccessible creation time, or probe failure cannot
        # establish death; refuse automatic claim takeover.
        return @{ status = 'unknown'; identity = '' }
    }
}

function Test-ApprovalClaimOwner {
    [CmdletBinding()]
    param([Parameter(Mandatory)][AllowEmptyString()][string]$RecordedIdentity,
          [Parameter(Mandatory)][hashtable]$Current)
    if (-not $RecordedIdentity.StartsWith('windows-start:', [StringComparison]::Ordinal) -or
        $RecordedIdentity.Length -le 'windows-start:'.Length) { return 'unknown' }
    if ($Current.status -eq 'dead') { return 'stale' }
    if ($Current.status -ne 'alive' -or [string]::IsNullOrEmpty([string]$Current.identity)) { return 'unknown' }
    if ([string]$Current.identity -ceq $RecordedIdentity) { return 'live' }
    return 'stale' # A different creation identity at the same PID is not the owner.
}

Export-ModuleMember -Function Get-ApprovalProcessInstance, Test-ApprovalClaimOwner
