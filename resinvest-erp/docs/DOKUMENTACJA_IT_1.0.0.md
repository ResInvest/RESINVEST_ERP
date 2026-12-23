# ResInvest ERP 1.0.0 — dokumentacja techniczna dla działu IT

Odpowiedź na dokument „Wymagania dotyczące aplikacji i infrastruktury serwerowej”.
Stan na 23.12.2026, wersja programu **1.0.0**. Autor: Mateusz Roesner.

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
| Serwer | **Node.js 22 LTS** (JavaScript, moduły ES), wbudowany moduł `node:http`; bez frameworka WWW |
| Baza danych | **PostgreSQL 14+** (tryb firmowy, zalecany 16 lub 17) albo **SQLite** wbudowany w Node.js (`node:sqlite`, tryb jednostanowiskowy / awaryjny) |
| Klient | jedna strona HTML5 + JavaScript (bez frameworka, bez zasobów pobieranych z internetu), działa w przeglądarce |
| Aplikacja mobilna | Android (WebView z tym samym programem), pobierana z serwera firmy |
| Instalator | Inno Setup (Windows x64), w zestawie środowisko Node.js z weryfikacją sumy SHA-256 |
| Testy | `node:test` (testy jednostkowe i serwerowe), Playwright / Chromium (testy interfejsu) |

Zasada konstrukcji: jeden silnik reguł biznesowych (`app/src/engine.js` i moduły) działa i w serwerze, i w przeglądarce,
więc reguły (stany, uprawnienia, izolacja magazynów) są sprawdzane **na serwerze** przy każdej operacji.

### 1.3 Stan opracowania i testów

Program jest kompletny funkcjonalnie dla zakresu z punktu 1.1 i przeszedł testy automatyczne:

| Rodzaj testu | Wynik (16.12.2026) |
|---|---|
| Testy jednostkowe (silnik, reguły, raporty) | 270 zaliczonych, 0 błędów |
| Testy serwera (logowanie, sesje, poczta, kopie, aktualizacje, waga, EUDR) | 96 zaliczonych, 0 błędów |
| Testy interfejsu w przeglądarce (13 zestawów) | zaliczone; jeden zestaw nie wykonał się z powodu awarii przeglądarki testowej w środowisku budowania (ten sam objaw na poprzedniej wersji) |
| Test obciążeniowy | 40 stanowisk jednocześnie, 5319 żądań, **0 błędów**, spójność danych potwierdzona |
| Automatyczny test bezpieczeństwa | **64 / 64** kontroli zaliczonych |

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
| **Zalecany (instalator)** | **Windows Server 2019 / 2022 / 2025** albo Windows 10 / 11, **64-bit** | instalator `.exe` wymaga uprawnień administratora; środowisko Node.js jest w instalatorze |
| Możliwy (bez instalatora) | Linux x64, np. Ubuntu Server 22.04 / 24.04, Debian 12 | Node.js ≥ 22.13 z pakietów dystrybucji lub nodejs.org; uruchomienie ręczne (rozdz. 5.2.6). Na Linuksie program jest budowany i testowany |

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
| Silnik | **PostgreSQL 14 lub nowszy** (zalecany 16 / 17) | SQLite (wbudowany w Node.js, bez instalacji) |
| Położenie | ten sam serwer albo osobny serwer bazy w sieci | plik `C:\ProgramData\ResInvestERP\resinvest.sqlite` |
| Konto | osobne konto `resinvest_app` **bez uprawnień administratora**, baza `resinvest` | — |
| Kodowanie | UTF-8 | UTF-8 |
| Połączenie | TCP 5432, opcjonalnie TLS (`DB_SSL`, `DB_SSL_CA`) | plik lokalny, tryb WAL, `synchronous=FULL` |

Instalator ma stronę „Baza danych”: z jednorazowo podanym hasłem administratora PostgreSQL (`postgres`) zakłada konto
i bazę programu, przenosi dane z SQLite z kontrolą zgodności każdej tabeli i dopiero wtedy przełącza serwer na PostgreSQL.
Hasło administratora PostgreSQL **nie jest zapisywane**. Hasło konta programu trafia tylko do `server.env`.
Struktura tabel: rozdz. 5.3.3.

