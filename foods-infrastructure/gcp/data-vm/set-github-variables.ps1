param([switch]$Apply, [switch]$DatabaseCopyVerified)

$ErrorActionPreference = 'Stop'
if ($Apply -and -not $DatabaseCopyVerified) {
    throw 'Verifica la copia final, TLS y recuperación antes de cambiar las variables.'
}
$taskConfig = Get-Content -LiteralPath (Join-Path $PSScriptRoot 'config.json') -Raw | ConvertFrom-Json
$taskBase = 'https://api.github.com/repos/rogeliofernandezdev/fudia/environments/gcp-dev/variables'
# Git Credential Manager returns the existing credential in memory. Never print it.
$taskLines = (@('protocol=https', 'host=github.com', '', '') -join [Environment]::NewLine) | git credential fill
$taskCredential = @{}
foreach ($taskLine in $taskLines) {
    $taskPair = $taskLine -split '=', 2
    if ($taskPair.Count -eq 2) { $taskCredential[$taskPair[0]] = $taskPair[1] }
}
if (-not $taskCredential['password']) { throw 'Falta una sesión de GitHub autorizada.' }
$taskHeaders = @{ Authorization = ('Bearer ' + $taskCredential['password']); Accept = 'application/vnd.github+json' }
try {
    $taskResponse = Invoke-RestMethod -Headers $taskHeaders -Uri ($taskBase + '?per_page=100')
    $taskCurrent = @{}
    foreach ($taskVariable in $taskResponse.variables) { $taskCurrent[$taskVariable.name] = $taskVariable.value }
    if ($taskCurrent['GCP_PROJECT_ID'] -ne $taskConfig.project) { throw 'El environment no corresponde al proyecto revisado.' }
    function Replace-Reference([string]$references, [string]$key, [string]$value) {
        $taskEntries = @($references -split ',')
        $taskMatches = @($taskEntries | Where-Object { $_ -match ('^' + $key + '=') })
        if ($taskMatches.Count -ne 1) { throw ('Referencia ausente o duplicada: ' + $key) }
        return (($taskEntries | ForEach-Object { if ($_ -match ('^' + $key + '=')) { $key + '=' + $value } else { $_ } }) -join ',')
    }
    $taskDesired = [ordered]@{
        GCP_DATABASE_NETWORK = $taskConfig.network
        GCP_DATABASE_SUBNET = $taskConfig.clientSubnet
        GCP_DATABASE_CA_SECRET = ($taskConfig.databaseCASecret + ':1')
        GCP_MIGRATION_DATABASE_SECRET = ($taskConfig.databaseSecret + ':1')
        GCP_IMAGE_PROCESSOR_DATABASE_SECRET = ($taskConfig.databaseSecret + ':1')
        GCP_BACKEND_SECRETS = (Replace-Reference $taskCurrent['GCP_BACKEND_SECRETS'] 'DATABASE_URL' ($taskConfig.databaseSecret + ':1'))
        GCP_CONCIERGE_SECRETS = (Replace-Reference $taskCurrent['GCP_CONCIERGE_SECRETS'] 'REDIS_URL' ($taskConfig.redisSecret + ':1'))
        GCP_CONCIERGE_REDIS_CA_SECRET = ($taskConfig.redisCASecret + ':1')
        GCP_CONCIERGE_SUBNET = $taskConfig.clientSubnet
        DATABASE_MAX_CONNS = '4'
    }
    if (-not $Apply) {
        $taskDesired | ConvertTo-Json
        Write-Output 'Plan only. GCP_CLOUD_SQL_INSTANCE must be removed after the verified copy.'
        return
    }
    foreach ($taskName in $taskDesired.Keys) {
        $taskBody = @{ name = $taskName; value = [string]$taskDesired[$taskName] } | ConvertTo-Json -Compress
        if ($taskCurrent.ContainsKey($taskName)) {
            Invoke-RestMethod -Method Patch -Headers $taskHeaders -Uri ($taskBase + '/' + $taskName) -ContentType 'application/json' -Body $taskBody | Out-Null
        } else {
            Invoke-RestMethod -Method Post -Headers $taskHeaders -Uri $taskBase -ContentType 'application/json' -Body $taskBody | Out-Null
        }
        Write-Output ('Updated ' + $taskName)
    }
    if ($taskCurrent.ContainsKey('GCP_CLOUD_SQL_INSTANCE')) {
        Invoke-RestMethod -Method Delete -Headers $taskHeaders -Uri ($taskBase + '/GCP_CLOUD_SQL_INSTANCE') | Out-Null
        Write-Output 'Removed the old socket variable; source Cloud SQL resource retained.'
    }
} finally {
    $taskCredential = $null
    $taskHeaders = $null
    $taskLines = $null
}
