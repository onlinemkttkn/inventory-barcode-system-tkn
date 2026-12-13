@echo off
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0..\printer-bridge\start-rongta-bridge.ps1" -Port 17890 -ServiceMode
pause
