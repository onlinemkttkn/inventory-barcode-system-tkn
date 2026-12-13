@echo off
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0CONNECT-WEB.ps1"
if errorlevel 1 pause