### 2.4 Architektura

Aplikacja **klient–serwer, internetowa** (przeglądarka ↔ serwer HTTP w sieci firmy). Szczegóły i schemat: rozdz. 5.1.

- Serwer: jeden proces Node.js (ResInvest ERP Serwer). Obsługuje API, sesje, kopie zapasowe i pocztę, serwuje program.
- Klient: program otwierany w przeglądarce pod adresem serwera, np. `http://serwer-erp:8080`.
- Powiadomienia na żywo: Server-Sent Events (to samo połączenie HTTP). Synchronizacja wysyła tylko zmiany od ostatniej rewizji.
- Dodatkowo istnieje tryb lokalny (offline) jednego stanowiska z danymi w przeglądarce. Służy do szkoleń i pokazów,
  **nie do pracy firmowej**.

### 2.5 Sieć, porty i protokoły

| Połączenie | Kierunek | Port / protokół | Wymagane |
|---|---|---|---|
| Przeglądarki i aplikacja Android → serwer programu | przychodzący | **TCP 8080**, HTTP (HTTPS po skonfigurowaniu certyfikatu) — port do zmiany w `config\server.config.json` | tak |
| Serwer programu → PostgreSQL | wewnętrzny | TCP 5432 | tak (tryb firmowy) |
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

Program działa w obu wariantach. Wymaga tylko maszyny z Windows lub Linux, Node.js 22 i PostgreSQL:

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
| Sesja | losowy token (≥ 256 bitów) w ciasteczku `HttpOnly`, `SameSite=Strict` (z HTTPS także `Secure`); w bazie tylko skrót tokenu; wygaśnięcie po 30 min bezczynności i maks. 12 h |
| CSRF | wymagany nagłówek aplikacji `X-RIW` i zgodność nagłówka `Origin` dla każdego zapisu |
| Linki e-mail | zaproszenie ważne 72 h, reset hasła 1 h, potwierdzenie adresu 48 h; jednorazowe, w bazie tylko skrót |
| Role | Administrator, Kierownik, Magazynier, Obserwator (odczyt), Audytor (odczyt i dziennik); uprawnienia szczegółowe (40 pozycji) do zmiany przez administratora |
| Izolacja magazynów | użytkownik widzi i zmienia tylko dane przypisanych magazynów. **Serwer** przycina dane przed wysłaniem i odrzuca operacje na cudzym magazynie |

