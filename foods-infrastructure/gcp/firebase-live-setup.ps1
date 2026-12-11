param(
  [Parameter(Mandatory)][ValidatePattern('^[a-z][a-z0-9-]{4,28}[a-z0-9]$')][string]$Project,
  [Parameter(Mandatory)][ValidatePattern('^[0-9]+$')][string]$ProjectNumber,
  [Parameter(Mandatory)][string]$OutputPath,
  [switch]$Apply
)
$ErrorActionPreference='Stop'
if(-not $Apply){Write-Output 'Plan: enable Firebase, initialize custom-token authentication if absent, restrict a dedicated public API key, publish deny-by-default scoped rules. Use -Apply to execute.';exit 0}
# Credentials stay in process memory. No service-account private key is created.
$eventAccessToken=(& gcloud auth print-access-token --project=$Project --quiet)
if($LASTEXITCODE -ne 0 -or -not $eventAccessToken){throw 'Google authentication unavailable.'}
function Invoke-EventGoogleApi([string]$Method,[string]$Uri,$Body=$null,[bool]$AllowMissing=$false){
  if(([uri]$Uri).Host -notmatch '^[a-z]+\.googleapis\.com$'){throw 'Unexpected Google API host.'}
  $arguments=@{Method=$Method;Uri=$Uri;Headers=@{Authorization="Bearer $eventAccessToken";'x-goog-user-project'=$Project};TimeoutSec=45}
  if($null -ne $Body){$arguments.ContentType='application/json';$arguments.Body=ConvertTo-Json -InputObject $Body -Depth 30 -Compress}
  try{return Invoke-RestMethod @arguments}catch{
    $status=[int]$_.Exception.Response.StatusCode
    if($AllowMissing -and $status -eq 404){return $null}
    throw "Google API $Method $(([uri]$Uri).Host) returned HTTP $status."
  }
}
function Wait-EventGoogleOperation([string]$HostName,$Operation){
  for($attempt=0;$attempt -lt 30;$attempt++){
    if($Operation.done){if($Operation.error){throw "Google provisioning operation failed ($($Operation.error.code))."};return $Operation.response}
    Start-Sleep -Seconds 2
    $Operation=Invoke-EventGoogleApi GET "https://$HostName/$($Operation.name)" $null $true
    # Some completed provisioning operations are removed immediately. The
    # caller verifies the resulting named resource before using it.
    if(-not $Operation){return $null}
  }
  throw 'Google provisioning remains pending; rerun after checking the operation.'
}

$firebaseBase="https://firebase.googleapis.com/v1beta1"
$firebase=Invoke-EventGoogleApi GET "$firebaseBase/projects/$Project" $null $true
if(-not $firebase){
  $operation=Invoke-EventGoogleApi POST "$firebaseBase/projects/${Project}:addFirebase" @{}
  $null=Wait-EventGoogleOperation 'firebase.googleapis.com/v1beta1' $operation
}
Write-Output 'Firebase attached to the existing Google Cloud project.'

$auth=Invoke-EventGoogleApi GET "https://identitytoolkit.googleapis.com/admin/v2/projects/$Project/config" $null $true
if(-not $auth){
  $null=Invoke-EventGoogleApi POST "https://identitytoolkit.googleapis.com/v2/projects/$Project/identityPlatform:initializeAuth" @{}
  # Custom tokens need no anonymous, password, SMS or social sign-in provider.
  $null=Invoke-EventGoogleApi PATCH "https://identitytoolkit.googleapis.com/admin/v2/projects/$Project/config?updateMask=signIn.email.enabled,signIn.anonymous.enabled" @{signIn=@{email=@{enabled=$false};anonymous=@{enabled=$false}}}
}
Write-Output 'Custom-token authentication available; existing providers preserved.'

$keyName="projects/$ProjectNumber/locations/global/keys/fudia-live-web-dev"
$keyBase='https://apikeys.googleapis.com/v2'
$restrictions=@{apiTargets=@(@{service='identitytoolkit.googleapis.com'},@{service='securetoken.googleapis.com'},@{service='firestore.googleapis.com'})}
$key=Invoke-EventGoogleApi GET "$keyBase/$keyName" $null $true
if(-not $key){
  $operation=Invoke-EventGoogleApi POST "$keyBase/projects/$ProjectNumber/locations/global/keys?keyId=fudia-live-web-dev" @{displayName='Fudia live browser identifier';restrictions=$restrictions}
  $null=Wait-EventGoogleOperation 'apikeys.googleapis.com/v2' $operation
}else{
  $operation=Invoke-EventGoogleApi PATCH "$keyBase/${keyName}?updateMask=restrictions" @{name=$keyName;restrictions=$restrictions;etag=$key.etag}
  $null=Wait-EventGoogleOperation 'apikeys.googleapis.com/v2' $operation
}
# API restrictions work with privacy-preserving public links that deliberately
# send no Referer. Authorization is in the custom claims and Firestore rules.
$verified=Invoke-EventGoogleApi GET "$keyBase/$keyName"
$actualServices=(@($verified.restrictions.apiTargets.service)|Sort-Object)-join ','
$expectedServices=(@($restrictions.apiTargets.service)|Sort-Object)-join ','
if($actualServices -ne $expectedServices){throw 'The dedicated public key does not have the expected API restrictions.'}
$publicKey=Invoke-EventGoogleApi GET "$keyBase/$keyName/keyString"

$rules=[IO.File]::ReadAllText((Join-Path $PSScriptRoot '../firestore/firestore.rules'))
$ruleBase="https://firebaserules.googleapis.com/v1/projects/$Project"
$ruleset=Invoke-EventGoogleApi POST "$ruleBase/rulesets" @{source=@{files=@(@{name='firestore.rules';content=$rules})}}
$releaseName="projects/$Project/releases/cloud.firestore"
$release=Invoke-EventGoogleApi GET "$ruleBase/releases/cloud.firestore" $null $true
if($release){$null=Invoke-EventGoogleApi PATCH "$ruleBase/releases/cloud.firestore" @{release=@{name=$releaseName;rulesetName=$ruleset.name};updateMask='rulesetName'}}
else{$null=Invoke-EventGoogleApi POST "$ruleBase/releases" @{name=$releaseName;rulesetName=$ruleset.name}}

# The output contains only public configuration, never OAuth/custom/ID tokens.
$configuration=@{GCP_FIREBASE_WEB_API_KEY=$publicKey.keyString;GCP_LIVE_TRANSPORT='firestore';ruleset=$ruleset.name}
[IO.File]::WriteAllText($OutputPath,(ConvertTo-Json $configuration),[Text.UTF8Encoding]::new($false))
Write-Output "Scoped Firestore rules published. Public configuration saved to $OutputPath."
$eventAccessToken=$null
