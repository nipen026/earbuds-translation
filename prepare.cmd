@echo off
where node >nul 2>nul
if errorlevel 1 (
 echo Install Node.js 24 from https://nodejs.org/ and reopen this window.
 exit /b 1
)
if /i "%~1"=="meet" goto dependencies
if exist "%ProgramFiles(x86)%\cloudflared\cloudflared.exe" set "PATH=%ProgramFiles(x86)%\cloudflared;%PATH%"
if exist "%ProgramFiles%\cloudflared\cloudflared.exe" set "PATH=%ProgramFiles%\cloudflared;%PATH%"
where cloudflared >nul 2>nul
if errorlevel 1 (
 echo Install Cloudflare Tunnel for Windows from https://developers.cloudflare.com/tunnel/downloads/ and reopen this window.
 exit /b 1
)
:dependencies
if not exist node_modules\ws\package.json (
 echo Installing the ws package from npm for the local call server.
 call npm.cmd ci --ignore-scripts --no-fund --no-audit
 if errorlevel 1 exit /b 1
)
exit /b 0
