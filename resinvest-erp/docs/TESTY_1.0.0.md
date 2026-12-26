# ResInvest ERP 1.0.0 — wyniki testów

Data: 26.12.2026. Środowisko programu: **Node.js 24.24.0**, **PostgreSQL 17.12**. Testy są **wewnętrzne i automatyczne** — uruchamiane skryptami
z repozytorium na danych w katalogu tymczasowym (dane produkcyjne nie są dotykane). Nie zastępują niezależnego testu penetracyjnego
wykonanego przez zewnętrzną firmę ani pomiarów na docelowym serwerze firmy.

## Podsumowanie

| Zestaw | Wynik |
|---|---|
| Składnia, tłumaczenia CS / EN, kontrast motywów | bez błędów, 0 brakujących tekstów |
| Silnik, reguły, raporty (`npm run test:unit`) | 270 / 270 |
| Serwer (`npm run test:server`), w tym 2FA, HTTPS, szyfrowane kopie, proxy | 112 / 112 |
| PostgreSQL 17 (`npm run test:pg`), w tym zakładanie bazy z instalatora, migracja, odporność na zerwanie połączenia | 58 / 58 |
| Interfejs w przeglądarce (`npm run test:e2e`, 14 zestawów) | 651 / 651 |
| Test bezpieczeństwa (`tools/pentest.mjs`) | 64 / 64 |
| Test obciążeniowy, 40 stanowisk (SQLite, PostgreSQL 17, baza 3000 operacji) | 0 błędów, dane spójne |

**Instalator** sprawdzono w środowisku Wine na Linuksie (wariant Firma): czysta instalacja z PostgreSQL 17, start usług po ponownym uruchomieniu bez
logowania, aktualizacja w miejscu z zachowaniem danych, awaria zakładania bazy (program zostaje na SQLite), odinstalowanie z zachowaniem danych,
powrót serwera po zabiciu procesu (po ok. 6 s, po kolejnej awarii ok. 11 s), włączenie HTTPS i przekierowanie z `http://`.
Wine nie ma jednej funkcji systemowej potrzebnej PostgreSQL 17, dlatego ten test wykonano na **zmienionej kopii testowej** PostgreSQL;
instalatory zawierają pliki oryginalne. **Na prawdziwym Windows instalator nie był jeszcze uruchamiany** — przed wdrożeniem wykonaj test odbiorczy
`installer/test-windows` na komputerze bez danych programu.

Powtórzenie:

```bash
npm test && RIW_TEST_PG_URL=postgres://… npm run test:pg
node tools/pentest.mjs --report pentest.md
node tools/loadtest.mjs --users 40 --seconds 20 --think 50,300          # DB_DRIVER=postgres DATABASE_URL=… — na PostgreSQL
node tools/loadtest.mjs --users 40 --seconds 25 --preload 3000 --think 3000,10000
```

## 1. Test bezpieczeństwa (`tools/pentest.mjs`)

Wynik pierwszego przebiegu wykrył jedną lukę: **import kopii zapasowej kasował wcześniejszą historię audytową** w danych
programu (dziennik serwera z łańcuchem skrótów był nienaruszony). Poprawione w 1.0.0 — wpisy audytu sprzed importu
i przywrócenia danych są zachowywane (test `tests/cee100.test.mjs`). Dwie pozostałe niezaliczone kontrole wynikały
z błędów w samym skrypcie testu (zła nazwa polecenia, limit ciała żądania wynosi 60 MB — potrzebny do importu dużych kopii).

Wynik: **64 / 64** kontroli zaliczonych.

### Uwierzytelnianie

| Wynik | Kontrola | Szczegóły |
|---|---|---|
| OK | Ponowna konfiguracja (przejęcie serwera przez /api/setup) odrzucona | HTTP 409 |

### Bez logowania

| Wynik | Kontrola | Szczegóły |
|---|---|---|
| OK | GET /api/state — brak dostępu | HTTP 401 |
| OK | GET /api/events — brak dostępu | HTTP 401 |
| OK | GET /api/users/accounts — brak dostępu | HTTP 401 |
| OK | GET /api/backups — brak dostępu | HTTP 401 |
| OK | GET /api/auth/log — brak dostępu | HTTP 401 |
| OK | GET /api/scans/file?opId=x&id=y — brak dostępu | HTTP 401 |
| OK | GET /api/mail/outbox — brak dostępu | HTTP 401 |
| OK | POST /api/cmd — brak dostępu | HTTP 401 |

