@echo off
rem ResInvest ERP Serwer - uruchomienie. Serwer pracuje jako usluga Windows "ResInvestERP" (start razem z systemem).
rem Uzycie: ResInvestERP-Serwer.cmd [start ^| stop ^| restart]   (bez parametru: start i otwarcie programu)
title ResInvest ERP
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
"%SVC%" exists ResInvestERP
if errorlevel 1 goto okno
if /i "%~1"=="stop" goto stop
if /i "%~1"=="restart" "%SVC%" stop ResInvestERP
echo Uruchamianie serwera...
"%SVC%" exists ResInvestERP-DB && "%SVC%" start ResInvestERP-DB
"%SVC%" start ResInvestERP
"%RIW%" %NOWARN% "%SRV%" --data "%RIW_DATA%" --wait-ready 90
if errorlevel 1 (
  echo Serwer nie odpowiada. Szczegoly: %RIW_DATA%\logs\usluga.log
  pause
  exit /b 1
)
echo Serwer dziala.
if "%~1"=="" explorer.exe "%~dp0ResInvest ERP (serwer).url"
exit /b 0
:stop
"%SVC%" stop ResInvestERP
if errorlevel 1 pause
exit /b %errorlevel%
:okno
rem brak uslugi (np. wersja przenosna) - serwer w tym oknie
"%RIW%" %NOWARN% "%SRV%" --open
if errorlevel 1 pause
