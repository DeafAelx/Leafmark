@echo off
powershell.exe -NoProfile -NonInteractive -File "%~dp0openwith.ps1" %1
if errorlevel 1 pause
