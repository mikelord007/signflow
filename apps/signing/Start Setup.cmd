@echo off
setlocal
cd /d "%~dp0"
if exist "apps\signing\owner.mjs" cd apps\signing
echo SignFlow - owner setup
node -e "const [a,b]=process.versions.node.split('.').map(Number);process.exit(a>22||(a===22&&b>=19)?0:1)"
if errorlevel 1 (
  echo Please install Node.js 24 LTS from https://nodejs.org/ and reopen this file.
  pause
  exit /b 1
)
echo Installing the Cloudflare setup tool...
call npm ci --ignore-scripts --no-audit --no-fund
if errorlevel 1 (
  echo Cloudflare setup could not be installed.
  pause
  exit /b 1
)
node owner.mjs
pause
