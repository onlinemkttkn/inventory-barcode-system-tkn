$ErrorActionPreference='Stop'
$taskInstalled=Join-Path $env:ProgramFiles 'TKN Hardware Service\config.json'
$taskBridge=Join-Path $env:LOCALAPPDATA 'TKN Hardware Service\Bridge\config.json'
$taskConsole=Join-Path $env:LOCALAPPDATA 'TKN Hardware Service\Console\config.json'
$taskSettings=$null
foreach($taskConfig in @($taskInstalled,$taskConsole,$taskBridge)){if(Test-Path -LiteralPath $taskConfig){$taskCandidate=Get-Content -LiteralPath $taskConfig -Raw|ConvertFrom-Json;if([string]$taskCandidate.hardware_token -match '^[a-f0-9]{64}$'){$taskSettings=$taskCandidate;break}}}
if(!$taskSettings){throw 'Install or update the hardware service before pairing.'}
$taskUrl='https://onlinemkttkn.github.io/inventory-barcode-system-tkn/hardware-settings.html#hardware_token='+[Uri]::EscapeDataString($taskSettings.hardware_token)
Start-Process -FilePath $taskUrl
