@echo off
setlocal EnableExtensions DisableDelayedExpansion
title Build SignFlow for Windows
echo SignFlow Windows installer builder
echo Source: https://github.com/mikelord007/signflow  [cloud/signflow-windows-workspace]
echo.
if /i not "%PROCESSOR_ARCHITECTURE%"=="AMD64" (
    echo Please run this builder on x64 Windows with the 64-bit Command Prompt.
    goto failed
)
if not defined LOCALAPPDATA goto failed
cd /d "%SystemRoot%\System32" || goto failed
set "PATH=%ProgramFiles%\Git\cmd;%ProgramFiles%\PowerShell\7;%PATH%"
call :tool git.exe Git.Git
if errorlevel 1 goto failed
call :tool pwsh.exe Microsoft.PowerShell
if errorlevel 1 goto failed

set "builds=%LOCALAPPDATA%\SignFlow Builds"
set "source=%builds%\src-%RANDOM%-%RANDOM%"
rem Never reuse an existing source directory, even if two builds start together.
mkdir "%source%" || goto failed
echo Downloading the latest Windows branch. Sign in to GitHub if prompted.
git.exe -c core.autocrlf=false clone --depth 1 --single-branch --no-tags --branch cloud/signflow-windows-workspace https://github.com/mikelord007/signflow.git "%source%"
if errorlevel 1 (
    echo GitHub download failed. Check your connection and private repository access.
    goto cleanFailure
)
if not exist "%source%\scripts\build-windows-local.ps1" goto cleanFailure
pwsh.exe -NoLogo -NoProfile -ExecutionPolicy RemoteSigned -File "%source%\scripts\build-windows-local.ps1" -OutputRoot "%builds%"
if errorlevel 1 goto cleanFailure
call :cleanup
echo Installer ready. SignFlow has not been installed or changed.
pause
exit /b 0

:tool
where.exe /q "%~1"
if not errorlevel 1 exit /b 0
where.exe /q winget.exe
if errorlevel 1 goto missing
choice /C YN /M "Install %~2 using WinGet"
if not "%errorlevel%"=="1" exit /b 1
winget.exe install --exact --source winget --id "%~2"
if errorlevel 1 goto missing
where.exe /q "%~1"
if not errorlevel 1 exit /b 0
:missing
echo Install %~2, then run Build SignFlow.cmd again.
exit /b 1

:cleanup
rmdir /s /q "%source%"
if exist "%source%" echo Could not remove the temporary folder "%source%".
exit /b 0

:cleanFailure
call :cleanup
:failed
echo Build stopped. Check the message above. Earlier installers are unchanged.
pause
exit /b 1
