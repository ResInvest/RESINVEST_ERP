@echo off
rem Przywrocenie bazy z kopii. Uzycie: przeciagnij plik kopii (.sqlite albo .sqlite.enc) na ten skrypt albo podaj sciezke.
rem Kopia jest najpierw sprawdzana, a biezaca baza zachowywana w backups (...pre-restore.sqlite).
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
set "PLIK=%~1"
if "%PLIK%"=="" (
  echo Kopie w %RIW_DATA%\backups:
  dir /b /o-d "%RIW_DATA%\backups\*.sqlite"
  echo.
  set /p "PLIK=Pelna sciezka albo nazwa pliku kopii: "
)
if "%PLIK%"=="" exit /b 1
if not exist "%PLIK%" set "PLIK=%RIW_DATA%\backups\%PLIK%"
echo.
echo Baza programu zostanie zastapiona kopia: %PLIK%
set "OK="
set /p "OK=Wpisz TAK, aby kontynuowac: "
if /i not "%OK%"=="TAK" exit /b 1
"%SVC%" stop ResInvestERP
"%RIW%" %NOWARN% "%SRV%" --data "%RIW_DATA%" --restore "%PLIK%"
set "KOD=%errorlevel%"
"%SVC%" start ResInvestERP
echo.
if "%KOD%"=="0" (echo Baza przywrocona.) else (echo Przywrocenie nieudane - baza bez zmian.)
pause
exit /b %KOD%
