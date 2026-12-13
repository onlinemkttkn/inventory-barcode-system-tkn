@echo off
setlocal EnableExtensions
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0UPDATE-SERVICE.ps1"
if errorlevel 1 (
  echo Installation or update failed. Run this file as Administrator.
  pause
  exit /b 1
)
echo Hardware service installed or updated. Existing printer configuration was preserved.
call "%~dp0CONNECT-WEB.bat"
pause
