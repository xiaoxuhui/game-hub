$ErrorActionPreference='Stop'
$root=Split-Path -Parent $MyInvocation.MyCommand.Path
$endpoint='http://127.0.0.1:18427/hub-health.json'
try {
  $config=Get-Content -LiteralPath (Join-Path $root 'games.json') -Raw -Encoding UTF8 | ConvertFrom-Json
  try {$response=Invoke-RestMethod -Uri $endpoint -TimeoutSec 2; $running=($response.app -eq 'game-hub-local-web' -and $response.installationId -eq $config.installationId -and $response.serverVersion -eq 2)}catch{$running=$false}
  $node=(Get-Content -LiteralPath (Join-Path $root 'node-path.txt') -Raw).Trim()
  if(-not (Test-Path -LiteralPath $node -PathType Leaf)){$node=(Get-Command node.exe -ErrorAction Stop).Source}
  $logRoot=Join-Path $root 'sync-logs';New-Item -ItemType Directory -Path $logRoot -Force | Out-Null
  $logName=[DateTime]::Now.ToString('yyyyMMdd-HHmmss')+'-'+[guid]::NewGuid().ToString('N')
  if(-not $running){
    $env:GAME_HUB_LOCAL_ROOT=$root
    $argument='"'+(Join-Path $root 'runtime\local-web\server.mjs')+'"'
    $process=Start-Process -FilePath $node -ArgumentList $argument -WorkingDirectory $root -WindowStyle Hidden -PassThru -RedirectStandardOutput (Join-Path $logRoot ($logName+'-server.log')) -RedirectStandardError (Join-Path $logRoot ($logName+'-server.err.log'))
    for($i=0;$i -lt 50;$i++){Start-Sleep -Milliseconds 200;try{$response=Invoke-RestMethod -Uri $endpoint -TimeoutSec 1;if($response.app -eq 'game-hub-local-web' -and $response.installationId -eq $config.installationId -and $response.serverVersion -eq 2){$running=$true;break}}catch{};if($process.HasExited){break}}
  }
  if(-not $running){throw 'Local Game Hub cannot start; the required port may be in use.'}
  $sync='"'+(Join-Path $root 'runtime\local-web\sync.mjs')+'" "'+$root+'"'
  Start-Process -FilePath $node -ArgumentList $sync -WorkingDirectory $root -WindowStyle Hidden -RedirectStandardOutput (Join-Path $logRoot ($logName+'.log')) -RedirectStandardError (Join-Path $logRoot ($logName+'.err.log'))
  Start-Process 'http://127.0.0.1:18427/'
}catch{$_.Exception.Message | Set-Content -LiteralPath (Join-Path $root 'launch-error.log') -Encoding UTF8;Add-Type -AssemblyName PresentationFramework;[System.Windows.MessageBox]::Show($_.Exception.Message,'Game Hub')|Out-Null}