### Sesja

| Wynik | Kontrola | Szczegóły |
|---|---|---|
| OK | Ciasteczko sesji HttpOnly |  |
| OK | Ciasteczko sesji SameSite=Strict |  |
| OK | Identyfikator sesji długi i losowy (≥ 128 bitów) | 43 znaków |
| OK | Po wylogowaniu skradzione ciasteczko nie działa | HTTP 401 |

### CSRF

| Wynik | Kontrola | Szczegóły |
|---|---|---|
| OK | Zapis bez nagłówka X-RIW odrzucony | HTTP 403 |
| OK | Zapis z obcego Origin odrzucony | HTTP 403 |
| OK | Wylogowanie wymuszone z obcej strony (bez X-RIW) odrzucone | HTTP 403 |

### Izolacja magazynów

| Wynik | Kontrola | Szczegóły |
|---|---|---|
| OK | Stan magazyniera Brąszewic nie zawiera operacji innych magazynów | 6 operacji w widoku, obcych: 0 |
| OK | Anulowanie operacji innego magazynu odrzucone | HTTP 403 Nie masz uprawnień do wykonania tej operacji. |
| OK | Korekta operacji innego magazynu odrzucona | HTTP 403 |
| OK | Pobranie skanu operacji innego magazynu odrzucone | HTTP 403 |

### Skany

| Wynik | Kontrola | Szczegóły |
|---|---|---|
| OK | Administrator dodaje skan PZ (plik PNG rozpoznany po zawartości) | HTTP 200 |
| OK | Magazynier własnego magazynu pobiera skan | HTTP 200 |
| OK | Plik HTML udający obraz odrzucony (415) | HTTP 415 |
| OK | Dołączenie skanu z dowolną ścieżką pliku poleceniem przeglądarki odrzucone | HTTP 403 |

### Uprawnienia

| Wynik | Kontrola | Szczegóły |
|---|---|---|
| OK | Magazynier: Reset danych do przykładowych — odmowa | HTTP 403 FORBIDDEN |
| OK | Magazynier: Import (nadpisanie) całej bazy — odmowa | HTTP 403 FORBIDDEN |
| OK | Magazynier: Nadanie sobie roli administratora — odmowa | HTTP 403 FORBIDDEN |
| OK | Magazynier: Usunięcie konta administratora — odmowa | HTTP 403 FORBIDDEN |
| OK | Magazynier: Zmiana konfiguracji systemu — odmowa | HTTP 403 FORBIDDEN |
| OK | Magazynier: GET /api/users/accounts — odmowa lub dane ograniczone | HTTP 403 |
| OK | Magazynier: GET /api/backups — odmowa lub dane ograniczone | HTTP 403 |
| OK | Magazynier: GET /api/auth/log — odmowa lub dane ograniczone | HTTP 403 |
| OK | Magazynier: GET /api/mail/outbox — odmowa lub dane ograniczone | HTTP 403 |
| OK | Magazynier: zmiana hasła administratora — odmowa | HTTP 403 |

### Dane wrażliwe

| Wynik | Kontrola | Szczegóły |
|---|---|---|
| OK | Lista kont nie ujawnia skrótów haseł ani soli |  |
| OK | Stan aplikacji nie zawiera haseł ani tokenów |  |

### Historia audytowa

| Wynik | Kontrola | Szczegóły |
|---|---|---|
| OK | Brak polecenia usuwającego dziennik audytu (także dla administratora) | audit.remove, audit.clear, audit.delete, log.clear, journal.clear |
| OK | Import danych nie kasuje wcześniejszego dziennika audytu | przed: 18, po: 20 (import: true) |
| OK | Dziennik ze skrótami SHA-256 spójny po wszystkich próbach (--check) | } |

### Wstrzyknięcia

| Wynik | Kontrola | Szczegóły |
|---|---|---|
| OK | Tekst z HTML/SQL zapisany jako zwykłe dane (baza działa dalej) |  |
| OK | Odpowiedzi API mają Content-Type application/json |  |

### Nagłówki

| Wynik | Kontrola | Szczegóły |
|---|---|---|
| OK | Content-Security-Policy: brak zewnętrznych źródeł skryptów | default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe- |
| OK | frame-ancestors 'none' / X-Frame-Options DENY (clickjacking) |  |
| OK | X-Content-Type-Options: nosniff |  |
| OK | Referrer-Policy: no-referrer |  |
| OK | Brak nagłówka X-Powered-By / wersji serwera |  |

