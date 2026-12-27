@echo off
cd /d "%~dp0"
set "CARGO_HOME=%CD%\.tools\cargo"
if exist ".tools\rustup" set "RUSTUP_HOME=%CD%\.tools\rustup"
set "npm_config_cache=%CD%\.tools\npm"
set "PATH=%CARGO_HOME%\bin;%PATH%"
