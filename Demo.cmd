@echo off
setlocal
start "" "%~dp0out\windows\FloorBoard-win32-x64\FloorBoard.exe" --floorboard-demo --user-data-dir="%~dp0out\Demo Profile"