### Path traversal

| Wynik | Kontrola | Szczegóły |
|---|---|---|
| OK | GET /../../server.env — brak pliku spoza katalogu | HTTP 404 |
| OK | GET /%2e%2e/%2e%2e/server.env — brak pliku spoza katalogu | HTTP 404 |
| OK | GET /..%2f..%2fpackage.json — brak pliku spoza katalogu | HTTP 404 |
| OK | GET /aplikacja/../../server.env — brak pliku spoza katalogu | HTTP 404 |
| OK | GET /api/backups/..%2f..%2fserver.env — brak pliku spoza katalogu | HTTP 404 |
| OK | GET /api/backups/../../config/server.config.json — brak pliku spoza katalogu | HTTP 404 |
| OK | Skan o identyfikatorze ze ścieżką — 404 | HTTP 404 |

### Odporność

| Wynik | Kontrola | Szczegóły |
|---|---|---|
| OK | Niepoprawny JSON — HTTP 400 bez awarii serwera | HTTP 400 |
| OK | Ciało żądania 70 MB (powyżej limitu 60 MB) odrzucone (413) | HTTP 413 |
| OK | Skan 60 MB odrzucony (413) | HTTP 413 |
| OK | Metoda PUT /api/state — brak skutków | HTTP 404 |
| OK | Metoda DELETE /api/state — brak skutków | HTTP 404 |
| OK | Metoda PATCH /api/state — brak skutków | HTTP 404 |
| OK | Metoda TRACE /api/state — brak skutków | HTTP 405 |
| OK | Serwer działa po wszystkich próbach |  |

### Hasła

| Wynik | Kontrola | Szczegóły |
|---|---|---|
| OK | Ten sam komunikat dla nieistniejącego konta i złego hasła (brak enumeracji) | HTTP 401 Nieprawidłowy e-mail lub hasło. \| HTTP 401 Nieprawidłowy e-mail lub hasło. |
| OK | Konto blokowane po 5 błędnych hasłach (poprawne hasło też odrzucone) | HTTP 401 |
| OK | Limit prób logowania z jednego adresu IP (429) |  |

## 2. Test obciążeniowy — PostgreSQL 17, praca intensywna (40 stanowisk, przerwy 50–300 ms)

Środowisko: 4 × Intel(R) Xeon(R) Processor @ 2.60GHz, RAM 15.7 GB, Node v24.24.0. Dane przykładowe (3 magazyny), dziennik zmian włączony, baza PostgreSQL 17.12 na tej samej maszynie.

Scenariusz: **40 stanowisk jednocześnie** (4 konta, osobne sesje) przez 20 s — odczyt stanu, sprawdzenie sesji, zakupy i sprzedaż, przerwa między czynnościami 50–300 ms; potem **fala 60 jednoczesnych zatwierdzeń**.

| Żądanie | Liczba | Błędy | p50 [ms] | p95 [ms] | p99 [ms] | max [ms] | śr. odpowiedź [kB] |
|---|---|---|---|---|---|---|---|
| GET /api/state (pełny stan — otwarcie strony) | 40 | 0 | 61 | 102 | 103 | 103 | 95 |
| POST op.commit — zakup | 878 | 0 | 20 | 68 | 154 | 197 | 60 |
| GET /api/state?since (zmiany od rewizji) | 1852 | 0 | 29 | 122 | 196 | 298 | 50 |
| POST /api/scans — zdjęcie 350 kB | 191 | 0 | 49 | 270 | 428 | 451 | 350 |
| GET /api/state (pełny stan — odświeżenie strony) | 110 | 0 | 109 | 466 | 653 | 706 | 1505 |
| POST op.commit — sprzedaż | 186 | 0 | 20 | 75 | 143 | 162 | 90 |
| GET /api/auth/me | 203 | 0 | 12 | 59 | 89 | 167 | 0 |
| FALA — jednoczesny zapis | 60 | 0 | 289 | 635 | 652 | 652 | 134 |
| GET /api/auth/me — w trakcie fali wysyłek | 1 | 0 | 54 | 54 | 54 | 54 | 0 |
| FALA — jednoczesna wysyłka zdjęć 3 MB | 40 | 0 | 650 | 877 | 926 | 926 | 3072 |

