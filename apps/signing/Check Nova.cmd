@echo off
setlocal
cd /d "%~dp0"
if exist "apps\signing\owner.mjs" cd apps\signing
echo This runs up to 3 live OpenAI checks without deploying or controlling the PC.
node owner.mjs --check-nova
set "result=%errorlevel%"
pause
exit /b %result%
