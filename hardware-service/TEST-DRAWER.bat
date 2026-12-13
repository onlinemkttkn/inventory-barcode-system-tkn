@echo off
powershell.exe -NoProfile -Command "$c=Get-Content -LiteralPath (Join-Path $env:ProgramFiles 'TKN Hardware Service\config.json') -Raw|ConvertFrom-Json;try { Invoke-RestMethod -Method Post ('http://127.0.0.1:'+$c.port+'/drawer') -Headers @{'X-TKN-Hardware-Token'=$c.hardware_token} | ConvertTo-Json } catch { Write-Host $_.Exception.Message -ForegroundColor Red }"
pause
