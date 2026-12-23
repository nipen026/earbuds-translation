@echo off
cd /d "%~dp0"
call prepare.cmd meet
if errorlevel 1 goto done
powershell.exe -NoProfile -Command "$secret=Read-Host 'Gemini API key (hidden, local process only)' -AsSecureString; $env:GEMINI_API_KEY=[System.Net.NetworkCredential]::new('',$secret).Password; node start.mjs --meet"
:done
pause
