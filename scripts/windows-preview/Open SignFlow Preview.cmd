@echo off
setlocal
set "NODE_OPTIONS="
set "NODE_PATH="
set "ELECTRON_RUN_AS_NODE="
set "runtime=%LOCALAPPDATA%\Programs\SignFlow\resources\service\node.exe"
if not exist "%~dp0preview.cjs" (
  echo Use Extract All on the ZIP first, then run this file from the extracted folder.
  pause
  exit /b 1
)
if not exist "%runtime%" (
  echo SignFlow 0.6.3 or 0.7.0 is needed for the desktop preview.
  echo Open Browser Preview.html in the extracted folder to try the UI without installing.
  pause
  exit /b 1
)
echo Preparing the SignFlow preview in a separate folder...
"%runtime%" "%~dp0preview.cjs"
if errorlevel 1 (
  pause
  exit /b 1
)
