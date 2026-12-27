@echo off
rem Универсальный запуск команды с выводом в CMP-терминал (в UTF-8).
chcp 65001 >nul
setlocal
cd /d "%~dp0"
%*
