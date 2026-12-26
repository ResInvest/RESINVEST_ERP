# ResInvest ERP 1.0.0 — dokumentacja techniczna dla działu IT

Odpowiedź na dokument „Wymagania dotyczące aplikacji i infrastruktury serwerowej”.
Stan na 26.12.2026, wersja programu **1.0.0**. Autor: Mateusz Roesner.

Dokument opisuje program w stanie faktycznym. Rzeczy, których program jeszcze nie ma albo które wymagają decyzji
działu IT, są wyraźnie oznaczone w rozdziale 6 „Ograniczenia i rekomendacje”.

---

## 1. Charakterystyka aplikacji

### 1.1 Cel i funkcje

ResInvest ERP to system magazynowo-handlowy dla obrotu biomasą drzewną (drewno, zrębka, produkty agro) w magazynach
RiC Zabrze, RiC Brąszewice, RiC Rokitki i RiC Trzcianka. Główne funkcje:

| Obszar | Funkcje |
|---|---|
| Dokumenty magazynowe | zakup (PZ), produkcja zrębki (PW / kwit produkcji), sprzedaż (WZ), sprzedaż bezpośrednia z lasu, przesunięcia MM (w drodze → przyjęcie), inwentaryzacja z zamknięciem miesiąca |
| Korekty | korekty i anulowania dokumentów z powodem; dokumentów się nie usuwa, każda zmiana zostaje w historii |
| Transport | flota własna, przewoźnicy zewnętrzni, kolej; kursy, kwity wywozowe, koszty |
| Waga | odczyt z miernika wagi najazdowej RHEWA 82c, kamery, kwity wagowe |
| Raporty | dzienne, tygodniowe, miesięczne, roczne; stany, obroty, flota; raport grupy RiC PL (układ CEE delivery system); eksport XLSX, CSV, PDF, druk, wysyłka e-mailem |
| Dokumenty | skany PZ / WZ / MM / kwitów dołączane do dokumentów, generator zamówień i zleceń na papierze firmowym |
| Planowanie | planer zakupów, plan placu składowego, terminarz pociągów, symulacja załadunku |
| EUDR | dokumentacja due diligence dla drewna surowego (przygotowanie danych do TRACES) |
| Administracja | konta, role i uprawnienia, przypisanie do magazynów, dziennik audytu, kopie zapasowe, import / eksport danych |

Interfejs jest w trzech językach: polskim, czeskim i angielskim. Działa na komputerze, tablecie i telefonie
(układ responsywny, aplikacja Android).

### 1.2 Technologie

| Warstwa | Technologia |
|---|---|
| Serwer | **Node.js 24 LTS** (JavaScript, moduły ES), wbudowany moduł `node:http`; bez frameworka WWW |
| Baza danych | **PostgreSQL 17** (tryb firmowy, dołączony do instalatora; własny serwer PostgreSQL firmy od wersji 14) albo **SQLite** wbudowany w Node.js (`node:sqlite`, tryb jednostanowiskowy / awaryjny) |
| Klient | jedna strona HTML5 + JavaScript (bez frameworka, bez zasobów pobieranych z internetu), działa w przeglądarce |
| Aplikacja mobilna | Android (WebView z tym samym programem), pobierana z serwera firmy |
| Instalator | Inno Setup (Windows x64), w zestawie Node.js 24, PostgreSQL 17 i biblioteki Visual C++, każdy składnik sprawdzany sumą SHA-256; serwer i baza działają jako usługi Windows |
| Testy | `node:test` (testy jednostkowe i serwerowe), Playwright / Chromium (testy interfejsu) |

Zasada konstrukcji: jeden silnik reguł biznesowych (`app/src/engine.js` i moduły) działa i w serwerze, i w przeglądarce,
więc reguły (stany, uprawnienia, izolacja magazynów) są sprawdzane **na serwerze** przy każdej operacji.

### 1.3 Stan opracowania i testów

Program jest kompletny funkcjonalnie dla zakresu z punktu 1.1 i przeszedł testy automatyczne:

| Rodzaj testu | Wynik (26.12.2026, Node.js 24.24.0, PostgreSQL 17.12) |
|---|---|
| Testy jednostkowe (silnik, reguły, raporty) | 270 / 270 |
| Testy serwera (logowanie, 2FA, HTTPS, kopie, poczta, aktualizacje, waga, EUDR) | 112 / 112 |
| Testy PostgreSQL 17 (zakładanie bazy, migracja, odporność, współbieżność) | 58 / 58 |
| Testy interfejsu w przeglądarce (14 zestawów) | 651 / 651 |
| Test obciążeniowy na PostgreSQL 17 | 40 stanowisk jednocześnie, 3561 żądań, **0 błędów**, spójność danych potwierdzona |
| Automatyczny test bezpieczeństwa | **64 / 64** kontroli zaliczonych |
| Instalator i usługi Windows | sprawdzone w Wine na Linuksie, **jeszcze nie na prawdziwym Windows** (rozdz. 6) |

Szczegóły pomiarów: `docs/TESTY_1.0.0.md`.

Program **nie przeszedł jeszcze pilotażu produkcyjnego** w firmie ani testu penetracyjnego wykonanego przez niezależną
firmę. Zalecany jest okres pilotażowy na jednym magazynie przed wdrożeniem na wszystkie (rozdz. 5.4).

### 1.4 Dokumentacja

W repozytorium programu (`resinvest-erp/`):