* Razem żądań: **3561** (175.1 żądań/s w pracy ciągłej), błędów: **0**.
* Zapisane operacje: **1124** (w tym 0 czekających na zatwierdzenie), rewizja 20 → 1375.
* Fala 60 jednoczesnych zapisów: 60/60 zapisanych w 656 ms (zapisy kolejkowane — żaden nie nadpisał drugiego).
* Spójność: operacji w stanie 11 → 1135, różnica względem udanych zapisów: **0** (0 = nic nie zginęło i nic się nie zdublowało).
* Skany: przyjęto **231** plików (185 MB); w operacjach 231/231, w folderze danych 231/231, w kopii backups/skany 231/231; foldery: SKANY WRZESIEŃ 2026.
* Fala wysyłek 40 × 3 MB: 1006 ms; sprawdzenie sesji w trakcie fali: 54 ms (serwer nie blokuje się przy zapisie plików).
* Synchronizacja przeglądarek samymi zmianami: stan **40/40** stanowisk identyczny z pełnym widokiem serwera; pełne pobranie z powodu niepasujących zmian: 0.
* Zapis przyrostowy: wszystkie komendy na szybkiej ścieżce (bez kopiowania całej bazy).
* Kontrola bazy (`--check`): **OK** — sumy kontrolne stanu i łańcuch skrótów dziennika (1359 wpisów).

**Wynik: ZALICZONY**

## 3. Test obciążeniowy — SQLite, przerwy 300–1500 ms

Środowisko: 4 × Intel(R) Xeon(R) Processor @ 2.60GHz, RAM 15.7 GB, Node v24.24.0. Dane przykładowe (3 magazyny), dziennik zmian włączony, zapis bazy z `synchronous=FULL`.

Scenariusz: **40 stanowisk jednocześnie** (4 konta, osobne sesje) przez 26 s — odczyt stanu, sprawdzenie sesji, zakupy i sprzedaż, przerwa między czynnościami 300–1500 ms; potem **fala 60 jednoczesnych zatwierdzeń**.

| Żądanie | Liczba | Błędy | p50 [ms] | p95 [ms] | p99 [ms] | max [ms] | śr. odpowiedź [kB] |
|---|---|---|---|---|---|---|---|
| GET /api/state (pełny stan — otwarcie strony) | 40 | 0 | 92 | 137 | 139 | 139 | 95 |
| POST op.commit — zakup | 238 | 0 | 7 | 13 | 24 | 36 | 58 |
| GET /api/state?since (zmiany od rewizji) | 561 | 0 | 5 | 11 | 25 | 33 | 50 |
| GET /api/auth/me | 51 | 0 | 2 | 4 | 8 | 8 | 0 |
| POST op.commit — sprzedaż | 58 | 0 | 8 | 14 | 19 | 19 | 81 |
| POST /api/scans — zdjęcie 350 kB | 51 | 0 | 9 | 21 | 40 | 40 | 350 |
| GET /api/state (pełny stan — odświeżenie strony) | 29 | 0 | 13 | 38 | 61 | 61 | 457 |
| FALA — jednoczesny zapis | 60 | 0 | 210 | 423 | 433 | 433 | 123 |
| GET /api/auth/me — w trakcie fali wysyłek | 1 | 0 | 92 | 92 | 92 | 92 | 0 |
| FALA — jednoczesna wysyłka zdjęć 3 MB | 40 | 0 | 700 | 927 | 947 | 947 | 3072 |

* Razem żądań: **1129** (42.7 żądań/s w pracy ciągłej), błędów: **0**.
* Zapisane operacje: **356** (w tym 0 czekających na zatwierdzenie), rewizja 20 → 467.
* Fala 60 jednoczesnych zapisów: 60/60 zapisanych w 447 ms (zapisy kolejkowane — żaden nie nadpisał drugiego).
* Spójność: operacji w stanie 11 → 367, różnica względem udanych zapisów: **0** (0 = nic nie zginęło i nic się nie zdublowało).
* Skany: przyjęto **91** plików (137 MB); w operacjach 91/91, w folderze danych 91/91, w kopii backups/skany 91/91; foldery: SKANY WRZESIEŃ 2026.
* Fala wysyłek 40 × 3 MB: 1039 ms; sprawdzenie sesji w trakcie fali: 92 ms (serwer nie blokuje się przy zapisie plików).
* Synchronizacja przeglądarek samymi zmianami: stan **40/40** stanowisk identyczny z pełnym widokiem serwera; pełne pobranie z powodu niepasujących zmian: 0.
* Zapis przyrostowy: wszystkie komendy na szybkiej ścieżce (bez kopiowania całej bazy).
* Kontrola bazy (`--check`): **OK** — sumy kontrolne stanu i łańcuch skrótów dziennika (451 wpisów).
* Rozmiar bazy po teście: 4.2 MB (resinvest.sqlite).

