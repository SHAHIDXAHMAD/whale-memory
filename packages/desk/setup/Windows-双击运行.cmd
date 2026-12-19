@echo off
chcp 65001 >nul
setlocal DisableDelayedExpansion
where node >nul 2>nul
if errorlevel 1 goto nonode
node "%~dp0setup.mjs" %*
set "RC=%ERRORLEVEL%"
echo.
pause
exit /b %RC%

:nonode
echo.
echo 没找到 Node.js。请先安装 Node.js 24 LTS，装好后再双击本文件。
echo Node.js not found. Install Node.js 24 LTS, then double-click this file again.
echo https://nodejs.org/
start "" https://nodejs.org/
echo.
pause
exit /b 1
