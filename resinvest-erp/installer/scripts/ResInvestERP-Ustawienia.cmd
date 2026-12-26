@echo off
rem Ustawienia serwera (server.env) - edycja i ponowne uruchomienie serwera.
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
start "" /wait notepad.exe "%RIW_DATA%\server.env"
set "OK="
set /p "OK=Uruchomic serwer ponownie z nowymi ustawieniami? (T/N): "
if /i not "%OK%"=="T" exit /b 0
"%SVC%" stop ResInvestERP
"%SVC%" start ResInvestERP
"%RIW%" %NOWARN% "%SRV%" --data "%RIW_DATA%" --wait-ready 90
if errorlevel 1 (echo Serwer nie odpowiada - sprawdz ustawienia. Szczegoly: %RIW_DATA%\logs\usluga.log) else (echo Serwer dziala.)
pause
