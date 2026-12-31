@echo off
rem Tazrim installer for Windows: double-click this file. It runs install-tazrim.ps1 (same folder).
rem If Windows warns "Windows protected your PC": More info -> Run anyway.
title Tazrim installer
rem Opened from inside the zip, Windows takes out this file alone
if not exist "%~dp0install-tazrim.ps1" (
  echo.
  echo X install-tazrim.ps1 is not next to this file.
  echo Right-click the zip, choose "Extract All", and double-click "Install Tazrim.bat" in the new folder.
  echo.
  pause
  exit /b 1
)
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0install-tazrim.ps1"
