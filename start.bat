@echo off
setlocal

rem sestudio (Windows): serve the web UI over HTTPS (self-signed) on all
rem interfaces so Chromecast/AirPlay work and it is reachable over a port-forward.
rem The casting device must trust the cert once (see the README). No Caddy needed.
rem Ctrl-C in this window stops the app.

rem --python 3.12 is not incidental: uvx otherwise builds the environment on
rem whatever Python it finds first, which ignores this project's
rem requires-python (>=3.11,<3.13) and lands on 3.13.

rem Rebuild the frontend first, so the server serves the current source.
call "%~dp0build.bat" || exit /b 1

rem uvx ignores uv.lock, so pin to it through constraints: a newer Starlette
rem once turned every playlist, subtitle and icon into a 500.
set "PINS=%TEMP%\sestudio-constraints.txt"
uv export --frozen --no-hashes --no-emit-project --no-dev --no-header -o "%PINS%" >nul || exit /b 1

uvx --python 3.12 -c "%PINS%" --with-editable ".[station]" sestudio serve --host 0.0.0.0 --http-port 8081 %*

endlocal
