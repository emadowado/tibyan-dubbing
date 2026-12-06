@echo off
chcp 65001 >nul
title Tibyan Platform
echo Starting Tibyan Platform...
start http://localhost:8080/
python server.py
pause