Logowania przez Microsoft 365 / Google (SSO) ani drugiego składnika (2FA) **jeszcze nie ma** (rozdz. 6).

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
| Transmisja | HTTPS wbudowany w serwer (pliki certyfikatu PEM w `tls.cert` / `tls.key`) albo reverse proxy (IIS / nginx). **Bez certyfikatu serwer działa po HTTP**, co jest dopuszczalne tylko w zaufanej sieci LAN lub przez VPN |
| Połączenie z PostgreSQL | opcjonalnie TLS (`DB_SSL=require`, `DB_SSL_CA`) |
| Dane na dysku | program **sam nie szyfruje** bazy ani plików. Zalecane szyfrowanie woluminu (BitLocker / LUKS) i ograniczenie dostępu do `C:\ProgramData\ResInvestERP` do konta serwera i administratorów |
| Integralność | dziennik zmian z łańcuchem skrótów **SHA-256** i sumy kontrolne stanu; kontrola poleceniem `--check` (`ResInvestERP-Kontrola.cmd`) |
| Historia audytowa | nie ma polecenia usuwającego dziennik; dokumentów się nie usuwa (tylko anulowanie / korekta z powodem); import kopii zachowuje wcześniejszy audyt |
| Pliki od użytkowników | typ skanu rozpoznawany po zawartości (PDF, JPG, PNG, WEBP, HEIC, TIFF), limit 25 MB na plik i 80 skanów na dokument, nazwy plików nadaje serwer (brak path traversal) |
| Nagłówki HTTP | Content-Security-Policy bez zewnętrznych źródeł, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer` |

### 3.4 Testy bezpieczeństwa

Wykonano **wewnętrzny automatyczny test bezpieczeństwa** (`tools/pentest.mjs`, 64 kontrole, wszystkie zaliczone):
dostęp bez logowania, przejęcie konfiguracji, CSRF, izolacja magazynów (IDOR), eskalacja uprawnień, ochrona historii
audytowej, path traversal, wstrzyknięcia HTML / SQL, zbyt duże żądania, nagłówki, sesje po wylogowaniu, blokada haseł,
limit prób z IP, enumeracja kont. Test wykrył jedną lukę (import kopii kasował wcześniejszy audyt), którą poprawiono
w 1.0.0.

**Nie wykonano** testu penetracyjnego przez niezależną firmę ani skanowania infrastruktury docelowej. Zalecamy taki test
przed udostępnieniem programu spoza sieci firmy. Wyniki: `docs/TESTY_1.0.0.md`.

### 3.5 Luki i aktualizacje

- **Zależności:** program ma tylko jedną bibliotekę zewnętrzną, sterownik PostgreSQL `pg` z 13 pakietami pomocniczymi
  (licencje MIT / ISC). Reszta to moduły wbudowane w Node.js. Mała liczba zależności zmniejsza powierzchnię ataku.
  Kontrola: `npm audit` przy każdej budowie wersji.
- **Node.js:** instalator zawiera konkretną wersję Node.js 22 LTS (obecnie 22.22.2) sprawdzaną sumą SHA-256. Poprawki
  bezpieczeństwa Node.js wymagają zbudowania nowego instalatora (zmiana `NODE_VERSION`). Linia 22 LTS ma wsparcie
  bezpieczeństwa do kwietnia 2027, więc przed tym terminem trzeba przejść na Node.js 24 LTS.
- **PostgreSQL i system:** aktualizacje wydawane przez producentów instaluje dział IT według standardowej polityki firmy.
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
 │ ResInvest_ERP.html           │ ◀────────────────▶  │ ResInvest ERP Serwer (Node.js 22, 1 proces)   │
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
| `C:\Program Files\ResInvest ERP\` | program: `server\`, `app\`, `runtime\node.exe`, `node_modules\` (sterownik PostgreSQL), `config\server.config.json`, skrypty `.cmd` |
| `C:\ProgramData\ResInvestERP\` | **dane**: `server.env` (hasła i klucze), `resinvest.sqlite` (tryb SQLite), `skany\`, `backups\`, `logs\`, `mail-outbox\` |

Dane w `ProgramData` nie są usuwane przy aktualizacji ani deinstalacji.

### 5.2 Instalacja i konfiguracja

#### 5.2.1 Przygotowanie

1. Maszyna z Windows Server x64 (rozdz. 2.1–2.2), stały adres IP lub nazwa DNS (np. `erp.resinvest.local`).
2. **PostgreSQL 16 lub 17** (instalator EDB dla Windows) na tym samym serwerze albo osobnym. Zanotuj hasło konta `postgres`.
3. Dane serwera poczty (SMTP firmy: host, port, konto, hasło) albo klucz Resend.
4. Opcjonalnie: certyfikat TLS (PEM) dla nazwy serwera, udział sieciowy na kopie, adres miernika wagi.

#### 5.2.2 Instalator

Instalator: `ResInvestERP_SerwerFirma.exe` (edycja firmowa, ograniczenie do adresów `@resinvest.group`).
Inne edycje: `ResInvestERP_GoogleSerwer.exe`, `ResInvestERP_SerwerNoLimit.exe`. Wszystkie mają ten sam identyfikator,
więc aktualizują się w miejscu.

1. Uruchom instalator jako administrator i wybierz składnik **Serwer wielostanowiskowy**.
2. Zadania: „Zezwól na dostęp z sieci lokalnej” (reguła zapory dla TCP 8080) i opcjonalnie „Uruchamiaj serwer przy
   logowaniu do Windows” (zamiast tego zalecane jest zadanie harmonogramu, punkt 5.2.5).
3. Strona **Baza danych PostgreSQL**: serwer `127.0.0.1` lub adres serwera bazy, port `5432`, baza `resinvest`,
   konto `resinvest_app`. Hasło konta pozostaw puste, a instalator wygeneruje silne hasło. Podaj login i hasło
   administratora PostgreSQL (używane jednorazowo, nie są zapisywane).
4. Strona **Poczta**: host, port, szyfrowanie (SSL 465 / STARTTLS 587), konto i hasło. Hasło zapisuje się tylko
   w `server.env`. Pocztę można też ustawić później w programie (Poczta → Konfiguracja poczty).
5. Po instalacji: otwórz `http://<serwer>:8080` i zaloguj się kontem startowym administratora
   (`magazyn@resinvest.group`, hasło startowe z instalacji). Program wymusi zmianę hasła.

