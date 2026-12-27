@echo off
call local.cmd
where cargo >nul 2>nul || (echo Rust stable MSVC required & exit /b 1)
call npm.cmd install --no-fund --no-audit || exit /b 1
call npm.cmd run build || exit /b 1
node portable.cjs || exit /b 1
cargo test --release || exit /b 1
cargo build --release || exit /b 1
copy /y target\release\leafmark.exe Leafmark.exe
