@echo off
setlocal
cd /d "%~dp0"
echo V8 core uses the Python standard library only.
echo Optional: Pillow and tiktoken for the V7 image and text tools.
choice /M "Install optional packages in .venv"
if errorlevel 2 exit /b
if not exist ".venv\Scripts\python.exe" (
    python -m venv .venv
    if errorlevel 1 goto failed
)
".venv\Scripts\python.exe" -m pip install Pillow tiktoken
if errorlevel 1 goto failed
".venv\Scripts\python.exe" -B counts.py install
if errorlevel 1 goto failed
echo Done.
pause
exit /b 0
:failed
echo Optional installation failed. V8 core can still run.
pause
exit /b 1
