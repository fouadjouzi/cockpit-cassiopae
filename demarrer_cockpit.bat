@echo off
REM Démarre le Cockpit Cassiopae sur le port 8080
cd /d "%~dp0backend"
if exist "%~dp0venv\Scripts\python.exe" (
  "%~dp0venv\Scripts\python.exe" -m uvicorn app.main:app --host 0.0.0.0 --port 8080
) else (
  python -m uvicorn app.main:app --host 0.0.0.0 --port 8080
)
pause
