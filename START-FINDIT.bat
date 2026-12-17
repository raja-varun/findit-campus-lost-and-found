@echo off
setlocal
cd /d "%~dp0" || exit /b 1
where.exe node.exe >nul 2>nul
if errorlevel 1 (
  echo Node.js is required. Install Node.js 24 LTS, then see HOW-TO-RUN.md.
  if not "%FINDIT_NO_PAUSE%"=="1" pause
  exit /b 1
)
node.exe server\scripts\windows-launcher.js start
set "RESULT=%ERRORLEVEL%"
if not "%RESULT%"=="0" if not "%FINDIT_NO_PAUSE%"=="1" pause
exit /b %RESULT%