| Dokument | Zawartość |
|---|---|
| `README.md` | opis programu, instalacja, historia wersji |
| `docs/DOKUMENTACJA_IT_1.0.0.md` | ten dokument (wersja angielska: `docs/IT_DOCUMENTATION_1.0.0_EN.md`) |
| `docs/ARCHITEKTURA.md` | warstwy, struktura folderów, przepływ operacji |
| `docs/POSTGRESQL.md` | baza PostgreSQL: instalacja, migracja z SQLite, kopie, wycofanie |
| `docs/SECURITY.md`, `docs/AUTHENTICATION.md`, `docs/USERS_AND_ROLES.md` | bezpieczeństwo, logowanie, role |
| `docs/EMAIL_SETUP.md` | konfiguracja poczty (SMTP / Resend) |
| `docs/AKTUALIZACJE.md` | procedura aktualizacji |
| `docs/WYDAJNOSC.md`, `docs/TESTY_1.0.0.md` | wydajność i wyniki testów |
| `docs/WAGA.md`, `docs/EUDR.md`, `docs/ZAMOWIENIA.md` | moduły: waga, EUDR, zamówienia |
| `.env.example` | wszystkie zmienne konfiguracyjne serwera z opisem (bez haseł) |

---

## 2. Wymagania dotyczące infrastruktury

### 2.1 System operacyjny

| Wariant | System | Uwagi |
|---|---|---|
| **Zalecany (instalator)** | **Windows Server 2019 / 2022 / 2025** albo Windows 10 / 11, **64-bit** | instalator `.exe` wymaga uprawnień administratora; Node.js 24 i PostgreSQL 17 są w instalatorze |
| Możliwy (bez instalatora) | Linux x64, np. Ubuntu Server 22.04 / 24.04, Debian 12 | Node.js ≥ 24 z nodejs.org lub repozytorium NodeSource; uruchomienie ręczne (rozdz. 5.2.6). Na Linuksie program jest budowany i testowany |

Klienci: przeglądarka **Chrome, Edge lub Firefox** w aktualnej wersji (Windows, macOS, Linux), Safari na iPadzie,
aplikacja na Android 8+. Na stanowiskach nie trzeba niczego instalować.

### 2.2 CPU, RAM, dysk

Wymagania wynikają z testów obciążeniowych (maszyna testowa: 4 vCPU Xeon 2,1 GHz, 16 GB RAM).

| Element | Minimum (do 10 użytkowników) | Zalecane (do 40 użytkowników jednocześnie) |
|---|---|---|
| CPU | 2 vCPU | 4 vCPU |
| RAM (serwer programu + PostgreSQL na tej samej maszynie) | 4 GB | 8 GB |
| Dysk systemowy | 40 GB | 60 GB |
| Dysk danych (baza, skany, kopie) | 50 GB | **200 GB, SSD** |

Szacowanie dysku: baza z ok. 3000 dokumentów zajmuje ok. 20 MB. Główną część zajmują **skany i zdjęcia**
(zwykle 0,3–3 MB na plik). Przy 300 skanach miesięcznie i średnio 1 MB to ok. 3,6 GB rocznie, a z kopią w `backups/skany`
ok. 7 GB rocznie. Kopie bazy: codziennie, przechowywane 30 dni.

Serwer trzyma bieżący stan danych w pamięci procesu (szybkie odczyty), więc RAM rośnie z ilością danych.
Przy bazie ok. 3000 operacji pełny stan wysyłany do przeglądarki ma ok. 7 MB.

### 2.3 Baza danych

| | Tryb firmowy (zalecany) | Tryb awaryjny / jednostanowiskowy |
|---|---|---|
| Silnik | **PostgreSQL 17** (17.12 w instalatorze) albo własny serwer PostgreSQL 14+ | SQLite (wbudowany w Node.js, bez instalacji) |
| Położenie | ten sam serwer (`C:\ProgramData\ResInvestERP-DB\17`, usługa `ResInvestERP-DB`) albo osobny serwer bazy w sieci | plik `C:\ProgramData\ResInvestERP\resinvest.sqlite` |
| Konto | osobne konto `resinvest_app` **bez uprawnień administratora**, baza `resinvest` | — |
| Kodowanie | UTF-8 | UTF-8 |
| Połączenie | baza z instalatora: tylko `127.0.0.1`, pierwszy wolny port od 5432; osobny serwer: TCP 5432, opcjonalnie TLS (`DB_SSL`, `DB_SSL_CA`) | plik lokalny, tryb WAL, `synchronous=FULL` |

Instalator ma stronę „Baza danych” z trzema możliwościami:

1. **PostgreSQL 17 na tym komputerze** (domyślnie). Instalator sam tworzy bazę, konto programu i usługę Windows. Hasła są
   losowe: konta programu w `server.env`, administratora bazy w `C:\ProgramData\ResInvestERP-DB\administrator-bazy.env`
   (oba pliki dostępne tylko dla administratorów i konta usługi).
2. **Istniejący serwer PostgreSQL firmy.** Z jednorazowo podanym hasłem administratora instalator zakłada konto i bazę
   programu. To hasło **nie jest zapisywane**.
3. **Bez PostgreSQL** (SQLite, tryb jednostanowiskowy).

Przy aktualizacji dane z SQLite są przenoszone z kontrolą zgodności każdej tabeli i dopiero potem serwer przełącza się na
PostgreSQL. Błąd na dowolnym etapie zostawia program na dotychczasowej bazie.
Struktura tabel: rozdz. 5.3.3.

### 2.4 Architektura

Aplikacja **klient–serwer, internetowa** (przeglądarka ↔ serwer HTTP w sieci firmy). Szczegóły i schemat: rozdz. 5.1.

- Serwer: jeden proces Node.js (usługa Windows `ResInvestERP`, start z systemem, bez logowania użytkownika). Obsługuje API, sesje, kopie zapasowe i pocztę, serwuje program.
- Klient: program otwierany w przeglądarce pod adresem serwera, np. `http://serwer-erp:8080`.
- Powiadomienia na żywo: Server-Sent Events (to samo połączenie HTTP). Synchronizacja wysyła tylko zmiany od ostatniej rewizji.
- Dodatkowo istnieje tryb lokalny (offline) jednego stanowiska z danymi w przeglądarce. Służy do szkoleń i pokazów,
  **nie do pracy firmowej**.

