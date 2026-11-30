[CmdletBinding()]
param(
    [Parameter(Mandatory = $true)][string]$ModelPath
)
$ErrorActionPreference = 'Stop'
$resolvedModel = [IO.Path]::GetFullPath($ModelPath)
$processes = @(Get-CimInstance Win32_Process -Filter "Name='llama-server.exe'" | Where-Object {
    $_.CommandLine -and $_.CommandLine.IndexOf($resolvedModel, [StringComparison]::OrdinalIgnoreCase) -ge 0
})
if ($processes.Count -gt 0) {
    $pids = ($processes | ForEach-Object { $_.ProcessId }) -join ', '
    throw "A llama-server referencing this model remains (PID $pids). Do not kill by name. Return to the owning bean-ai chat and press Ctrl+C/Ctrl+Break, allow its async cleanup, then rerun this check."
}
Write-Host 'No llama-server process referencing this model is running.'
Write-Host 'bean-ai chat owns its server for one turn and performs graceful shutdown on completion or cancellation; this script never terminates unrelated processes.'
