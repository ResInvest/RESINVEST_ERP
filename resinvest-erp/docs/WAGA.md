# ResInvest ERP 3.18 — Waga i kwity wagowe

Menu **Waga i kwity wagowe**. Moduł obsługuje wagę najazdową:

- odczyt masy z miernika **RHEWA 82c** (82comfort, w tym 82c-2);
- kamerę **numerów rejestracyjnych** (ANPR / LPR);
- kamerę **ładunku** — widok z góry na naczepę;
- **kwity wagowe**: pierwsze i drugie ważenie, brutto, tara, netto;
- dokument **PZ / WZ** z kwitu z tonażem z wagi.

## Stanowisko wagowe — jak się waży

| Krok | Co robi operator | Co robi program |
|---|---|---|
| 1. Wjazd | Pojazd wjeżdża na wagę | Pokazuje masę na żywo i stan: **Masa stabilna** (zielony), **Waga w ruchu** (pomarańczowy), **Brak połączenia** (czerwony) |
| 2. Numer | Sprawdza numer rejestracyjny | Kamera numerów wpisuje odczytany numer; operator może go poprawić |
| 3. Dane | Wybiera kierunek, kontrahenta i towar | Dla pojazdu na placu przełącza się sam na **drugie ważenie** |
| 4. Ważenie | Klika **Pierwsze ważenie** | Bierze masę z miernika, robi zdjęcia z obu kamer, otwiera kwit `KW/0001/12/2026` |
| 5. Rozładunek / załadunek | — | Pojazd jest na liście **Pojazdy na placu** |
| 6. Wyjazd | Klika pojazd na liście, potem **Drugie ważenie — zamknij kwit** | Liczy brutto (większa masa), tarę i netto; może zapamiętać tarę pojazdu |
| 7. Dokument | W karcie kwitu klika **Utwórz PZ z kwitu** (albo WZ) | Otwiera formularz operacji z dostawcą / odbiorcą, towarem i tonażem z wagi; po zatwierdzeniu wiąże kwit z dokumentem |

Kierunki:

- **Przyjęcie**: wjazd z ładunkiem, wyjazd pusty;
- **Wydanie**: wjazd pusty, wyjazd z ładunkiem.

Jeśli drugie ważenie nie pasuje do kierunku, program pyta o potwierdzenie.

**Ważenie z tarą z pamięci**:

- dla pojazdu z zapamiętaną tarą wystarczy jedno ważenie;
- kwit zamyka się od razu;
- tarę zapisuje drugie ważenie (zaznaczone „Zapamiętaj tarę pojazdu”) albo kierownik w oknie **Wagi i tary**.

**Kwit wagowy** drukuje się na papierze firmowym (**Drukuj kwit**). Zawiera:

- dane wagi i pojazdu, kierowcę, przewoźnika, kontrahenta, towar;
- oba ważenia ze źródłem (waga, wpis ręczny, tara z pamięci, symulator) i numerem wydruku miernika;
- brutto, tarę i netto;
- zdjęcia z kamer;
- miejsca na podpisy ważącego i kierowcy.

## Zasady bezpieczeństwa danych

- **Masa z wagi pochodzi wyłącznie z serwera** (łącznik miernika):
  - przeglądarka nie może podać „masy z wagi”;
  - polecenie ważenia z pominięciem ekranu wagi serwer odrzuca.
- Ważenie przyjmuje tylko masę:
  - **stabilną** (spoczynek wagi);
  - **świeżą** (domyślnie do 15 s; dla kwitu miernika do 2 min).
- Ten sam wydruk miernika nie może posłużyć do dwóch ważeń. Sprawdzany jest numer wydruku albo numer pamięci legalizacyjnej.
- Waga poniżej 500 kg jest traktowana jako pusta (brak pojazdu).
- **Wpis ręczny masy**:
  - wymaga uprawnienia `weigh.manual`;
  - wymaga powodu (np. awaria miernika);
  - jest oznaczony na kwicie, w rejestrze (znak **R**) i w dzienniku zmian.
- **Kwitów się nie usuwa**:
  - błędny kwit anuluje się z powodem;
  - kwitu powiązanego z dokumentem nie można anulować przed odłączeniem dokumentu.
- Masy na kwicie nie można zmienić. Zmienić można tylko dane opisowe: pojazd, kontrahenta, towar, uwagi.
- Kwit **nie zmienia stanu magazynu**. Stan zmienia dopiero dokument PZ / WZ.
- Każda zmiana ma wpis w dzienniku zmian programu.
- **Hasła kamer i tokeny** są wyłącznie w `server.env` serwera:
  - nie trafiają do przeglądarki ani do bazy;
  - podgląd kamer idzie przez serwer.

## Uprawnienia

| Uprawnienie | Domyślnie | Zakres |
|---|---|---|
| `weigh.run` — „Waga — ważenie pojazdów i kwity wagowe” | Magazynier, Kierownik, Administrator | ważenie, kwity, dokument z kwitu, powiązanie, anulowanie |
| `weigh.manual` — „Waga — wpis ręczny masy, konfiguracja wag i tar” | Kierownik, Administrator | wpis ręczny masy, wagi i tary, diagnostyka miernika |

