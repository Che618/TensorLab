@echo off
setlocal
cd /d "%~dp0"
set PYTHONUTF8=1
if exist ".venv\Scripts\python.exe" (
    ".venv\Scripts\python.exe" -B start.py %*
) else (
    where python.exe >nul 2>&1
    if errorlevel 1 (
        py -3 -B start.py %*
    ) else (
        python -B start.py %*
    )
)
if errorlevel 1 pause
