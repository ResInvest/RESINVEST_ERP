# Buduje ResInvest ERP i instalatory Windows ResInvest ERP Serwer (warianty: firma, gmail, otwarta):
#   installer\Output\ResInvestERP_SerwerFirma.exe, ResInvestERP_GoogleSerwer.exe, ResInvestERP_SerwerNoLimit.exe
# Uruchom z katalogu resinvest-erp:
#   powershell -ExecutionPolicy Bypass -File installer\build-installer.ps1 [-SkipTests] [-Editions firma,gmail,otwarta]
# Wymagania: Node.js >= 24 (do budowania), Inno Setup 7 lub 6 (ISCC.exe), dostęp do nodejs.org,
# get.enterprisedb.com i download.visualstudio.microsoft.com (Node.js 24, PostgreSQL 17, Visual C++ Runtime;
# wersje i sumy SHA-256: tools\fetch-runtime.mjs).
param(
  [switch]$SkipTests,
  [string[]]$Editions = @("firma", "gmail", "otwarta")
)
$ErrorActionPreference = "Stop"
Set-Location (Join-Path $PSScriptRoot "..")

Write-Host "== 1/4 Budowanie ResInvest_ERP.html i danych przykładowych"
node tools/build.mjs
if ($LASTEXITCODE -ne 0) { throw "Budowanie nieudane" }
node tools/export-sample-data.mjs
node tools/i18n-extract.mjs
if ($LASTEXITCODE -ne 0) { throw "Niekompletne tłumaczenia (tools/i18n-extract.mjs)" }
# 3.15: aplikacja na telefon (Android) — gdy jest Android SDK (ANDROID_HOME); inaczej instalator bez APK
if ($env:ANDROID_HOME) { node tools/build-android.mjs --skip-html; if ($LASTEXITCODE -ne 0) { throw "Budowa aplikacji Android nie powiodła się" } } else { Write-Host "(brak Android SDK — instalator bez aplikacji na telefon)" }

if (-not $SkipTests) {
  Write-Host "== 2/4 Testy jednostkowe i integracyjne"
  node --test tests/security100.test.mjs tests/pg-local.test.mjs tests/features315.test.mjs tests/server-modules315.test.mjs tests/yardplan315.test.mjs tests/yardplan-server315.test.mjs tests/eudr316.test.mjs tests/eudr-server316.test.mjs tests/orders317.test.mjs tests/orders-server317.test.mjs tests/weigh318.test.mjs tests/weigh-server318.test.mjs tests/cee100.test.mjs tests/engine.test.mjs tests/features34.test.mjs tests/features35.test.mjs tests/features36.test.mjs tests/features38.test.mjs tests/features39.test.mjs tests/features311.test.mjs tests/features312.test.mjs tests/pdf.test.mjs tests/platform.test.mjs tests/server.test.mjs tests/auth.test.mjs tests/mail35.test.mjs tests/mail36.test.mjs tests/reg37.test.mjs tests/smtp.test.mjs tests/update.test.mjs tests/storage.test.mjs tests/editions312.test.mjs tests/mail313.test.mjs tests/features314.test.mjs tests/scans314.test.mjs
  if ($LASTEXITCODE -ne 0) { throw "Testy nie przeszły — instalator nie zostanie zbudowany" }
}

Write-Host "== 3/4 Node.js 24, PostgreSQL 17, Visual C++ Runtime — weryfikacja SHA-256"
node tools/fetch-runtime.mjs
if ($LASTEXITCODE -ne 0) { throw "Pobranie składników nieudane" }
$exe = Join-Path $PSScriptRoot "runtime\node.exe"
& $exe -e "if (Number(process.versions.node.split('.')[0]) < 24) process.exit(1); require('node:sqlite');"
if ($LASTEXITCODE -ne 0) { throw "Dołączony node.exe nie działa na tym komputerze (wymagany Node.js 24)" }

Write-Host "== 4/4 Kompilacja instalatora (Inno Setup 7 / 6)"
# Kolejność: ISCC z PATH, Inno Setup 7 (64- i 32-bitowy), Inno Setup 6, wpis instalatora w rejestrze
$cands = @()
$onPath = Get-Command ISCC.exe -ErrorAction SilentlyContinue
if ($onPath) { $cands += $onPath.Source }
$cands += @(
  "$env:ProgramFiles\Inno Setup 7\ISCC.exe",
  "${env:ProgramFiles(x86)}\Inno Setup 7\ISCC.exe",
  "$env:ProgramFiles\Inno Setup 6\ISCC.exe",
  "${env:ProgramFiles(x86)}\Inno Setup 6\ISCC.exe"
)
foreach ($k in @("HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\Inno Setup 7_is1", "HKLM:\SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall\Inno Setup 7_is1", "HKLM:\SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall\Inno Setup 6_is1")) {
  $loc = (Get-ItemProperty $k -ErrorAction SilentlyContinue).InstallLocation
  if ($loc) { $cands += (Join-Path $loc "ISCC.exe") }
}
$iscc = $cands | Where-Object { $_ -and (Test-Path $_) } | Select-Object -First 1
if (-not $iscc) { throw "Nie znaleziono ISCC.exe (Inno Setup 7 lub 6). Pobierz: https://jrsoftware.org/isdl.php" }
Write-Host "Kompilator: $iscc"
# sterownik PostgreSQL (jedyna zależność; czysty JavaScript) — trafia do instalatora z node_modules
npm ci --omit=dev --silent
if ($LASTEXITCODE -ne 0) { throw "npm ci nieudane" }
foreach ($ed in $Editions) {
  Write-Host "-- wariant: $ed"
  node tools/make-edition.mjs $ed
  if ($LASTEXITCODE -ne 0) { throw "Pliki wariantu $ed nieudane" }
  & $iscc "/DEditionId=$ed" "installer\ResInvestERP.iss"
  if ($LASTEXITCODE -ne 0) { throw "Kompilacja instalatora ($ed) nieudana" }
}
# pliki tymczasowe budowy (pliki wariantów) — usuwane po skompilowaniu instalatorów
Remove-Item (Join-Path $PSScriptRoot "build") -Recurse -Force -ErrorAction SilentlyContinue
Get-ChildItem "installer\Output\ResInvestERP_*.exe" | ForEach-Object { "{0}  {1}" -f (Get-FileHash $_.FullName -Algorithm SHA256).Hash.ToLower(), $_.Name }
