@echo off
cd /d "%~dp0"
py -3 -m pip install tiktoken Pillow && py -3 counts.py install
pause
