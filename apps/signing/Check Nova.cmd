@echo off
setlocal
cd /d "%~dp0"
if exist "apps\signing\owner.mjs" cd apps\signing
echo Choose how many live OpenAI tests to run without deploying or controlling the PC.
node owner.mjs --check-nova
set "result=%errorlevel%"
pause
exit /b %result%