### 2.5 Sieć, porty i protokoły

| Połączenie | Kierunek | Port / protokół | Wymagane |
|---|---|---|---|
| Przeglądarki i aplikacja Android → serwer programu | przychodzący | **TCP 8080**, HTTP (HTTPS po skonfigurowaniu certyfikatu) — port do zmiany w `config\server.config.json` | tak |
| Serwer programu → PostgreSQL | wewnętrzny (baza z instalatora: tylko `127.0.0.1`, niedostępna z sieci) | TCP 5432 | tak (tryb firmowy) |
| Serwer → serwer poczty (zaproszenia, reset hasła, wysyłka raportów) | wychodzący | SMTP 465 (SSL) lub 587 (STARTTLS), albo HTTPS 443 (Resend) | zalecane |
| Serwer → miernik wagi RHEWA 82c | wychodzący | TCP (port karty Ethernet miernika / konwertera RS-232→Ethernet) albo port COM | tylko z modułem wagi |
| Serwer → kamery przy wadze | wychodzący | HTTP/HTTPS (pobieranie zdjęcia z kamery) | tylko z modułem wagi |
| Kopia zapasowa → udział sieciowy | wychodzący | SMB 445 (`BACKUP_COPY_TO`) | zalecane |

Program **nie potrzebuje dostępu do internetu** do pracy (nie korzysta z CDN ani usług zewnętrznych).
Internet jest potrzebny tylko do wysyłki e-maili przez zewnętrzny serwer poczty.

Instalator może dodać regułę zapory Windows dla portu 8080 (profil domenowy i prywatny). Dostęp spoza sieci firmy
tylko przez **VPN** (np. FortiVPN) albo reverse proxy z HTTPS. Serwera nie należy wystawiać bezpośrednio do internetu.

### 2.6 Liczba użytkowników i dostęp

- Testowano **40 stanowisk pracujących jednocześnie** (zapis, odczyt, wysyłka skanów): 0 błędów. Mediana zapisu dokumentu
  to 15–20 ms, 95% żądań poniżej 150 ms.
- Przewidywane użycie: kilkunastu do kilkudziesięciu pracowników (magazynierzy w 4 magazynach, kierownicy, administracja,
  księgowość / audyt w trybie odczytu).
- Dostęp: przeglądarka w sieci firmy lub przez VPN, aplikacja Android (pobierana z serwera: `/aplikacja/ResInvestERP_Android.apk`).
- Logowanie firmowym adresem e-mail i hasłem. Konta zakłada administrator programu (zaproszenie e-mail) albo
  pracownik się rejestruje, a administrator zatwierdza.

### 2.7 Chmura czy serwer lokalny

Program działa w obu wariantach. Na Windows wszystko jest w instalatorze; na Linuksie potrzebne są Node.js 24 i PostgreSQL 17:

| Wariant | Uwagi |
|---|---|
| **Serwer lokalny / maszyna wirtualna w sieci firmy** (zalecany) | najprostszy dostęp do wagi, kamer i udziałów sieciowych; użytkownicy zdalni przez VPN |
| Maszyna wirtualna w chmurze (Azure, AWS, OVH itp.) | możliwe. Wymaga HTTPS i dostępu przez VPN. Waga przy magazynie łączy się wtedy przez **łącznik przy wadze** (`ResInvestERP-LacznikWagi.cmd`), który wysyła odczyty do serwera z tokenem. PostgreSQL może być usługą zarządzaną (np. Azure Database for PostgreSQL) |

Program nie jest usługą typu SaaS i nie wymaga konta u żadnego dostawcy.

---

## 3. Bezpieczeństwo

### 3.1 Uwierzytelnianie i uprawnienia

| Mechanizm | Szczegóły |
|---|---|
| Login | firmowy adres e-mail (z dozwolonych domen) i hasło |
| Hasła | skrót **scrypt** z solą (serwer); co najmniej 8 znaków, litery i cyfry, bez loginu w haśle; zmiana hasła startowego wymagana przy pierwszym logowaniu |
| Blokada | konto blokowane na 15 min po 5 błędnych hasłach; limit 40 prób logowania na 15 min z jednego adresu IP; ten sam komunikat dla złego hasła i nieistniejącego konta |
| Drugi składnik (2FA) | kody jednorazowe TOTP z aplikacji w telefonie (Microsoft / Google Authenticator), kody zapasowe; włącza użytkownik w profilu, działa bez internetu. Administrator może 2FA wyłączyć przy utracie telefonu |
| Hasło startowe | do czasu zmiany działa tylko na komputerze serwera, z innego komputera jest odrzucane |
| Sesja | losowy token (≥ 256 bitów) w ciasteczku `HttpOnly`, `SameSite=Strict` (z HTTPS także `Secure`); w bazie tylko skrót tokenu; wygaśnięcie po 30 min bezczynności i maks. 12 h |
| CSRF | wymagany nagłówek aplikacji `X-RIW` i zgodność nagłówka `Origin` dla każdego zapisu |
| Linki e-mail | zaproszenie ważne 72 h, reset hasła 1 h, potwierdzenie adresu 48 h; jednorazowe, w bazie tylko skrót |
| Role | Administrator, Kierownik, Magazynier, Obserwator (odczyt), Audytor (odczyt i dziennik); uprawnienia szczegółowe (40 pozycji) do zmiany przez administratora |
| Izolacja magazynów | użytkownik widzi i zmienia tylko dane przypisanych magazynów. **Serwer** przycina dane przed wysłaniem i odrzuca operacje na cudzym magazynie |

Logowania przez Microsoft 365 / Google (SSO) **jeszcze nie ma** (rozdz. 6).

### 3.2 Przetwarzane dane

