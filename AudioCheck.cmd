@echo off
cd /d "%~dp0"
call prepare.cmd
if not errorlevel 1 node start.mjs --audio-check
pause
