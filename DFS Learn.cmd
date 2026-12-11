@echo off
setlocal DisableDelayedExpansion
set "private_bin=%USERPROFILE%\.local\share\dfs-learn-cli\node_modules\.bin"
if exist "%private_bin%\codex.cmd" set "PATH=%private_bin%;%PATH%"
node "%~dp0packages\cli\dfs-learn.mjs" open
if errorlevel 1 (
  echo Check the one-time setup steps in README.md.
  pause
  exit /b 1
)
