param([string]$PrinterName='RONGTA 80mm Series Printer',[int]$Port=17891,[switch]$ServiceMode)
$ErrorActionPreference='Stop'
$taskSource=Join-Path $PSScriptRoot '..\hardware-service\Program.cs'
$taskDirectory=Join-Path $env:LOCALAPPDATA $(if($ServiceMode){'TKN Hardware Service\Console'}else{'TKN Hardware Service\Bridge'})
New-Item -ItemType Directory -Path $taskDirectory -Force | Out-Null
$taskCompiler=Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
if(!(Test-Path -LiteralPath $taskCompiler)){$taskCompiler=Join-Path $env:WINDIR 'Microsoft.NET\Framework\v4.0.30319\csc.exe'}
$taskExe=Join-Path $taskDirectory 'TKNHardwareBridge.exe'
& $taskCompiler /nologo /target:exe "/out:$taskExe" /reference:System.ServiceProcess.dll /reference:System.Web.Extensions.dll $taskSource
if($LASTEXITCODE -ne 0){throw 'Hardware bridge build failed.'}
$taskConfig=Join-Path $taskDirectory 'config.json'
$taskInstalled=Join-Path $env:ProgramFiles 'TKN Hardware Service\config.json'
if(Test-Path -LiteralPath $taskInstalled){$taskSettings=Get-Content -LiteralPath $taskInstalled -Raw|ConvertFrom-Json}
elseif(Test-Path -LiteralPath $taskConfig){$taskSettings=Get-Content -LiteralPath $taskConfig -Raw|ConvertFrom-Json}
else{$taskSettings=[PSCustomObject]@{port=$Port;printer_name=$PrinterName;try_pin5=$true}}
$taskSettings.port=$Port;$taskSettings.printer_name=$PrinterName
$taskSettings|ConvertTo-Json -Depth 5|Set-Content -LiteralPath $taskConfig -Encoding UTF8
Write-Host 'Secure bridge is starting. Run hardware-service\CONNECT-WEB.bat to pair this browser.'
if($ServiceMode){& $taskExe --console}else{& $taskExe --console --bridge}
