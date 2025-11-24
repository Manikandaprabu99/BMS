@echo off
echo ========================================
echo BMS 24/7 Monitor - Cinepolis BSR Mall
echo ========================================
echo.
echo Starting continuous monitoring...
echo Check interval: Set in .env file
echo (Default: 10 seconds)
echo Press Ctrl+C to stop
echo.

python playwright_bms_monitor.py --continuous
