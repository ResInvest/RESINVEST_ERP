@echo off
rem ResInvest ERP - migracja bazy SQLite -^> PostgreSQL (serwer jest na ten czas zatrzymywany). Szczegoly: docs\POSTGRESQL.md
rem Uzycie: ResInvestERP-Migracja.cmd plan ^| migrate --confirm ^| verify ^| rollback
title ResInvest ERP - migracja bazy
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
if "%~1"=="" (
  echo Uzycie: %~nx0 plan ^| migrate --confirm ^| verify ^| rollback
  echo   plan     - tylko odczyt: stan bazy SQLite i PostgreSQL, kroki migracji
  echo   migrate  - kopiuje dane do PostgreSQL ^(wymaga --confirm; plik SQLite pozostaje bez zmian^)
  echo   verify   - porownuje SQLite z PostgreSQL tabela po tabeli
  echo   rollback - zapisuje baze PostgreSQL do pliku .sqlite ^(powrot do SQLite^)
  pause
  exit /b 2
)
"%SVC%" stop ResInvestERP
"%~dp0runtime\node.exe" --disable-warning=ExperimentalWarning "%~dp0tools\db-migrate.mjs" %*
set "KOD=%errorlevel%"
echo.
echo Kod wyjscia: %KOD%
"%SVC%" start ResInvestERP
pause
