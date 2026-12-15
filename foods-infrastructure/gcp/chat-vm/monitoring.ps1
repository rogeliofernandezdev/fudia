$ErrorActionPreference = 'Stop'
$config = Get-Content -LiteralPath (Join-Path $PSScriptRoot 'config.json') -Raw | ConvertFrom-Json
$instanceId = & gcloud compute instances describe $config.instance --project=$($config.project) --zone=$($config.zone) '--format=value(id)'
if ($LASTEXITCODE) { throw 'Unable to resolve VM identity' }
# Token stays in memory; never print headers, credentials or API error bodies.
$taskToken = & gcloud auth print-access-token --project=$($config.project) --quiet
if ($LASTEXITCODE) { throw 'Unable to authenticate monitoring configuration' }
$headers = @{ Authorization = "Bearer $taskToken" }
$base = "https://monitoring.googleapis.com/v3/projects/$($config.project)"
try {
    $existing = @()
    $pageToken = ''
    do {
        $page = Invoke-RestMethod -Uri "$base/alertPolicies?pageSize=1000&pageToken=$pageToken" -Headers $headers
        $existing += $page.alertPolicies
        $pageToken = $page.nextPageToken
    } while ($pageToken)
    $definitions = @(
        @{ name = 'Fudia chat dev - CPU above 70 percent'; metric = 'compute.googleapis.com/instance/cpu/utilization'; threshold = 0.70; extra = '' },
        @{ name = 'Fudia chat dev - memory above 75 percent'; metric = 'agent.googleapis.com/memory/percent_used'; threshold = 75; extra = ' AND metric.labels.state="used"' },
        @{ name = 'Fudia chat dev - disk above 80 percent'; metric = 'agent.googleapis.com/disk/percent_used'; threshold = 80; extra = ' AND metric.labels.state="used"' }
    )
    foreach ($definition in $definitions) {
        $filter = "resource.type=`"gce_instance`" AND resource.labels.instance_id=`"$instanceId`" AND metric.type=`"$($definition.metric)`"$($definition.extra)"
        $policy = @{
            displayName = $definition.name
            combiner = 'OR'
            enabled = $true
            userLabels = @{ component = 'chat-vm'; environment = 'dev' }
            documentation = @{ mimeType = 'text/markdown'; content = 'VM dedicada del chatbot. Revisar memoria/CPU, persistencia Redis, espacio libre y backlog antes de elevar concurrencia. Sin capacidad productiva certificada. Incidentes visibles en Cloud Monitoring; destino de notificacion pendiente.' }
            alertStrategy = @{ autoClose = '1800s' }
            conditions = @(@{
                displayName = $definition.name
                conditionThreshold = @{
                    filter = $filter
                    comparison = 'COMPARISON_GT'
                    thresholdValue = $definition.threshold
                    duration = '300s'
                    aggregations = @(@{ alignmentPeriod = '60s'; perSeriesAligner = 'ALIGN_MEAN' })
                    trigger = @{ count = 1 }
                }
            })
        }
        $current = $existing | Where-Object displayName -EQ $definition.name
        if (@($current).Count -gt 1) { throw 'Duplicate managed monitoring policy; inspect before editing' }
        if (-not $current) {
            $created = Invoke-RestMethod -Method Post -Uri "$base/alertPolicies" -Headers $headers -ContentType 'application/json' -Body ($policy | ConvertTo-Json -Depth 15)
            Write-Output "Created alert: $($created.displayName) [$($created.name)]"
        } else {
            Write-Output "Retained alert: $($current.displayName) [$($current.name)]"
        }
    }
    $healthAlertName = 'Fudia chat dev - backup or TLS failure'
    if (-not ($existing | Where-Object displayName -EQ $healthAlertName)) {
        $healthPolicy = @{
            displayName = $healthAlertName
            combiner = 'OR'
            enabled = $true
            userLabels = @{ component = 'chat-vm'; environment = 'dev' }
            alertStrategy = @{ autoClose = '1800s'; notificationRateLimit = @{ period = '3600s' } }
            conditions = @(@{
                displayName = $healthAlertName
                conditionMatchedLog = @{
                    filter = "resource.type=`"gce_instance`" AND resource.labels.instance_id=`"$instanceId`" AND (jsonPayload.message:`"FUDIA_CHAT_INFRA_FAILURE`" OR textPayload:`"FUDIA_CHAT_INFRA_FAILURE`")"
                }
            })
        }
        $created = Invoke-RestMethod -Method Post -Uri "$base/alertPolicies" -Headers $headers -ContentType 'application/json' -Body ($healthPolicy | ConvertTo-Json -Depth 15)
        Write-Output "Created alert: $($created.displayName) [$($created.name)]"
    }
    $dashboardBase = "https://monitoring.googleapis.com/v1/projects/$($config.project)/dashboards"
    $dashboards = Invoke-RestMethod -Uri "$($dashboardBase)?pageSize=100" -Headers $headers
    $dashboard = $dashboards.dashboards | Where-Object displayName -EQ 'Fudia chatbot VM dev'
    if (-not $dashboard) {
        $widgets = foreach ($definition in $definitions) {
            @{
                title = $definition.name
                xyChart = @{
                    chartOptions = @{ mode = 'COLOR' }
                    dataSets = @(@{
                        plotType = 'LINE'
                        timeSeriesQuery = @{
                            timeSeriesFilter = @{
                                filter = "resource.type=`"gce_instance`" AND resource.labels.instance_id=`"$instanceId`" AND metric.type=`"$($definition.metric)`"$($definition.extra)"
                                aggregation = @{ alignmentPeriod = '60s'; perSeriesAligner = 'ALIGN_MEAN' }
                            }
                        }
                    })
                }
            }
        }
        $body = @{ displayName = 'Fudia chatbot VM dev'; gridLayout = @{ columns = 2; widgets = @($widgets) } }
        $dashboard = Invoke-RestMethod -Method Post -Uri $dashboardBase -Headers $headers -ContentType 'application/json' -Body ($body | ConvertTo-Json -Depth 15)
    }
    Write-Output "Dashboard: $($dashboard.name)"
} catch {
    throw 'Monitoring configuration failed; provider payload withheld to protect authentication context'
} finally {
    $headers.Clear()
    Remove-Variable taskToken -ErrorAction SilentlyContinue
}