#### 5.2.3 Pliki konfiguracyjne

| Plik | Zawartość |
|---|---|
| `C:\Program Files\ResInvest ERP\config\server.config.json` | port (`8080`), adres nasłuchu (`0.0.0.0` = sieć, `127.0.0.1` = tylko lokalnie), sesje (30 min / 12 h), blokady, godzina kopii (2:00) i czas przechowywania (30 dni), ścieżki certyfikatu TLS |
| `C:\ProgramData\ResInvestERP\server.env` | `APP_URL`, `DB_DRIVER=postgres`, `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, `DB_PASSWORD`, `DB_SSL`, poczta (`SMTP_*` / `RESEND_*`, `EMAIL_FROM`), `BACKUP_COPY_TO`, `COMPANY_DOMAINS`, waga (`SCALE_*`), kamery (`CAMERA_*`) |

Pełna lista zmiennych z opisem: `.env.example`. Plik `server.env` należy chronić uprawnieniami NTFS
(tylko administratorzy i konto, z którego działa serwer).

#### 5.2.4 HTTPS

Wariant A, wbudowany: w `server.config.json` ustaw `"tls": { "cert": "C:\\...\\erp.crt", "key": "C:\\...\\erp.key" }`
(PEM, z łańcuchem pośrednim), ustaw `APP_URL=https://erp.resinvest.local:8080` i uruchom serwer ponownie.
Ciasteczko sesji dostaje wtedy flagę `Secure`.

Wariant B, reverse proxy: IIS (ARR) lub nginx na 443 z certyfikatem firmowym, przekazanie do `http://127.0.0.1:8080`.
W `server.config.json` ustaw `"host": "127.0.0.1"`. Proxy musi przekazywać nagłówki `Host` i `Origin` bez zmian
(kontrola CSRF) i nie może buforować odpowiedzi `/api/events` (SSE).

#### 5.2.5 Uruchamianie serwera bez zalogowanego użytkownika (zalecane)

Instalator 1.0.0 uruchamia serwer skrótem przy logowaniu do Windows. Na serwerze bez stałej sesji użytkownika należy
utworzyć zadanie Harmonogramu zadań uruchamiane przy starcie systemu (wbudowane w Windows, bez dodatkowego
oprogramowania). Wiersz polecenia administratora:

```bat
schtasks /create /tn "ResInvest ERP Serwer" /sc onstart /ru SYSTEM /rl HIGHEST /f ^
  /tr "\"C:\Program Files\ResInvest ERP\runtime\node.exe\" --disable-warning=ExperimentalWarning \"C:\Program Files\ResInvest ERP\server\riw-server.mjs\" --data \"C:\ProgramData\ResInvestERP\""
```

W ustawieniach zadania warto włączyć „Uruchom ponownie w razie niepowodzenia” (np. co 1 min, 3 razy) i wyłączyć
„Zatrzymaj zadanie, jeśli działa dłużej niż”. Przy tym wariancie odznacz w instalatorze autostart przy logowaniu,
żeby nie uruchamiać dwóch procesów.

Zamiast konta SYSTEM można użyć osobnego konta usługi z prawem zapisu do `C:\ProgramData\ResInvestERP`
i do udziału kopii. Jest to bezpieczniejsze i wymagane, gdy kopie idą na udział sieciowy z uprawnieniami domenowymi.

Wariant ten jest zgodny z budową programu (te same parametry, co skrypt `ResInvestERP-Serwer.cmd`). Przed
uruchomieniem produkcyjnym trzeba go sprawdzić na serwerze docelowym (restart maszyny → program dostępny bez logowania).

#### 5.2.6 Linux (bez instalatora)

