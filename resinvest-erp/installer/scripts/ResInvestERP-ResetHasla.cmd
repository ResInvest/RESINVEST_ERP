@echo off
rem Reset hasla uzytkownika (haslo tymczasowe). Serwer jest na chwile zatrzymywany.
rem Uzycie: ResInvestERP-ResetHasla.cmd e-mail [2fa]   (2fa = zamiast hasla wylacz logowanie dwuetapowe)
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
set "KTO=%~1"
if "%KTO%"=="" set /p "KTO=Adres e-mail konta: "
if "%KTO%"=="" exit /b 1
set "CO=--reset-password"
if /i "%~2"=="2fa" set "CO=--reset-2fa"
"%SVC%" stop ResInvestERP
"%RIW%" %NOWARN% "%SRV%" --data "%RIW_DATA%" %CO% "%KTO%"
"%SVC%" start ResInvestERP
pause