Pracownik widzi kwity tylko swoich magazynów.

## Podłączenie miernika RHEWA 82c

Według instrukcji miernik RHEWA 82c (82comfort) ma:

- **dwa interfejsy RS-232**:
  - prędkość 600–38 400 bodów;
  - 7 albo 8 bitów danych;
  - parzystość: brak / parzysta / nieparzysta;
  - 1 albo 2 bity stopu;
  - sterowanie przepływem: sprzętowe / brak / Xon-Xoff;
- opcjonalną **kartę Ethernet** (tylko na interfejsie 1), z adresem IP i portem ustawianym w menu.

Miernik wysyła **kwit (wydruk)** albo **blok danych ustawiony przez serwis RHEWA**:

- kwit wysyła po naciśnięciu „drukuj” albo na zapytanie;
- przy każdym wydruku zapisuje wpis w pamięci legalizacyjnej.

> **Do uzgodnienia z serwisem RHEWA:**
>
> - Publiczna instrukcja nie opisuje protokołu zapytanie–odpowiedź.
> - Przed uruchomieniem trzeba z serwisantem ustalić, który interfejs i w jakim formacie wysyła dane do komputera. Kontakt: RHEWA-WAAGENFABRIK, tel. +49 2104 14020, albo lokalny partner serwisowy.
> - Program czyta trzy rodzaje danych: kwit miernika, telegram ciągły i dowolny format opisany wyrażeniem regularnym.
> - Okno **Diagnostyka miernika** pokazuje ostatnie telegramy. Dzięki temu format ustawia się na miejscu, razem z serwisantem.

### Sposoby połączenia (server.env)

Ustawienia wpisuje się w `C:\ProgramData\ResInvestERP\server.env` serwera. Po zmianie trzeba ponownie uruchomić serwer. Wzór kluczy jest w `config\.env.example`.

| Sposób | Kiedy | Ustawienia |
|---|---|---|
| **Karta Ethernet miernika** albo konwerter RS-232 → Ethernet (serwer portów szeregowych) | zalecany: miernik w sieci firmy | `SCALE_MODE=tcp`, `SCALE_HOST=192.168.x.x`, `SCALE_PORT=4001` (port z menu miernika / konwertera) |
| **Port COM serwera** | serwer stoi przy wadze, kabel RS-232 (lub przejściówka USB–RS-232) | `SCALE_MODE=serial`, `SCALE_SERIAL=COM3`, `SCALE_BAUD=9600`, `SCALE_PARITY=none`, `SCALE_DATA_BITS=8`, `SCALE_STOP_BITS=1` — tak jak w menu interfejsu miernika |
| **Łącznik przy wadze** | miernik podłączony do komputera w budce wagowej, serwer gdzie indziej | na serwerze `SCALE_MODE=bridge` i `SCALE_TOKEN=<długi losowy ciąg>`; na komputerze przy wadze — program łącznika (niżej) |
| **Symulator** | szkolenie, pokaz | `SCALE_MODE=sim` — odczyty oznaczone „symulator”, kwit z napisem SYMULACJA |

Pozostałe ustawienia:

- `SCALE_FORMAT` — format danych:
  - `auto` (domyślnie);
  - `ticket` — kwit „Brutto / Tara / Netto”;
  - `line` — telegram ciągły, np. `ST,GS,+  39840 kg`;
  - `regex` — format serwisu.
- `SCALE_REGEX` — dla formatu `regex`. Wyrażenie z grupami nazwanymi:
  - `(?<value>…)` i `(?<unit>…)` — wymagane;
  - `(?<stable>…)` i `(?<no>…)` — opcjonalne.
  - Przykład: `^(?<stable>[SM])(?<no>\d{4});(?<value>[\d.]+);(?<unit>kg|t)$`.
- `SCALE_POLL` i `SCALE_POLL_MS` — zapytanie wysyłane cyklicznie do miernika, np. `hex:05` co 1000 ms (jeśli serwis ustawi odpowiedź na zapytanie).
- `SCALE_DIVISION` — działka legalizacyjna w kg (domyślnie 20). Program uznaje masę za stabilną, gdy nie zmienia się o więcej niż działkę przez `SCALE_STABLE_MS` (domyślnie 1500 ms). Dotyczy telegramów bez znacznika spoczynku. Kwit miernika jest zawsze w spoczynku.
- `SCALE_MAX_AGE_S` — jak długo wolno użyć odczytu (domyślnie 15 s; dla `ticket` 120 s).
- `SCALE_ID` — która waga w programie (domyślnie `S1`). Wagi nazywa i przypisuje do magazynu kierownik w oknie **Wagi i tary**.
- `SCALE_DEVICE` — opis urządzenia na kwicie (domyślnie „RHEWA 82c”).

### Łącznik przy wadze (komputer w budce wagowej)

1. Na komputerze przy wadze zainstaluj ResInvest ERP (składnik serwera zawiera Node.js i program łącznika).
2. Utwórz plik `C:\ProgramData\ResInvestERP\scale-bridge.env`:

