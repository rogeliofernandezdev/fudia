param([switch]$Apply)
$ErrorActionPreference = 'Stop'
$config = Get-Content -LiteralPath (Join-Path $PSScriptRoot 'config.json') -Raw | ConvertFrom-Json
$account = "$($config.serviceAccountId)@$($config.project).iam.gserviceaccount.com"
function Invoke-Cloud {
    param([string[]]$Arguments)
    & gcloud @Arguments --project=$($config.project) --quiet
    if ($LASTEXITCODE -ne 0) { throw "gcloud failed: $($Arguments[0..1] -join ' ')" }
}
function Ensure-Resource {
    param([string[]]$Read, [string[]]$Create)
    $existing = Invoke-Cloud -Arguments $Read
    if (-not $existing) { Invoke-Cloud -Arguments $Create }
}
if (-not $Apply) {
    $config | ConvertTo-Json
    Write-Output 'Plan: dedicated VM, subnet, static IPs, IAP/HTTP/HTTPS firewall, runtime identity/secret, private backups and guest metrics. No cutover.'
    exit 0
}
Ensure-Resource -Read @('iam','service-accounts','list',"--filter=email:$account",'--format=value(email)') -Create @('iam','service-accounts','create',$config.serviceAccountId,'--display-name=Fudia chatbot VM dev')
Ensure-Resource -Read @('compute','networks','subnets','list',"--filter=name=$($config.subnet)",'--format=value(name)') -Create @('compute','networks','subnets','create',$config.subnet,"--network=$($config.network)","--region=$($config.region)","--range=$($config.subnetRange)",'--enable-private-ip-google-access')
Ensure-Resource -Read @('compute','addresses','list',"--filter=name=$($config.externalAddressName)",'--format=value(name)') -Create @('compute','addresses','create',$config.externalAddressName,"--region=$($config.region)",'--network-tier=PREMIUM')
Ensure-Resource -Read @('compute','addresses','list',"--filter=name=$($config.instance)-internal",'--format=value(name)') -Create @('compute','addresses','create',"$($config.instance)-internal","--region=$($config.region)","--subnet=$($config.subnet)","--addresses=$($config.internalAddress)")
Ensure-Resource -Read @('compute','firewall-rules','list',"--filter=name=$($config.instance)-iap",'--format=value(name)') -Create @('compute','firewall-rules','create',"$($config.instance)-iap","--network=$($config.network)",'--allow=tcp:22','--source-ranges=35.235.240.0/20',"--target-tags=$($config.instance)")
Ensure-Resource -Read @('compute','firewall-rules','list',"--filter=name=$($config.instance)-web",'--format=value(name)') -Create @('compute','firewall-rules','create',"$($config.instance)-web","--network=$($config.network)",'--allow=tcp:80,tcp:443','--source-ranges=0.0.0.0/0',"--target-tags=$($config.instance)")
Ensure-Resource -Read @('secrets','list',"--filter=name:$($config.runtimeSecret)",'--format=value(name)') -Create @('secrets','create',$config.runtimeSecret,'--replication-policy=automatic','--labels=component=chat-vm,environment=dev')
foreach ($role in @('roles/secretmanager.secretAccessor','roles/secretmanager.secretVersionAdder')) {
    Invoke-Cloud -Arguments @('secrets','add-iam-policy-binding',$config.runtimeSecret,"--member=serviceAccount:$account","--role=$role",'--format=none')
}
foreach ($role in @('roles/logging.logWriter','roles/monitoring.metricWriter')) {
    Invoke-Cloud -Arguments @('projects','add-iam-policy-binding',$config.project,"--member=serviceAccount:$account","--role=$role",'--condition=None','--format=none')
}
$bucket = Invoke-Cloud -Arguments @('storage','buckets','list',"--filter=name=$($config.backupBucket)",'--format=value(name)')
if (-not $bucket) {
    Invoke-Cloud -Arguments @('storage','buckets','create',"gs://$($config.backupBucket)","--location=$($config.region)",'--uniform-bucket-level-access','--public-access-prevention','--retention-period=7d')
    Invoke-Cloud -Arguments @('storage','buckets','update',"gs://$($config.backupBucket)",'--versioning')
}
foreach ($role in @('roles/storage.objectCreator','roles/storage.objectViewer')) {
    Invoke-Cloud -Arguments @('storage','buckets','add-iam-policy-binding',"gs://$($config.backupBucket)","--member=serviceAccount:$account","--role=$role",'--format=none')
}
$publicIp = Invoke-Cloud -Arguments @('compute','addresses','describe',$config.externalAddressName,"--region=$($config.region)",'--format=value(address)')
Ensure-Resource -Read @('compute','instances','list',"--filter=name=$($config.instance)",'--format=value(name)') -Create @('compute','instances','create',$config.instance,"--zone=$($config.zone)","--machine-type=$($config.machineType)","--subnet=$($config.subnet)","--private-network-ip=$($config.internalAddress)","--address=$publicIp","--service-account=$account",'--scopes=https://www.googleapis.com/auth/cloud-platform',"--image=$($config.image)",'--image-project=ubuntu-os-cloud',"--boot-disk-size=$($config.diskGb)GB",'--boot-disk-type=pd-balanced','--no-boot-disk-auto-delete','--shielded-secure-boot','--shielded-vtpm','--shielded-integrity-monitoring',"--tags=$($config.instance)",'--labels=component=chat-vm,environment=dev,migration=prepared',"--metadata=enable-oslogin=TRUE,block-project-ssh-keys=TRUE,disable-legacy-endpoints=TRUE,chat-runtime-secret=$($config.runtimeSecret),chat-backup-bucket=$($config.backupBucket)","--metadata-from-file=startup-script=$(Join-Path $PSScriptRoot 'bootstrap.sh'),chat-runtime-code=$(Join-Path $PSScriptRoot 'runtime.py')")
Write-Output "VM prepared: $($config.instance); public IP: $publicIp. Check startup before TLS or application activation."
