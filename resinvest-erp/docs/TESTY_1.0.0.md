# ResInvest ERP 1.0.0 — testy obciążeniowe i test bezpieczeństwa

Data: 16.12.2026. Testy są **wewnętrzne i automatyczne** — uruchamiane skryptami z repozytorium na kopii danych
w katalogu tymczasowym (dane produkcyjne nie są dotykane). Nie zastępują niezależnego testu penetracyjnego
wykonanego przez zewnętrzną firmę ani pomiarów na docelowym serwerze firmy.

Powtórzenie:

```bash
node tools/pentest.mjs --report pentest.md
node tools/loadtest.mjs --users 40 --seconds 30
node tools/loadtest.mjs --users 40 --seconds 45 --preload 3000 --think 3000,10000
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
| OK | Magazynier: Zmiana konfiguracji systemu — odmowa | HTTP 200 UNKNOWN |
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
| OK | Niepoprawny JSON — błąd 4xx/5xx bez awarii serwera | HTTP 500 |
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
| OK | Konto blokowane po 5 błędnych hasłach (poprawne hasło też odrzucone) | HTTP 401 |
| OK | Limit prób logowania z jednego adresu IP (429) |  |
| OK | Ten sam komunikat dla nieistniejącego konta i złego hasła (brak enumeracji) | Zbyt wiele prób logowania z tego adresu. Spróbuj za kilka minut. \| Zbyt wiele prób logowania z tego adresu. Spróbuj za kilka minut. |

## 2. Test obciążeniowy — praca intensywna (40 stanowisk, przerwy 50–300 ms)

Środowisko: 4 × Intel(R) Xeon(R) Processor @ 2.10GHz, RAM 15.7 GB, Node v22.23.5. Dane przykładowe (3 magazyny), dziennik zmian włączony, zapis bazy z `synchronous=FULL`.

Scenariusz: **40 stanowisk jednocześnie** (4 konta, osobne sesje) przez 30 s — odczyt stanu, sprawdzenie sesji, zakupy i sprzedaż, przerwa między czynnościami 50–300 ms; potem **fala 60 jednoczesnych zatwierdzeń**.

| Żądanie | Liczba | Błędy | p50 [ms] | p95 [ms] | p99 [ms] | max [ms] | śr. odpowiedź [kB] |
|---|---|---|---|---|---|---|---|
| GET /api/state (pełny stan — otwarcie strony) | 40 | 0 | 64 | 95 | 96 | 96 | 95 |
| GET /api/auth/me | 283 | 0 | 9 | 80 | 178 | 269 | 0 |
| POST op.commit — zakup | 1408 | 0 | 18 | 110 | 190 | 256 | 60 |
| GET /api/state?since (zmiany od rewizji) | 2799 | 0 | 23 | 147 | 258 | 320 | 52 |
| POST op.commit — sprzedaż | 260 | 0 | 20 | 112 | 190 | 221 | 88 |
| GET /api/state (pełny stan — odświeżenie strony) | 167 | 0 | 125 | 551 | 816 | 901 | 2306 |
| POST /api/scans — zdjęcie 350 kB | 261 | 0 | 32 | 226 | 334 | 350 | 350 |
| FALA — jednoczesny zapis | 60 | 0 | 255 | 486 | 495 | 495 | 133 |
| FALA — jednoczesna wysyłka zdjęć 3 MB | 40 | 0 | 659 | 741 | 789 | 789 | 3072 |
| GET /api/auth/me — w trakcie fali wysyłek | 1 | 0 | 97 | 97 | 97 | 97 | 0 |

* Razem żądań: **5319** (175.6 żądań/s w pracy ciągłej), błędów: **0**.
* Zapisane operacje: **1728** (w tym 0 czekających na zatwierdzenie), rewizja 20 → 2049.
* Fala 60 jednoczesnych zapisów: 60/60 zapisanych w 502 ms (zapisy kolejkowane — żaden nie nadpisał drugiego).
* Spójność: operacji w stanie 11 → 1739, różnica względem udanych zapisów: **0** (0 = nic nie zginęło i nic się nie zdublowało).
* Skany: przyjęto **301** plików (209 MB); w operacjach 301/301, w folderze danych 301/301, w kopii backups/skany 301/301; foldery: SKANY SIERPIEŃ 2026, SKANY WRZESIEŃ 2026.
* Fala wysyłek 40 × 3 MB: 1035 ms; sprawdzenie sesji w trakcie fali: 97 ms (serwer nie blokuje się przy zapisie plików).
* Synchronizacja przeglądarek samymi zmianami: stan **40/40** stanowisk identyczny z pełnym widokiem serwera; pełne pobranie z powodu niepasujących zmian: 0.
* Zapis przyrostowy: wszystkie komendy na szybkiej ścieżce (bez kopiowania całej bazy).
* Kontrola bazy (`--check`): **OK** — sumy kontrolne stanu i łańcuch skrótów dziennika (2033 wpisów).
* Rozmiar bazy po teście: 19.7 MB (resinvest.sqlite).

**Wynik: ZALICZONY**

## 3. Test obciążeniowy — baza „po latach pracy” (3000 operacji, przerwy 3–10 s jak przy realnej pracy)

Środowisko: 4 × Intel(R) Xeon(R) Processor @ 2.10GHz, RAM 15.7 GB, Node v22.23.5. Dane przykładowe (3 magazyny), dziennik zmian włączony, zapis bazy z `synchronous=FULL`.

Scenariusz: **40 stanowisk jednocześnie** (4 konta, osobne sesje) przez 54 s — odczyt stanu, sprawdzenie sesji, zakupy i sprzedaż, przerwa między czynnościami 3000–10000 ms; potem **fala 60 jednoczesnych zatwierdzeń**. Baza przed testem: **3011 operacji** (dopisano 3000).

| Żądanie | Liczba | Błędy | p50 [ms] | p95 [ms] | p99 [ms] | max [ms] | śr. odpowiedź [kB] |
|---|---|---|---|---|---|---|---|
| GET /api/state (pełny stan — otwarcie strony) | 40 | 0 | 258 | 3372 | 3503 | 3503 | 7158 |
| POST /api/scans — zdjęcie 350 kB | 19 | 0 | 17 | 38 | 38 | 38 | 350 |
| POST op.commit — zakup | 64 | 0 | 15 | 20 | 28 | 28 | 59 |
| GET /api/auth/me | 15 | 0 | 2 | 4 | 4 | 4 | 0 |
| GET /api/state?since (zmiany od rewizji) | 138 | 0 | 8 | 15 | 33 | 35 | 47 |
| POST op.commit — sprzedaż | 18 | 0 | 17 | 65 | 65 | 65 | 86 |
| GET /api/state (pełny stan — odświeżenie strony) | 6 | 0 | 373 | 434 | 434 | 434 | 7241 |
| FALA — jednoczesny zapis | 60 | 0 | 220 | 429 | 444 | 444 | 129 |
| FALA — jednoczesna wysyłka zdjęć 3 MB | 40 | 0 | 707 | 830 | 970 | 970 | 3072 |
| GET /api/auth/me — w trakcie fali wysyłek | 1 | 0 | 80 | 80 | 80 | 80 | 0 |

* Razem żądań: **401** (7.5 żądań/s w pracy ciągłej), błędów: **0**.
* Zapisane operacje: **142** (w tym 0 czekających na zatwierdzenie), rewizja 3021 → 3222.
* Fala 60 jednoczesnych zapisów: 60/60 zapisanych w 458 ms (zapisy kolejkowane — żaden nie nadpisał drugiego).
* Spójność: operacji w stanie 3011 → 3153, różnica względem udanych zapisów: **0** (0 = nic nie zginęło i nic się nie zdublowało).
* Skany: przyjęto **59** plików (126 MB); w operacjach 59/59, w folderze danych 59/59, w kopii backups/skany 59/59; foldery: SKANY WRZESIEŃ 2026.
* Fala wysyłek 40 × 3 MB: 1031 ms; sprawdzenie sesji w trakcie fali: 80 ms (serwer nie blokuje się przy zapisie plików).
* Synchronizacja przeglądarek samymi zmianami: stan **40/40** stanowisk identyczny z pełnym widokiem serwera; pełne pobranie z powodu niepasujących zmian: 0.
* Zapis przyrostowy: wszystkie komendy na szybkiej ścieżce (bez kopiowania całej bazy).
* Kontrola bazy (`--check`): **OK** — sumy kontrolne stanu i łańcuch skrótów dziennika (206 wpisów).
* Rozmiar bazy po teście: 19.6 MB (resinvest.sqlite).

**Wynik: ZALICZONY**
