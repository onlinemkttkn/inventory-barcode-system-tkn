#Requires -RunAsAdministrator
$ErrorActionPreference = 'Stop'
$taskInstall = Join-Path $env:ProgramFiles 'TKN Hardware Service'
$taskExe = Join-Path $taskInstall 'TKNHardwareService.exe'
$taskConfig = Join-Path $taskInstall 'config.json'
$taskService = Get-Service -Name TKNHardwareService -ErrorAction SilentlyContinue
if ($taskService) {
  $taskRegistered = (Get-CimInstance Win32_Service -Filter "Name='TKNHardwareService'").PathName.Trim('"')
  if ($taskRegistered -ne $taskExe) { throw 'Unexpected service path. No changes made.' }
}
$taskCompiler = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
if (!(Test-Path -LiteralPath $taskCompiler)) { $taskCompiler = Join-Path $env:WINDIR 'Microsoft.NET\Framework\v4.0.30319\csc.exe' }
$taskBuild = Join-Path ([IO.Path]::GetTempPath()) ('TKNHardwareService-' + [guid]::NewGuid().ToString('N') + '.exe')
& $taskCompiler /nologo /target:exe "/out:$taskBuild" /reference:System.ServiceProcess.dll /reference:System.Web.Extensions.dll (Join-Path $PSScriptRoot 'Program.cs')
if ($LASTEXITCODE -ne 0) { throw 'Build failed. Installed service was not changed.' }
New-Item -ItemType Directory -Path $taskInstall -Force | Out-Null
$taskBackup = Join-Path $taskInstall ('backups\' + [DateTime]::UtcNow.ToString('yyyyMMdd-HHmmss'))
New-Item -ItemType Directory -Path $taskBackup -Force | Out-Null
foreach ($taskFile in @($taskExe,$taskConfig)) { if (Test-Path -LiteralPath $taskFile) { Copy-Item -LiteralPath $taskFile -Destination $taskBackup } }
try {
  if ($taskService) { Stop-Service -Name TKNHardwareService; (Get-Service TKNHardwareService).WaitForStatus('Stopped',[TimeSpan]::FromSeconds(20)) }
  Copy-Item -LiteralPath $taskBuild -Destination $taskExe -Force
  if (!(Test-Path -LiteralPath $taskConfig)) { Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'config.json') -Destination $taskConfig }
  if (!$taskService) { New-Service -Name TKNHardwareService -BinaryPathName ('"'+$taskExe+'"') -DisplayName 'TKN POS Hardware Service' -StartupType Automatic | Out-Null }
  Set-Service -Name TKNHardwareService -StartupType Automatic
  & sc.exe failure TKNHardwareService reset= 86400 actions= restart/5000/restart/10000/restart/30000 | Out-Null
  if($LASTEXITCODE -ne 0){throw 'Unable to configure hardware service recovery.'}
  Start-Service -Name TKNHardwareService
  $taskPort = (Get-Content -LiteralPath $taskConfig -Raw | ConvertFrom-Json).port
  $taskHealth = $null
  for ($taskAttempt=0; $taskAttempt -lt 10; $taskAttempt++) {
    try { $taskHealth=Invoke-RestMethod -Uri "http://127.0.0.1:$taskPort/health" -TimeoutSec 2; break } catch { Start-Sleep -Milliseconds 500 }
  }
  if (!$taskHealth.ok -or $taskHealth.version -ne '1.2.0' -or !$taskHealth.token_required) { throw 'Updated service health check failed.' }
  $taskHealth | ConvertTo-Json
  if (!$taskHealth.printer_ready) { Write-Warning ('Service updated; printer still needs attention: ' + $taskHealth.printer_error) }
} catch {
  $taskFailure=$_
  if (Test-Path -LiteralPath (Join-Path $taskBackup 'TKNHardwareService.exe')) {
    Stop-Service -Name TKNHardwareService -ErrorAction SilentlyContinue
    Copy-Item -LiteralPath (Join-Path $taskBackup 'TKNHardwareService.exe') -Destination $taskExe -Force
    if(Test-Path -LiteralPath (Join-Path $taskBackup 'config.json')){Copy-Item -LiteralPath (Join-Path $taskBackup 'config.json') -Destination $taskConfig -Force}
    Start-Service -Name TKNHardwareService
  }
  throw $taskFailure
} finally { if (Test-Path -LiteralPath $taskBuild) { Remove-Item -LiteralPath $taskBuild } }
