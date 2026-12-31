@echo off
setlocal
cd /d "%~dp0"
if exist "apps\signing\owner.mjs" cd apps\signing
echo SignFlow - update the existing signflow-signing.signflow.workers.dev service
echo This keeps the existing keys and limits and tests Nova with up to 3 live requests.
if not exist "owner.mjs" (
  echo Extract the entire owner ZIP before opening this file.
  pause
  exit /b 1
)
node -e "const [a,b]=process.versions.node.split('.').map(Number);process.exit(a>22||(a===22&&b>=19)?0:1)"
if errorlevel 1 (
  echo Install Node.js 26 LTS from https://nodejs.org/ and reopen this file.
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
node owner.mjs --update-nova
set "result=%errorlevel%"
pause
exit /b %result%
