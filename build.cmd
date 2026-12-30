@echo off
rem Сборка Leafmark 0.3.2: интерфейс, автономный HTML, тесты Rust и exe.
call local.cmd
where cargo >nul 2>nul || (echo Rust stable MSVC required & exit /b 1)
call npm.cmd install --no-fund --no-audit || exit /b 1
node scripts\prepare-dicts.cjs || exit /b 1
node scripts\build-worker.cjs || exit /b 1
call npm.cmd run build || exit /b 1
node portable.cjs || exit /b 1
cargo test --release --locked || exit /b 1
cargo build --release --locked || exit /b 1
copy /y target\release\leafmark.exe Leafmark.exe
