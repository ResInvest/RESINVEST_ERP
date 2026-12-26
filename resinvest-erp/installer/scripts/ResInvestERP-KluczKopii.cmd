@echo off
rem Klucz szyfrowania kopii zapisywanych w folderze firmy (BACKUP_KEY). ZAPISZ GO POZA SERWEREM - bez niego kopii nie da sie odczytac.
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
"%RIW%" %NOWARN% "%SRV%" --data "%RIW_DATA%" --backup-key
if not errorlevel 1 (
  "%SVC%" stop ResInvestERP
  "%SVC%" start ResInvestERP
)
pause
