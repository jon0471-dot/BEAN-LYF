@echo off
setlocal
cd /d "%~dp0"
if not exist ".venv\Scripts\python.exe" goto missing
if not defined BEAN_GODOT set "BEAN_GODOT=%CD%\.tools\Godot_v4.7.2-stable_win64.exe"
if not exist "%BEAN_GODOT%" goto missing
start "" "%BEAN_GODOT%" --path "%CD%\godot"
exit /b 0
:missing
echo BEAN LYF needs Python dependencies and Godot 4.7.2. Run Setup.ps1 first.
pause
exit /b 1
