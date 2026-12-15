# TensorLab V4

This repository contains the V4 local application. On Windows with Python 3.11 or 3.12 (64 bit), run `start.bat`. It creates a virtual environment, installs `requirements.txt`, and starts the local web app. The Python service, OCR engine, SQLite data, and processing API run on your computer.

GitHub Pages can host static files only, so it cannot run the V4 Python backend. The Pages URL shows a deployment notice; use `start.bat` for the full application.

See [验收与接入说明.md](验收与接入说明.md) for deployment, verification, and feature boundaries. Run `python verify.py` in an environment with the listed dependencies to exercise the local processing and policy contracts.
