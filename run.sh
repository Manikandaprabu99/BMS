#!/usr/bin/env bash
# Launch the BMS ticket monitor. Use this instead of `py app.py` (on WSL, `py` is
# pythonpy, NOT the Python launcher).
cd "$(dirname "$0")"
exec python3 app.py
