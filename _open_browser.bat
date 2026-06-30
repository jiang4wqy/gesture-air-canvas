@echo off
rem wait for dev server then open default browser
timeout /t 6 /nobreak >nul
start "" http://127.0.0.1:5173
exit