**Wynik: ZALICZONY**

## 4. Test obciążeniowy — baza „po latach pracy” (3000 operacji, przerwy 3–10 s jak przy realnej pracy)

Środowisko: 4 × Intel(R) Xeon(R) Processor @ 2.60GHz, RAM 15.7 GB, Node v24.24.0. Dane przykładowe (3 magazyny), dziennik zmian włączony, zapis bazy z `synchronous=FULL`.

Scenariusz: **40 stanowisk jednocześnie** (4 konta, osobne sesje) przez 33 s — odczyt stanu, sprawdzenie sesji, zakupy i sprzedaż, przerwa między czynnościami 3000–10000 ms; potem **fala 60 jednoczesnych zatwierdzeń**. Baza przed testem: **3011 operacji** (dopisano 3000).

| Żądanie | Liczba | Błędy | p50 [ms] | p95 [ms] | p99 [ms] | max [ms] | śr. odpowiedź [kB] |
|---|---|---|---|---|---|---|---|
| GET /api/state (pełny stan — otwarcie strony) | 40 | 0 | 246 | 2943 | 3040 | 3040 | 7158 |
| POST op.commit — zakup | 35 | 0 | 12 | 48 | 135 | 135 | 46 |
| GET /api/state?since (zmiany od rewizji) | 77 | 0 | 7 | 20 | 78 | 78 | 40 |
| GET /api/state (pełny stan — odświeżenie strony) | 9 | 0 | 113 | 433 | 433 | 433 | 6424 |
| GET /api/auth/me | 10 | 0 | 2 | 5 | 5 | 5 | 0 |
| POST /api/scans — zdjęcie 350 kB | 2 | 0 | 18 | 18 | 18 | 18 | 350 |
| POST op.commit — sprzedaż | 5 | 0 | 14 | 15 | 15 | 15 | 70 |
| FALA — jednoczesny zapis | 60 | 0 | 375 | 731 | 747 | 747 | 121 |
| GET /api/auth/me — w trakcie fali wysyłek | 1 | 0 | 123 | 123 | 123 | 123 | 0 |
| FALA — jednoczesna wysyłka zdjęć 3 MB | 40 | 0 | 918 | 1119 | 1201 | 1201 | 3072 |

* Razem żądań: **279** (8.6 żądań/s w pracy ciągłej), błędów: **0**.
* Zapisane operacje: **100** (w tym 0 czekających na zatwierdzenie), rewizja 3021 → 3163.
* Fala 60 jednoczesnych zapisów: 60/60 zapisanych w 757 ms (zapisy kolejkowane — żaden nie nadpisał drugiego).
* Spójność: operacji w stanie 3011 → 3111, różnica względem udanych zapisów: **0** (0 = nic nie zginęło i nic się nie zdublowało).
* Skany: przyjęto **42** plików (121 MB); w operacjach 42/42, w folderze danych 42/42, w kopii backups/skany 42/42; foldery: SKANY WRZESIEŃ 2026.
* Fala wysyłek 40 × 3 MB: 1283 ms; sprawdzenie sesji w trakcie fali: 123 ms (serwer nie blokuje się przy zapisie plików).
* Synchronizacja przeglądarek samymi zmianami: stan **40/40** stanowisk identyczny z pełnym widokiem serwera; pełne pobranie z powodu niepasujących zmian: 0.
* Zapis przyrostowy: wszystkie komendy na szybkiej ścieżce (bez kopiowania całej bazy).
* Kontrola bazy (`--check`): **OK** — sumy kontrolne stanu i łańcuch skrótów dziennika (147 wpisów).
* Rozmiar bazy po teście: 19.1 MB (resinvest.sqlite).

**Wynik: ZALICZONY**

Wniosek: najdłużej trwa pierwsze otwarcie programu przez wszystkich naraz (pełny stan ok. 7 MB, do ok. 3 s); potem przesyłane są tylko zmiany.