| Kategoria | Przykłady |
|---|---|
| Dane handlowe i magazynowe | dokumenty PZ / WZ / MM / PW, ilości, ceny, koszty, stany, inwentaryzacje, korekty |
| Kontrahenci | nazwa firmy, NIP, adres, telefon, e-mail kontaktowy, nadleśnictwa |
| Transport | pojazdy, numery rejestracyjne, kierowcy (imię i nazwisko), przewoźnicy, kursy |
| Pracownicy (konta) | imię, nazwisko, e-mail, rola, magazyn, skrót hasła, historia logowań z adresem IP |
| Pliki | skany dokumentów, zdjęcia z kamer przy wadze (numery rejestracyjne, ładunek) |
| Dziennik | historia zmian (kto, kiedy, co zmienił, stan przed i po) |

Program nie przetwarza danych szczególnych kategorii (RODO art. 9) ani danych płatniczych. Dane osobowe są w zakresie
kontaktowym i służbowym, więc dział IT / IOD powinien ująć system w rejestrze czynności przetwarzania.

### 3.3 Ochrona i szyfrowanie danych

| Obszar | Stan |
|---|---|
| Hasła użytkowników | scrypt z solą; hasła nie są nigdy przechowywane ani logowane jawnie |
| Hasła i klucze integracji (poczta, baza, waga, kamery) | tylko w pliku `C:\ProgramData\ResInvestERP\server.env` na serwerze; nigdy nie trafiają do przeglądarki ani do repozytorium kodu |
| Transmisja | HTTPS wbudowany w serwer: jedno polecenie (menu Start → HTTPS) tworzy certyfikat urzędu firmy i serwera, można też użyć własnego certyfikatu (`TLS_CERT` / `TLS_KEY`) albo reverse proxy (IIS / nginx). **Bez certyfikatu serwer działa po HTTP**, co jest dopuszczalne tylko w zaufanej sieci LAN lub przez VPN |
| Połączenie z PostgreSQL | opcjonalnie TLS (`DB_SSL=require`, `DB_SSL_CA`) |
| Dane na dysku | folder danych i folder bazy dostępne tylko dla administratorów i konta usługi (instalator ustawia uprawnienia NTFS). Baza na dysku serwera **nie jest szyfrowana przez program**, zalecany BitLocker / LUKS |
| Druga kopia poza serwerem | po ustawieniu klucza (`BACKUP_KEY`, menu Start) kopie bazy i skanów trafiają na udział zaszyfrowane AES-256-GCM. Klucz trzeba przechować poza serwerem: bez niego kopii nie da się odczytać |
| Kontrola kopii | każda kopia bazy jest po zapisie otwierana i sprawdzana (integralność, sumy kontrolne, łańcuch dziennika); błąd jest widoczny w programie i dzienniku |
| Konta usług | usługi serwera i bazy działają na osobnych kontach bez uprawnień administratora |
| Integralność | dziennik zmian z łańcuchem skrótów **SHA-256** i sumy kontrolne stanu; kontrola poleceniem `--check` (`ResInvestERP-Kontrola.cmd`) |
| Historia audytowa | nie ma polecenia usuwającego dziennik; dokumentów się nie usuwa (tylko anulowanie / korekta z powodem); import kopii zachowuje wcześniejszy audyt |
| Pliki od użytkowników | typ skanu rozpoznawany po zawartości (PDF, JPG, PNG, WEBP, HEIC, TIFF), limit 25 MB na plik i 80 skanów na dokument, nazwy plików nadaje serwer (brak path traversal) |
| Nagłówki HTTP | Content-Security-Policy bez zewnętrznych źródeł, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer` |

### 3.4 Testy bezpieczeństwa

Wykonano **wewnętrzny automatyczny test bezpieczeństwa** (`tools/pentest.mjs`, 64 kontrole, wszystkie zaliczone):
dostęp bez logowania, przejęcie konfiguracji, CSRF, izolacja magazynów (IDOR), eskalacja uprawnień, ochrona historii
audytowej, path traversal, wstrzyknięcia HTML / SQL, zbyt duże żądania, nagłówki, sesje po wylogowaniu, blokada haseł,
limit prób z IP, enumeracja kont. Test wykrył jedną lukę (import kopii kasował wcześniejszy audyt), którą poprawiono
w 1.0.0. Osobny zestaw `tests/security100.test.mjs` sprawdza 2FA, szyfrowanie kopii, HTTPS, zaufane proxy i hasło startowe.

**Nie wykonano** testu penetracyjnego przez niezależną firmę ani skanowania infrastruktury docelowej. Zalecamy taki test
przed udostępnieniem programu spoza sieci firmy. Wyniki: `docs/TESTY_1.0.0.md`.

### 3.5 Luki i aktualizacje

- **Zależności:** program ma tylko jedną bibliotekę zewnętrzną, sterownik PostgreSQL `pg` z 13 pakietami pomocniczymi
  (licencje MIT / ISC). Reszta to moduły wbudowane w Node.js. Mała liczba zależności zmniejsza powierzchnię ataku.
  Kontrola: `npm audit` przy każdej budowie wersji.
- **Node.js:** instalator zawiera Node.js 24 LTS (obecnie 24.24.0) sprawdzany sumą SHA-256. Poprawki bezpieczeństwa Node.js
  dostarcza nowy instalator programu (wersje w `tools/fetch-runtime.mjs`). Linia 24 LTS ma wsparcie do kwietnia 2028.
- **PostgreSQL 17** (obecnie 17.12) z instalatora aktualizuje się razem z programem (wydania 17.x bez migracji danych);
  linia 17 ma wsparcie do listopada 2029. Własny serwer PostgreSQL i system Windows aktualizuje dział IT.
- **Program:** nowa wersja to nowy instalator. Aktualizacja w miejscu: instalator zatrzymuje serwer, robi kopię
  `przed-aktualizacja-<wersja>`, nie usuwa danych i nie pozwala zainstalować starszej wersji na nowszą bazę (rozdz. 5.4.3).
- Zgłoszenia luk przyjmuje autor programu. Poprawka trafia do repozytorium, a do firmy jako nowy instalator z opisem zmian
  w `README.md`.

---

## 4. Eksploatacja i utrzymanie

| Czynność | Jak | Częstotliwość |
|---|---|---|
| Kopia bazy | automatycznie o 2:00 do `C:\ProgramData\ResInvestERP\backups` (30 dni), druga kopia na udział sieciowy (`BACKUP_COPY_TO`); ręcznie: `ResInvestERP-Kopia.cmd` | codziennie |
| Kopia skanów | każdy skan od razu kopiowany do `backups\skany` (i na udział, jeśli ustawiony) | na bieżąco |
| Kopia PostgreSQL | serwer zapisuje kopie programu (plik `.sqlite` w formacie serwera, niezależny od wersji PostgreSQL); dodatkowo zalecany `pg_dump` / kopia maszyny wirtualnej według polityki IT | codziennie |
| Kontrola integralności | `ResInvestERP-Kontrola.cmd` (`--check`): sumy kontrolne i łańcuch skrótów | co tydzień i po awarii |
| Test odtworzenia | odtworzenie kopii na maszynie testowej (`--restore`) | co kwartał |
| Monitorowanie | `GET /api/health` (JSON: działa, wersja, rodzaj bazy, integralność); logi w `C:\ProgramData\ResInvestERP\logs` | ciągle |
| Poczta | kolejka wysyłki z ponowieniami, podgląd w programie (Administracja → Poczta) | według potrzeb |
| Konta | zakładanie / blokowanie kont, reset hasła (w programie albo `ResInvestERP-ResetHasla.cmd`) | według potrzeb |
| Zamknięcie miesiąca | inwentaryzacja i zamknięcie okresu w programie (przypomnienie automatyczne) | co miesiąc |

---

## 5. Dokumentacja

### 5.1 Architektura techniczna

```
 Stanowiska (przeglądarka, telefon Android)            Serwer firmy (Windows Server / Linux)
 ┌──────────────────────────────┐   HTTP(S) :8080     ┌───────────────────────────────────────────────┐
 │ ResInvest_ERP.html           │ ◀────────────────▶  │ ResInvest ERP Serwer (Node.js 24, 1 proces)   │
 │  · interfejs PL / CS / EN    │   API JSON + SSE    │  · API /api/*, sesje, CSRF, limity            │
 │  · silnik reguł (kopia)      │                     │  · silnik reguł (engine.js) — weryfikacja     │
 │  · bez danych na dysku       │                     │  · izolacja magazynów, uprawnienia            │
 └──────────────────────────────┘                     │  · kopie, poczta, skany, waga                 │
                                                      └───────┬────────────┬──────────────┬───────────┘
                                                              │ TCP 5432   │ pliki        │ SMTP / HTTPS
                                                      ┌───────▼──────┐ ┌───▼──────────┐ ┌─▼────────────┐
                                                      │ PostgreSQL   │ │ ProgramData\ │ │ serwer poczty │
                                                      │ baza resinvest│ │ skany, kopie │ └──────────────┘
                                                      └──────────────┘ │ logi, .env   │
                                                                       └──────────────┘
                                      Waga RHEWA 82c (TCP / COM / łącznik) · kamery (HTTP) — opcjonalnie
```

Przepływ jednej operacji: przeglądarka wysyła polecenie (np. `op.commit`) → serwer sprawdza sesję, uprawnienie
i magazyn → silnik weryfikuje reguły (stany nie mogą być ujemne, kompletność dokumentu) → zapis w jednej transakcji
(dane + wpis dziennika ze skrótem SHA-256) → pozostałe stanowiska dostają zmianę przez SSE.

Zapisy są kolejkowane (jeden zapis naraz), więc dwie osoby nie nadpiszą sobie danych. Test: 60 jednoczesnych zapisów,
wszystkie poprawne.

Struktura instalacji (Windows):

| Ścieżka | Zawartość |
|---|---|
| `C:\Program Files\ResInvest ERP\` | program: `server\`, `app\`, `runtime\` (`node.exe`, `riw-service.exe`), `pgsql\` (PostgreSQL 17), `node_modules\` (sterownik PostgreSQL), `config\server.config.json`, skrypty `.cmd` |
| `C:\ProgramData\ResInvestERP\` | **dane**: `server.env` (hasła i klucze), `resinvest.sqlite` (tryb SQLite), `skany\`, `backups\`, `logs\`, `mail-outbox\`, `tls\` (certyfikaty) |
| `C:\ProgramData\ResInvestERP-DB\` | baza PostgreSQL 17 z instalatora (`17\`) i hasło administratora bazy |

Dane w `ProgramData` nie są usuwane przy aktualizacji ani deinstalacji.

### 5.2 Instalacja i konfiguracja

#### 5.2.1 Przygotowanie

1. Maszyna z Windows Server x64 (rozdz. 2.1–2.2), stały adres IP lub nazwa DNS (np. `erp.resinvest.local`).
2. PostgreSQL nie trzeba instalować: wersja 17 jest w instalatorze. Tylko gdy baza ma być na innym serwerze firmy, przygotuj
   jego adres i hasło konta `postgres`.
3. Dane serwera poczty (SMTP firmy: host, port, konto, hasło) albo klucz Resend.
4. Opcjonalnie: certyfikat TLS (PEM) dla nazwy serwera, udział sieciowy na kopie, adres miernika wagi.

#### 5.2.2 Instalator

Instalator: `ResInvestERP_SerwerFirma.exe` (edycja firmowa, ograniczenie do adresów `@resinvest.group`).
Inne edycje: `ResInvestERP_GoogleSerwer.exe`, `ResInvestERP_SerwerNoLimit.exe`. Wszystkie mają ten sam identyfikator,
więc aktualizują się w miejscu.

1. Uruchom instalator jako administrator i wybierz składnik **Serwer wielostanowiskowy**.
2. Zadania: „Zezwól na dostęp z sieci lokalnej” (reguła zapory dla TCP 8080) i „Uruchamiaj serwer
   razem z Windows” (usługa, domyślnie włączone, punkt 5.2.5).
3. Strona **Baza danych**: „PostgreSQL 17 na tym komputerze” (domyślnie, bez dodatkowych pytań). Dla istniejącego serwera
   podaj adres, port `5432`, bazę `resinvest`, konto `resinvest_app` (puste hasło = instalator wygeneruje silne) oraz login
   i hasło administratora PostgreSQL (używane jednorazowo, nie są zapisywane).
4. Strona **Poczta**: host, port, szyfrowanie (SSL 465 / STARTTLS 587), konto i hasło. Hasło zapisuje się tylko
   w `server.env`. Pocztę można też ustawić później w programie (Poczta → Konfiguracja poczty).
5. Po instalacji **na komputerze serwera** otwórz `http://localhost:8080` i zaloguj się kontem startowym administratora
   (`magazyn@resinvest.group`, hasło startowe z instalacji). Program wymusi zmianę hasła. Do tego czasu hasło startowe nie
   działa z innych komputerów.

Instalacja cicha: `/VERYSILENT /DBMODE=local` (PostgreSQL 17) albo `/DBMODE=sqlite`.

#### 5.2.3 Pliki konfiguracyjne

| Plik | Zawartość |
|---|---|
| `C:\Program Files\ResInvest ERP\config\server.config.json` | port (`8080`), adres nasłuchu (`0.0.0.0` = sieć, `127.0.0.1` = tylko lokalnie), sesje (30 min / 12 h), blokady, godzina kopii (2:00) i czas przechowywania (30 dni), ścieżki certyfikatu TLS |
| `C:\ProgramData\ResInvestERP\server.env` | `APP_URL`, `DB_DRIVER=postgres`, `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, `DB_PASSWORD`, `DB_SSL`, poczta (`SMTP_*` / `RESEND_*`, `EMAIL_FROM`), `BACKUP_COPY_TO`, `BACKUP_KEY`, `TLS_CERT`, `TLS_KEY`, `TRUSTED_PROXIES`, `COMPANY_DOMAINS`, waga (`SCALE_*`), kamery (`CAMERA_*`) |

Pełna lista zmiennych z opisem: `.env.example`. Instalator ogranicza dostęp do folderu danych (administratorzy i konto
usługi). Zmiana ustawień: menu Start → konfiguracja serwera (`ResInvestERP-Ustawienia.cmd`), po zapisie serwer uruchamia
się ponownie.

#### 5.2.4 HTTPS

**Wariant A, wbudowany (zalecany).** Menu Start → HTTPS (`ResInvestERP-HTTPS.cmd`, opcjonalnie z nazwą DNS serwera).
Polecenie tworzy w `C:\ProgramData\ResInvestERP\tls` certyfikat urzędu firmy `urzad-ca.crt` (10 lat, ograniczony do nazw
i adresów serwera) i certyfikat serwera (820 dni), zapisuje `TLS_CERT` / `TLS_KEY` w `server.env` i uruchamia serwer ponownie.
`urzad-ca.crt` trzeba zainstalować na stanowiskach jako zaufany główny urząd certyfikacji (GPO). Ponowne polecenie odnawia
certyfikat serwera bez zmian na stanowiskach. Program działa dalej na tym samym porcie, adres zmienia się na `https://`;
wejście po `http://` jest przekierowywane.

**Wariant B, własny certyfikat firmy.** W `server.env` wpisz `TLS_CERT` i `TLS_KEY` (pliki PEM, certyfikat z łańcuchem
pośrednim) i uruchom serwer ponownie.

**Wariant C, reverse proxy.** IIS (ARR) lub nginx na 443, przekazanie do `http://127.0.0.1:8080`, w `server.config.json`
`"host": "127.0.0.1"`. W `server.env` **trzeba** ustawić `TRUSTED_PROXIES=127.0.0.1` (adres proxy), a proxy musi wysyłać
`X-Forwarded-For` i `X-Forwarded-Proto` oraz zachować nagłówek `Host`. Bez tego serwer odrzuci zapisy (kontrola `Origin`)
i policzy wszystkie logowania jako jeden adres. Proxy nie może buforować odpowiedzi `/api/events` (SSE).

W każdym wariancie ustaw `APP_URL=https://…` (adres w wiadomościach e-mail). Ciasteczko sesji dostaje flagę `Secure`.

#### 5.2.5 Usługi Windows (start razem z systemem)

| Usługa | Co uruchamia | Konto |
|---|---|---|
| `ResInvestERP` | serwer programu (`riw-service.exe` → `node.exe`) | `NT SERVICE\ResInvestERP` (bez uprawnień administratora) |
| `ResInvestERP-DB` | PostgreSQL 17 z instalatora | `NT SERVICE\ResInvestERP-DB` |

Usługi startują przy uruchomieniu Windows, bez logowania użytkownika. Po awarii serwer jest uruchamiany ponownie (po 5, 10,
30, 60 s). Zatrzymanie usługi kończy serwer bez utraty zapisów. Obsługa: `services.msc` albo
`sc stop ResInvestERP` / `sc start ResInvestERP`; dziennik: `C:\ProgramData\ResInvestERP\logs\usluga.log`.

**Udział sieciowy na kopie.** Usługa nie widzi połączenia VPN ani dysków zalogowanego użytkownika. Do udziału łączy się
kontem komputera (`DOMENA\SERWER$`), któremu trzeba nadać prawo zapisu, albo kontem domenowym ustawionym w `services.msc`
(nadaj mu wtedy prawo zapisu do `C:\ProgramData\ResInvestERP`). Gdy udział jest niedostępny, kopia lokalna powstaje
normalnie, a kopiowanie na udział jest ponawiane co 2 godziny i nie wstrzymuje pracy serwera.

Po instalacji na serwerze docelowym sprawdź restart maszyny: program ma być dostępny z innego komputera bez logowania do
Windows.

#### 5.2.6 Linux (bez instalatora)

```bash
# Node.js 24 LTS, PostgreSQL 17
sudo useradd -r -m -d /opt/resinvest-erp resinvest
sudo -u resinvest git clone <repozytorium> /opt/resinvest-erp/app   # albo rozpakowanie paczki z wersją
cd /opt/resinvest-erp/app/resinvest-erp && sudo -u resinvest npm ci --omit=dev && sudo -u resinvest npm run build
sudo mkdir -p /var/lib/resinvest-erp && sudo chown resinvest /var/lib/resinvest-erp
# /var/lib/resinvest-erp/server.env — jak w punkcie 5.2.3 (DB_DRIVER=postgres, …), uprawnienia 600
```

Jednostka systemd `/etc/systemd/system/resinvest-erp.service`:

```ini
[Unit]
Description=ResInvest ERP Serwer
After=network-online.target postgresql.service

[Service]
User=resinvest
WorkingDirectory=/opt/resinvest-erp/app/resinvest-erp
ExecStart=/usr/bin/node --disable-warning=ExperimentalWarning server/riw-server.mjs --data /var/lib/resinvest-erp
Restart=on-failure
RestartSec=5

[Install]
WantedBy=multi-user.target
```

`sudo systemctl enable --now resinvest-erp`. Kopia na udział: zamontowany katalog podany w `BACKUP_COPY_TO`.

### 5.3 Wykaz zależności

#### 5.3.1 Oprogramowanie

| Składnik | Wersja | Licencja | Dostarcza |
|---|---|---|---|
| Node.js (środowisko serwera) | 24 LTS (instalator: 24.24.0) | MIT | instalator programu |
| PostgreSQL | 17 (instalator: 17.12); własny serwer firmy: 14+ | PostgreSQL License | instalator programu albo dział IT |
| Microsoft Visual C++ Redistributable x64 | 14.x | licencja Microsoft | instalator programu (wymagane przez PostgreSQL) |
| SQLite | wbudowany w Node.js (`node:sqlite`) | public domain | — |
| System | Windows Server 2019+ x64 / Linux x64 | — | dział IT |
| Przeglądarka na stanowiskach | Chrome / Edge / Firefox (aktualne) | — | stanowiska |

#### 5.3.2 Biblioteki programu (npm)

Jedyna zależność bezpośrednia: **`pg` 8.23.1** (sterownik PostgreSQL), ładowany tylko w trybie PostgreSQL.
Pakiety pomocnicze `pg`: `pg-pool` 3.14.0, `pg-protocol` 1.16.1, `pg-types` 2.2.0, `pg-connection-string` 2.14.1,
`pg-int8` 1.0.1, `pg-cloudflare` 1.4.1, `pgpass` 1.0.5, `postgres-array` 2.0.0, `postgres-bytea` 1.0.1,
`postgres-date` 1.0.7, `postgres-interval` 1.2.0, `split2` 4.2.0, `xtend` 4.0.2. Wszystkie na licencji MIT lub ISC,
wersje zamrożone w `package-lock.json`.

Do programu dołączony jest dekoder kodów QR **jsQR 1.4.0** (Apache-2.0, `app/vendor/jsQR.LICENSE`).
Fonty i ikony są osadzone w pliku programu. Program nie pobiera niczego z internetu.

Narzędzia tylko do budowy i testów (nie instalowane u klienta): Playwright / Chromium, Inno Setup 6.4, Wine (budowa
instalatora na Linuksie).

#### 5.3.3 Baza danych — tabele

| Tabela | Zawartość |
|---|---|
| `meta` | wersja programu, schemat, znacznik epoki numeracji, ustawienia 2FA kont |
| `state` | nagłówek stanu: rewizja, wersja schematu, suma kontrolna SHA-256 |
| `rows` | dane biznesowe wierszami (kolekcje: operacje, księga, kontrahenci, produkty, magazyny, flota, użytkownicy, audyt, plany, ważenia…) z sumą kontrolną każdego wiersza |
| `journal` | dziennik każdej zmiany: kto, kiedy, polecenie, rewizje, łańcuch skrótów SHA-256 |
| `accounts` | skróty haseł (scrypt), blokady, wymuszenie zmiany hasła |
| `sessions` | sesje (skrót tokenu, IP, przeglądarka, wygaśnięcie) |
| `tokens` | jednorazowe linki (zaproszenie, reset, potwierdzenie), tylko skróty |
| `login_log` | historia logowań (udane / nieudane, IP) |
| `outbox` | kolejka wysyłki e-maili z ponowieniami |

Schemat SQLite i PostgreSQL ma jedno źródło (`server/db/schema.mjs`), co gwarantuje zgodność obu trybów.
Pliki skanów leżą na dysku: `C:\ProgramData\ResInvestERP\skany\SKANY <MIESIĄC> <ROK>\`.

#### 5.3.4 Usługi zewnętrzne (opcjonalne)

| Usługa | Do czego | Bez niej |
|---|---|---|
| Serwer poczty firmy (SMTP) lub Resend | zaproszenia, reset hasła, powiadomienia, wysyłka raportów | e-maile zapisują się jako pliki `.eml` w `mail-outbox`; konta zakłada administrator z hasłem tymczasowym |
| Miernik wagi RHEWA 82c, kamery IP | moduł wagi | wpis masy ręcznie (uprawnienie `weigh.manual`) |
| Udział sieciowy | druga kopia bazy i skanów | kopie tylko na dysku serwera (niezalecane) |

### 5.4 Procedury wdrażania i utrzymania

#### 5.4.1 Wdrożenie (pierwsza instalacja)

| Krok | Kto | Wynik |
|---|---|---|
| 1. Przygotowanie maszyny, DNS, kopii maszyny wirtualnej | IT | serwer zgodny z rozdz. 2 |
| 2. Udział na drugą kopię, decyzja o koncie usługi (5.2.5) i kluczu kopii | IT | kopia poza serwerem możliwa |
| 3. Instalacja programu z PostgreSQL 17 (5.2.2), HTTPS (5.2.4), test restartu maszyny (5.2.5) | IT + autor | program dostępny pod adresem firmowym |
| 4. Poczta, udział kopii (`BACKUP_COPY_TO`), zapora, VPN | IT | wysyłka testowa OK, kopia na udziale |
| 5. Konfiguracja programu: magazyny, produkty, kontrahenci, flota, konta i role | administrator programu | dane podstawowe |
| 6. Bilans otwarcia (stany początkowe magazynów) | kierownicy | stany zgodne z ewidencją |
| 7. **Pilotaż** na jednym magazynie (2–4 tygodnie), równolegle z dotychczasową ewidencją | magazyn + autor | lista uwag, poprawki |
| 8. Kontrola: `--check`, test odtworzenia kopii, przegląd uprawnień | IT | protokół odbioru |
| 9. Wdrożenie pozostałych magazynów, szkolenie użytkowników | autor + kierownicy | praca produkcyjna |

#### 5.4.2 Utrzymanie bieżące

Jak w rozdziale 4. Minimum: codzienne sprawdzenie, że kopia z 2:00 istnieje i trafiła na udział, cotygodniowa
kontrola `--check`, kwartalny test odtworzenia, aktualizacje systemu i PostgreSQL według polityki IT.

#### 5.4.3 Aktualizacja programu

1. Ogłoś krótką przerwę (kilka minut). Użytkownicy zapisują pracę.
2. Uruchom nowy instalator jako administrator. Zatrzymuje on usługę, robi kopię `przed-aktualizacja-<wersja>`
   (gdy kopia się nie uda, pyta, czy przerwać), podmienia pliki programu, a danych w `ProgramData` nie rusza.
3. Serwer przy starcie sam dostosowuje strukturę danych (migracja schematu), a wpis trafia do dziennika.
4. Kontrola: `ResInvestERP-Kontrola.cmd` oraz logowanie i podgląd ostatnich dokumentów.
5. Instalator blokuje instalację starszej wersji na nowszą bazę. Wersja 1.0.0 rozpoznaje bazy z dawnej numeracji 3.x.

Wycofanie aktualizacji: instalacja poprzedniego instalatora i odtworzenie kopii `przed-aktualizacja-…`
(`--restore`, `docs/AKTUALIZACJE.md`). Dla PostgreSQL: `tools/db-migrate.mjs rollback` (`docs/POSTGRESQL.md`).

#### 5.4.4 Odtworzenie po awarii

| Sytuacja | Postępowanie |
|---|---|
| Uszkodzenie danych / błąd użytkownika | menu Start → przywracanie kopii (`ResInvestERP-Przywroc.cmd`): zatrzymuje usługę, odtwarza kopię (także zaszyfrowaną), sprawdza dane i uruchamia serwer |
| Utrata serwera | nowa maszyna → instalator (z PostgreSQL 17) → `BACKUP_KEY` do `server.env`, jeśli kopie były szyfrowane → odtworzenie najnowszej kopii z udziału → kopiowanie `skany` z `backups\skany` → `--check` |
| Utrata PostgreSQL | odtworzenie `pg_dump` albo kopii programu (`.sqlite`) poleceniem `--restore` do nowej bazy |
| Zapomniane hasło administratora | `ResInvestERP-ResetHasla.cmd` na serwerze (wymaga dostępu do konsoli serwera) |

Docelowe parametry przy codziennej kopii: utrata danych (RPO) do 24 h. Dzięki kopii maszyny wirtualnej lub replikacji
PostgreSQL można to skrócić. Czas odtworzenia (RTO) to ok. 1–2 h przy przygotowanej procedurze.

---

## 6. Ograniczenia i rekomendacje

| # | Stan obecny | Rekomendacja |
|---|---|---|
| 1 | Instalator i usługi sprawdzono w środowisku Wine (Linux), a nie na docelowym Windows Server; PostgreSQL 17 wymagał tam zmienionej kopii testowej | test odbiorczy na maszynie docelowej przed wdrożeniem (`installer/test-windows`), w tym restart bez logowania |
| 2 | Domyślnie HTTP na porcie 8080 | włączyć HTTPS jednym poleceniem lub certyfikatem firmowym (5.2.4) i dostęp z zewnątrz tylko przez VPN |
| 3 | Brak logowania SSO (Microsoft 365 / Google); 2FA jest dostępne, ale nieobowiązkowe | wymagać 2FA od administratorów regulaminem; SSO w kolejnych wersjach |
| 4 | Baza i kopie na dysku serwera nie są szyfrowane przez program (kopie na udziale mogą być) | BitLocker / szyfrowanie woluminu |
| 5 | Jedna instancja serwera (brak klastra / wysokiej dostępności) | kopia maszyny wirtualnej, replikacja PostgreSQL; wydajność wystarcza dla ok. 40 jednoczesnych stanowisk |
| 6 | Brak niezależnego testu penetracyjnego | test zewnętrzny przed udostępnieniem poza siecią firmy |
| 7 | Usługa nie korzysta z VPN zalogowanego użytkownika, więc udział dostępny tylko przez taki VPN nie dostanie kopii | stałe połączenie VPN serwera albo konto usługi z dostępem do udziału (5.2.5) |
| 8 | Program nie był jeszcze używany produkcyjnie | pilotaż na jednym magazynie (5.4.1, krok 7) |

Kontakt w sprawach technicznych programu: Mateusz Roesner (autor programu).
