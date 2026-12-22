@echo off
cd /d "%~dp0"
py -3 -m pip install rapidocr-onnxruntime==1.4.4 Pillow numpy
pause