```
BRIDGE_SERVER=https://serwer-firmy:8443
SCALE_TOKEN=<ten sam co w server.env serwera>
SCALE_ID=S1
SCALE_SERIAL=COM1
SCALE_BAUD=9600
SCALE_PARITY=none
SCALE_DATA_BITS=8
SCALE_STOP_BITS=1
```

3. Uruchom **ResInvestERP-LacznikWagi.cmd** z folderu programu. Można go dodać do autostartu. (Komputer przy wadze; na serwerze połączenie z wagą obsługuje usługa.)

Jak działa łącznik:

- przesyła każdy telegram miernika na serwer;
- format odczytuje serwer, więc ustawia się go w jednym miejscu: `SCALE_FORMAT` w `server.env` serwera;
- przy braku sieci ponawia wysyłkę;
- przy certyfikacie z własnym podpisem trzeba dodać `BRIDGE_INSECURE=1`.

## Kamery

Program współpracuje z kamerami IP, które udostępniają **zdjęcie JPEG pod adresem HTTP**. Robi to większość kamer, np.:

- Hikvision: `http://<ip>/ISAPI/Streaming/channels/101/picture`;
- Dahua: `http://<ip>/cgi-bin/snapshot.cgi`.

| Kamera | Ustawienia w server.env |
|---|---|
| Numery rejestracyjne | `CAMERA_PLATE_URL`, `CAMERA_PLATE_USER`, `CAMERA_PLATE_PASS` |
| Ładunek z góry (naczepa) | `CAMERA_TOP_URL`, `CAMERA_TOP_USER`, `CAMERA_TOP_PASS` |

Działanie kamer:

- **Logowanie**: Basic albo Digest — wybierane samo według odpowiedzi kamery. Dla HTTPS z certyfikatem kamery z własnym podpisem: `CAMERA_…_TLS_INSECURE=1`.
- **Podgląd** na ekranie wagi odświeża się co ok. 1,5 s. Zdjęcie idzie przez serwer: jedno zdjęcie na sekundę dla wszystkich stanowisk.
- **Zdjęcia w chwili ważenia** (pierwszego i drugiego):
  - serwer zapisuje je w folderze skanów: `SKANY <MIESIĄC> <ROK>/WAGA_<numer>_<czas>_<ważenie>_<kamera>.jpg`;
  - tworzy kopię w `backups\skany` i w folderze firmy (`BACKUP_COPY_TO`);
  - dołącza zdjęcia do kwitu.
- Brak odpowiedzi kamery nie blokuje ważenia.
- **Odczyt numeru rejestracyjnego**:
  - kamera ANPR wysyła zdarzenie (HTTP POST) na adres `https://<serwer>/api/scale/anpr?token=<ANPR_TOKEN>` (ustawienie „HTTP listening / alarm server” w kamerze);
  - program czyta numer z XML / JSON (pola `licensePlate`, `plateNumber`, `PlateNumber`, `plate`);
  - numer z ostatnich 2 minut podpowiada się w polu numeru;
  - na kwicie zapisuje się, co odczytała kamera. Jeśli numer różni się od wpisanego, karta kwitu pokazuje ostrzeżenie.
  - `ANPR_TOKEN` (albo `SCALE_TOKEN`) musi być długim losowym ciągiem.

## Tryb bez serwera (jedno stanowisko, wersja demonstracyjna)

Przeglądarka nie ma dostępu do portu COM ani do kamer. Dostępne są:

- **symulator** (szkolenie; odczyty i kwity oznaczone „symulator” / SYMULACJA);
- **wpis ręczny** z powodem.

## Technicznie

- **Silnik**: `app/src/weigh.js` (`R.Weigh`).
  - Komendy: `weigh.first`, `weigh.second`, `weigh.edit`, `weigh.cancel`, `weigh.link`, `weigh.config`.
  - Odczyt telegramów: `parseReading`.
- **Dane**:
  - kolekcja `weighings` (wiersze bazy SQLite / PostgreSQL);
  - konfiguracja wag i tar w `config.weigh`.
- **Serwer**:
  - `server/scale/rhewa.mjs` — podział strumienia na telegramy, spoczynek;
  - `server/scale/connector.mjs` — TCP / port szeregowy / łącznik / symulator, bez dodatkowych bibliotek;
  - `server/scale/camera.mjs` — zdjęcia, Basic / Digest, zdarzenia ANPR;
  - `server/scale/routes.mjs` — trasy `/api/scale/*`.
- **Łącznik przy wadze**: `tools/scale-bridge.mjs`, skrót `ResInvestERP-LacznikWagi.cmd`.
- **Ekran**: `app/src/weigh-view.js`.
- **Testy**:
  - `tests/weigh318.test.mjs` — silnik, telegramy;
  - `tests/weigh-server318.test.mjs` — atrapa miernika TCP, atrapy kamer Digest / Basic, zdarzenie ANPR, pełne ważenie na serwerze;
  - `tests/e2e318weigh.cjs` — przeglądarka.
- **Testy z prawdziwym miernikiem i kamerami** trzeba wykonać na miejscu, po ustaleniu formatu danych z serwisem RHEWA. Program nie był sprawdzany z fizycznymi urządzeniami.
