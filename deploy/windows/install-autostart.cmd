@echo off
rem CodeLens Windows autostart installer.
rem Right-click -> Run as administrator. Optional args are passed through (e.g. -Build, -DryRun, -Uninstall).
setlocal
set "SCRIPT=%~dp0install-autostart.ps1"
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%SCRIPT%" %*
echo.
pause
