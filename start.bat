@echo off
cd /d "%~dp0"
if exist ".venv\Scripts\python.exe" goto deps
where py >nul 2>nul
if errorlevel 1 (python -m venv .venv) else (py -3 -m venv .venv)
if errorlevel 1 goto fail
:deps
.venv\Scripts\python.exe -c "import numpy,PIL,fitz,docx,rapidocr_onnxruntime" 2>nul
if not errorlevel 1 goto launch
.venv\Scripts\python.exe -m pip install -r requirements.txt
if errorlevel 1 goto fail
:launch
.venv\Scripts\python.exe app.py
if not errorlevel 1 exit /b
:fail
echo Check Python 3.11 or 3.12 x64 and internet access.
pause
