@echo off
rem Runs Paycheck Tracker on this computer only, from this folder.
cd /d "%~dp0"
echo Opening http://localhost:3000  (press Ctrl+C here to stop)
start "" http://localhost:3000
npx --yes serve . -l tcp://localhost:3000
