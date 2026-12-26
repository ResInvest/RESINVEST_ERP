#!/usr/bin/env bash
# Buduje instalatory Windows ResInvest ERP Serwer (warianty: firma, gmail, otwarta) na Linuksie (Wine + Inno Setup 6.4 z pakietu npm „innosetup”).
# Wynik: installer/Output/ResInvestERP_SerwerFirma.exe, ResInvestERP_GoogleSerwer.exe, ResInvestERP_SerwerNoLimit.exe
# Odpowiednik installer\build-installer.ps1 dla serwera budowania bez Windows.
# Wymagania: Node.js >= 24, wine64 + wine32 (Ubuntu: dpkg --add-architecture i386; apt install wine64 wine32:i386),
#            dostęp do registry.npmjs.org, nodejs.org, get.enterprisedb.com i download.visualstudio.microsoft.com
#            (wersje i sumy SHA-256: tools/fetch-runtime.mjs); opcjonalnie x86_64-w64-mingw32-gcc (usługa Windows).
# Uruchomienie z katalogu resinvest-erp:  bash installer/build-installer-wine.sh [--skip-tests]
# Wybrane warianty: EDITIONS="firma gmail" bash installer/build-installer-wine.sh
set -euo pipefail
cd "$(dirname "$0")/.."
WORK="${RIW_BUILD_DIR:-$(mktemp -d)}"
# pliki tymczasowe (prefiks Wine, kompilator, pliki wariantów) — usuwane po zakończeniu, także po błędzie
cleanup() { [ -n "${RIW_BUILD_DIR:-}" ] || rm -rf "$WORK"; rm -rf installer/build; }
trap cleanup EXIT
export WINEDEBUG=-all WINEPREFIX="$WORK/wineprefix"
EDITIONS="${EDITIONS:-firma gmail otwarta}"
# Ubuntu bez pakietu „wine” (same wine64 + wine32): program uruchamiający jest w /usr/lib/wine
command -v wine >/dev/null 2>&1 || export PATH="/usr/lib/wine:$PATH"

echo "== 1/4 Budowanie ResInvest_ERP.html i danych przykładowych"
# sterownik PostgreSQL (jedyna zależność; czysty JavaScript) — trafia do instalatora z node_modules
npm ci --omit=dev --silent
node tools/build.mjs
node tools/export-sample-data.mjs
node tools/i18n-extract.mjs
# 3.15: aplikacja na telefon (Android) — dołączana do instalatora, gdy jest Android SDK (inaczej instalator bez APK)
if [ -n "${ANDROID_HOME:-}" ] || [ -d /opt/android-sdk/platforms ]; then node tools/build-android.mjs --skip-html; else echo "(brak Android SDK — instalator bez aplikacji na telefon)"; fi

if [ "${1:-}" != "--skip-tests" ]; then
  echo "== 2/4 Testy jednostkowe i integracyjne"
  node --test tests/security100.test.mjs tests/pg-local.test.mjs tests/features315.test.mjs tests/server-modules315.test.mjs tests/yardplan315.test.mjs tests/yardplan-server315.test.mjs tests/eudr316.test.mjs tests/eudr-server316.test.mjs tests/orders317.test.mjs tests/orders-server317.test.mjs tests/weigh318.test.mjs tests/weigh-server318.test.mjs tests/cee100.test.mjs tests/engine.test.mjs tests/features34.test.mjs tests/features35.test.mjs tests/features36.test.mjs tests/features38.test.mjs tests/features39.test.mjs tests/features311.test.mjs tests/features312.test.mjs tests/pdf.test.mjs tests/platform.test.mjs tests/server.test.mjs tests/auth.test.mjs tests/mail35.test.mjs tests/mail36.test.mjs tests/reg37.test.mjs tests/smtp.test.mjs tests/update.test.mjs tests/storage.test.mjs tests/editions312.test.mjs tests/mail313.test.mjs tests/features314.test.mjs tests/scans314.test.mjs
fi

echo "== 3/4 Node.js 24, PostgreSQL 17, Visual C++ Runtime — weryfikacja SHA-256; usługa Windows"
node tools/fetch-runtime.mjs
# opakowanie usługi: kompilacja ze źródła, gdy jest kompilator (bez niego — plik z repozytorium)
if command -v x86_64-w64-mingw32-gcc >/dev/null; then x86_64-w64-mingw32-gcc -O2 -Wall -municode -static -s -Wl,--no-insert-timestamp -o installer/service/riw-service.exe installer/service/riw-service.c -ladvapi32; fi

echo "== 4/4 Kompilacja instalatora (Inno Setup 6.4, Wine)"
( cd "$WORK" && npm pack innosetup@6.4.1 --silent >/dev/null && mkdir -p is && tar xzf innosetup-6.4.1.tgz -C is )
for ed in $EDITIONS; do
  node tools/make-edition.mjs "$ed"
  wine "$WORK/is/package/bin/ISCC.exe" /Q "/DEditionId=$ed" "installer\\ResInvestERP.iss"
done
ls -la installer/Output/ResInvestERP_*.exe
sha256sum installer/Output/ResInvestERP_*.exe
