@echo off
rem ResInvest ERP - lacznik wagi (komputer przy wadze -> serwer firmy): odczyt miernika RHEWA 82c z portu COM / karty Ethernet
rem Ustawienia: %ProgramData%\ResInvestERP\scale-bridge.env (BRIDGE_SERVER, SCALE_TOKEN, SCALE_SERIAL / SCALE_HOST, SCALE_BAUD ...) - opis w docs\WAGA.md
title ResInvest ERP - lacznik wagi
rem uprawnienia administratora (dane i uslugi programu nie sa dostepne dla zwyklych kont)
net session >nul 2>&1
if errorlevel 1 (
  set "RIW_SELF=%~f0"
  set "RIW_ARGS=%*"
  powershell -NoProfile -ExecutionPolicy Bypass -Command "$a=$env:RIW_ARGS; if ($a) { Start-Process -FilePath $env:RIW_SELF -ArgumentList $a -Verb RunAs } else { Start-Process -FilePath $env:RIW_SELF -Verb RunAs }"
  exit /b
)
cd /d "%~dp0"
set "CFG=%ProgramData%\ResInvestERP\scale-bridge.env"
if not exist "%CFG%" (
  echo Brak pliku ustawien: %CFG%
  echo Utworz go wedlug docs\WAGA.md ^(rozdzial "Lacznik przy wadze"^).
  pause
  exit /b 2
)
:start
"%~dp0runtime\node.exe" "%~dp0tools\scale-bridge.mjs" --env "%CFG%" %*
echo Lacznik zatrzymal sie - ponowne uruchomienie za 10 s.
timeout /t 10 /nobreak >nul
goto start
