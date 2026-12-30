@echo off
setlocal
cd /d "%~dp0"
if exist "apps\signing\owner.mjs" cd apps\signing
echo SignFlow - connect Flow Dive to signflow-signing.signflow.workers.dev
echo Enter your OpenAI project key only when the hidden input prompt appears.
if not exist "interpret.mjs" (
  echo Extract the entire owner ZIP before opening this file.
  pause
  exit /b 1
)
node -e "const [a,b]=process.versions.node.split('.').map(Number);process.exit(a>22||(a===22&&b>=19)?0:1)"
if errorlevel 1 (
  echo Install Node.js 24 LTS from https://nodejs.org/ and reopen this file.
  pause
  exit /b 1
)
echo Installing the Cloudflare update tool...
call npm ci --ignore-scripts --no-audit --no-fund
if errorlevel 1 (
  echo The update tool could not be installed. No update was attempted.
  pause
  exit /b 1
)
node owner.mjs --connect-dive
set "result=%errorlevel%"
pause
exit /b %result%
