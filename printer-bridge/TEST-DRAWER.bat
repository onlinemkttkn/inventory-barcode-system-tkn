@echo off
setlocal
echo Sending cash drawer test command...
powershell.exe -NoLogo -NoProfile -Command ^
  "$c=Get-Content -LiteralPath (Join-Path $env:LOCALAPPDATA 'TKN Hardware Service\Bridge\config.json') -Raw|ConvertFrom-Json;try { Invoke-RestMethod -Method Post -Uri ('http://127.0.0.1:'+$c.port+'/drawer') -Headers @{'X-TKN-Hardware-Token'=$c.hardware_token} -TimeoutSec 5 | ConvertTo-Json } catch { Write-Host $_.Exception.Message -ForegroundColor Red; exit 1 }"
pause
