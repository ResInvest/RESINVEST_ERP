@echo off
rem Kopia zapasowa bazy teraz (SQLite albo PostgreSQL; dziala takze przy uruchomionym serwerze). Kopia jest od razu sprawdzana.
rem uprawnienia administratora (dane i uslugi programu nie sa dostepne dla zwyklych kont)
net session >nul 2>&1
if errorlevel 1 (
  set "RIW_SELF=%~f0"
  set "RIW_ARGS=%*"
  powershell -NoProfile -ExecutionPolicy Bypass -Command "$a=$env:RIW_ARGS; if ($a) { Start-Process -FilePath $env:RIW_SELF -ArgumentList $a -Verb RunAs } else { Start-Process -FilePath $env:RIW_SELF -Verb RunAs }"
  exit /b
)
cd /d "%~dp0"
set "RIW_DATA=%ProgramData%\ResInvestERP"
set "SVC=%~dp0runtime\riw-service.exe"
set "RIW=%~dp0runtime\node.exe"
set "SRV=%~dp0server\riw-server.mjs"
set "NOWARN=--disable-warning=ExperimentalWarning"
"%RIW%" %NOWARN% "%SRV%" --data "%RIW_DATA%" --backup-now
if errorlevel 1 echo KOPIA NIEUDANA - szczegoly: %RIW_DATA%\logs
echo.
echo Kopie: %RIW_DATA%\backups
pause
