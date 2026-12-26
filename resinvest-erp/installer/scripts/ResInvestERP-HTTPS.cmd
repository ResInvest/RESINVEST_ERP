@echo off
rem Wlaczenie szyfrowania HTTPS wlasnym certyfikatem firmy. Uzycie: ResInvestERP-HTTPS.cmd [nazwa lub adres serwera ...]
rem Plik urzad-ca.crt zainstaluj na komputerach pracownikow - opis: docs\SECURITY.md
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
"%RIW%" %NOWARN% "%SRV%" --data "%RIW_DATA%" --tls-setup %*
if errorlevel 1 (
  pause
  exit /b 1
)
"%SVC%" protect ResInvestERP "%RIW_DATA%"
"%SVC%" stop ResInvestERP
"%SVC%" start ResInvestERP
"%RIW%" %NOWARN% "%SRV%" --data "%RIW_DATA%" --wait-ready 90
if errorlevel 1 echo Serwer nie odpowiada. Szczegoly: %RIW_DATA%\logs\usluga.log
pause
