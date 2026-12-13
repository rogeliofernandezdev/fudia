param(
    [ValidateRange(1024, 65535)]
    [int]$LocalPort = 15432
)

$ErrorActionPreference = 'Stop'
$taskListeners = [System.Net.NetworkInformation.IPGlobalProperties]::GetIPGlobalProperties().GetActiveTcpListeners()
if ($taskListeners | Where-Object Port -eq $LocalPort) {
    Write-Host "El puerto local $LocalPort ya esta en uso; no se inicia otro tunel."
    exit 0
}
$taskRepoRoot = Split-Path (Split-Path $PSScriptRoot -Parent) -Parent
$taskVmConfigPath = Join-Path $taskRepoRoot 'foods-infrastructure/gcp/data-vm/config.json'
$taskVmConfig = Get-Content -LiteralPath $taskVmConfigPath -Raw | ConvertFrom-Json
$taskGcloud = (Get-Command gcloud -ErrorAction Stop).Source

Write-Host "Tunel PostgreSQL: 127.0.0.1:$LocalPort -> $($taskVmConfig.instance):5432"
Write-Host 'Mantener este proceso abierto mientras se ejecuta el backend local.'

# A waiting command selects plink instead of the graphical PuTTY client.
# Avoid -N: gcloud passes flags to its readiness check and would also keep
# that check open instead of proceeding to the actual tunnel session.
& $taskGcloud compute ssh $taskVmConfig.instance `
    "--project=$($taskVmConfig.project)" `
    "--zone=$($taskVmConfig.zone)" `
    --tunnel-through-iap `
    --ssh-key-expire-after=24h `
    '--command=sleep infinity' `
    --ssh-flag=-L `
    "--ssh-flag=127.0.0.1:${LocalPort}:127.0.0.1:5432" `
    --ssh-flag=-batch `
    --quiet
exit $LASTEXITCODE
