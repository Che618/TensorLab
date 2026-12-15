@echo off
cd /d "%~dp0"
py -3 -c "import http.server" >nul 2>&1
if errorlevel 1 goto python
py -3 start.py
goto end
:python
python -c "import http.server" >nul 2>&1
if errorlevel 1 goto missing
python start.py
goto end
:missing
echo Please install Python 3 and enable Add Python to PATH.
:end
pause