```bash
# Node.js 22 LTS, PostgreSQL 16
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
| Node.js (środowisko serwera) | 22 LTS (instalator: 22.22.2), minimum 22.13 | MIT | instalator programu |
| PostgreSQL | 14+ (zalecany 16 / 17) | PostgreSQL License | dział IT (instalator EDB lub usługa zarządzana) |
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
| `meta` | wersja programu, schemat, znacznik epoki numeracji |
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
| 2. Instalacja PostgreSQL, kopia `pg_dump` w harmonogramie | IT | baza gotowa |
| 3. Instalacja programu (5.2.2), HTTPS (5.2.4), uruchamianie przy starcie (5.2.5) | IT + autor | program dostępny pod adresem firmowym |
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
2. Uruchom nowy instalator jako administrator. Zatrzymuje on serwer, robi kopię `przed-aktualizacja-<wersja>`,
   podmienia pliki programu, a danych w `ProgramData` nie rusza.
3. Serwer przy starcie sam dostosowuje strukturę danych (migracja schematu), a wpis trafia do dziennika.
4. Kontrola: `ResInvestERP-Kontrola.cmd` oraz logowanie i podgląd ostatnich dokumentów.
5. Instalator blokuje instalację starszej wersji na nowszą bazę. Wersja 1.0.0 rozpoznaje bazy z dawnej numeracji 3.x.

Wycofanie aktualizacji: instalacja poprzedniego instalatora i odtworzenie kopii `przed-aktualizacja-…`
(`--restore`, `docs/AKTUALIZACJE.md`). Dla PostgreSQL: `tools/db-migrate.mjs rollback` (`docs/POSTGRESQL.md`).

#### 5.4.4 Odtworzenie po awarii

| Sytuacja | Postępowanie |
|---|---|
| Uszkodzenie danych / błąd użytkownika | zatrzymaj serwer → `node server\riw-server.mjs --data … --restore <plik kopii>` → `--check` → start |
| Utrata serwera | nowa maszyna → PostgreSQL + instalator → odtworzenie najnowszej kopii z udziału → kopiowanie `skany` z `backups\skany` → `--check` |
| Utrata PostgreSQL | odtworzenie `pg_dump` albo kopii programu (`.sqlite`) poleceniem `--restore` do nowej bazy |
| Zapomniane hasło administratora | `ResInvestERP-ResetHasla.cmd` na serwerze (wymaga dostępu do konsoli serwera) |

Docelowe parametry przy codziennej kopii: utrata danych (RPO) do 24 h. Dzięki kopii maszyny wirtualnej lub replikacji
PostgreSQL można to skrócić. Czas odtworzenia (RTO) to ok. 1–2 h przy przygotowanej procedurze.

---

## 6. Ograniczenia i rekomendacje

| # | Stan obecny | Rekomendacja |
|---|---|---|
| 1 | Serwer nie jest natywną usługą Windows; instalator uruchamia go przy logowaniu | zadanie harmonogramu przy starcie (5.2.5); natywna usługa Windows w kolejnej wersji |
| 2 | Domyślnie HTTP na porcie 8080 | HTTPS z certyfikatem firmowym (5.2.4) i dostęp z zewnątrz tylko przez VPN |
| 3 | Brak logowania SSO (Microsoft 365 / Google) i 2FA | do rozważenia w kolejnych wersjach; do tego czasu polityka haseł i VPN |
| 4 | Program nie szyfruje danych na dysku | BitLocker / szyfrowanie woluminu, uprawnienia NTFS do `ProgramData\ResInvestERP` |
| 5 | Jedna instancja serwera (brak klastra / wysokiej dostępności) | kopia maszyny wirtualnej, replikacja PostgreSQL; wydajność wystarcza dla ok. 40 jednoczesnych stanowisk |
| 6 | Brak niezależnego testu penetracyjnego | test zewnętrzny przed udostępnieniem poza siecią firmy |
| 7 | Node.js 22 LTS: wsparcie bezpieczeństwa do 04.2027 | przejście na Node.js 24 LTS w 2027 r. (nowy instalator) |
| 8 | Program nie był jeszcze używany produkcyjnie | pilotaż na jednym magazynie (5.4.1, krok 7) |

Kontakt w sprawach technicznych programu: Mateusz Roesner (autor programu).
