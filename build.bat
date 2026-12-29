@echo off
setlocal

rem Rebuild frontend\dist, which the running server serves.
cd /d "%~dp0frontend"

rem First run, or a pull that changed dependencies: install them.
rem npm ls fails when a package is missing or has the wrong version.
call npm ls >nul 2>&1 || call npm ci || exit /b 1
call npm run build || exit /b 1

endlocal
