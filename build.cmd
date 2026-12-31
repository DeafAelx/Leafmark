@echo off
rem Leafmark Windows x64. Both portable packages include Java and LanguageTool.
call local.cmd
where cargo >nul 2>nul || (echo Rust stable MSVC required & exit /b 1)
where python >nul 2>nul || (echo Python 3.11+ required & exit /b 1)
call npm.cmd ci --no-fund --no-audit || exit /b 1
node scripts\prepare-dicts.cjs || exit /b 1
node scripts\build-worker.cjs || exit /b 1
call npm.cmd run build || exit /b 1
node portable.cjs || exit /b 1
cargo test --release --locked || exit /b 1
cargo build --release --locked || exit /b 1
python scripts\pack-windows.py Stable || exit /b 1
if /I "%~1"=="stable" exit /b 0
call npm.cmd run build:ai || exit /b 1
cargo test --features ai --release --locked || exit /b 1
cargo build --features ai --release --locked || exit /b 1
python scripts\pack-windows.py AI || exit /b 1
