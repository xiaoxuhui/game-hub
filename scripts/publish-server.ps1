param(
    [string]$Candidate,
    [string]$Game,
    [string]$Apk,
    [switch]$Rebuild,
    [switch]$Publish
)
$ErrorActionPreference='Stop'
$workspace=Split-Path (Split-Path $PSScriptRoot -Parent) -Parent
$publisher=Join-Path $workspace 'game-hub-server\renew\publish.py'
$python=Join-Path $HOME '.cache\codex-runtimes\codex-primary-runtime\dependencies\python\python.exe'
if(!(Test-Path -LiteralPath $publisher -PathType Leaf)){throw 'Run on the configured game server publishing workstation.'}
if([bool]$Candidate -ne [bool]$Game){throw 'Supply both -Candidate and -Game.'}
$arguments=@('-B',$publisher)
if($Candidate){$arguments+=@('--candidate',(Resolve-Path -LiteralPath $Candidate).Path,'--game',$Game)}
if($Apk){$arguments+=@('--apk',(Resolve-Path -LiteralPath $Apk).Path)}
if($Rebuild){$arguments+='--rebuild'}
if($Publish){$arguments+='--publish'}
& $python @arguments
if($LASTEXITCODE){throw "Server release failed ($LASTEXITCODE)"}
