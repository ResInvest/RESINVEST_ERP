# ResInvest ERP — prezentacja programu

## Co to jest

**ResInvest ERP** to firmowy system magazynowo-handlowy dla obrotu biomasą drzewną. Obejmuje:

- zakup drewna;
- produkcję zrębki;
- sprzedaż, przesunięcia między magazynami i transport (samochodowy i kolejowy);
- zgodność z unijnym rozporządzeniem o wylesianiu (**EUDR**);
- wystawianie dokumentów handlowych na papierze firmowym.

Jeden program zastępuje arkusze, papierowe kwity i ręczne zestawienia. Wszystkie magazyny pracują na jednym, wspólnym źródle danych.

## Jak działa

- **Serwer firmy** — program instalowany na serwerze w firmie (instalator Windows). Dane są w centralnej bazie **PostgreSQL**.
- **Stanowiska** — pracownicy otwierają program w przeglądarce na komputerze, w telefonie albo w aplikacji Android. Na stanowiskach nic się nie instaluje.
- **Trzy języki** — program działa w języku **polskim**, **czeskim** i **angielskim**. Każdy użytkownik wybiera swój język.
- **Praca bez sieci** — możliwa na jednym stanowisku (tryb lokalny). Jest też wersja demonstracyjna do szkoleń.
- **Wielu użytkowników naraz** — zmiany widać od razu u wszystkich. Każdy pracownik widzi tylko swoje magazyny i ma uprawnienia według roli: Administrator, Kierownik, Magazynier, Obserwator, Audytor.

## Najważniejsze funkcje

| Obszar | Co daje |
|---|---|
| **Operacje magazynowe** | przyjęcia (PZ), produkcja zrębki (RW / PW, kwit produkcji dnia), sprzedaż (WZ), przesunięcia MM, transport własny / obcy / kolejowy, koszty dodatkowe; korekty i anulowanie z pełną historią |
| **Stany i rozliczenia** | stany w m³, MP i tonach z przelicznikami, inwentaryzacja, zamknięcie okresu, bilans otwarcia, wynik na operacji (zakup, produkcja, sprzedaż) |
| **Planowanie i raporty** | planer zakupów, pulpit, raporty dzienne / miesięczne / roczne w PDF i Excel, rejestry dokumentów, wyszukiwanie i filtry |
| **Plac i kolej** | plan pryzm na placu, terminarz pociągów, symulacja i realizacja załadunku, panel operatora ładowarki (telefon) |
| **EUDR — drewno surowe** | rejestr partii z pochodzeniem i GPS, dokumentacja, należyta staranność w 3 etapach, rejestr DDS i połączenie z systemem TRACES Komisji Europejskiej (test i produkcja), audyt wewnętrzny, szkolenia pracowników |
| **Generator dokumentów** | zamówienia zakupu, zlecenia usług (transport, rąbanie, usługi leśne) oraz dokumenty WZ i PZ na papierze firmowym ResInvest — wydruk A4 albo PDF, szablony, statusy, realizacja z dostaw |
| **Dokumenty i skany** | zdjęcia i skany kwitów, faktur i dokumentów przy operacjach, zapis w folderze serwera z kopią |
| **Komunikacja** | powiadomienia e-mail, zaproszenia nowych pracowników, reset hasła |

## Bezpieczeństwo i kontrola

- **Dziennik zmian** — każda zmiana jest zapisana (kto, kiedy, co przed i po). Dziennika nie da się usunąć; zabezpiecza go łańcuch sum kontrolnych.
- **Kopie zapasowe** — codziennie i przed aktualizacją, z dodatkową kopią na dysk firmowy. Program pozwala odtworzyć dane i sprawdzić ich spójność.
- **Dostęp** — role i uprawnienia według magazynów, hasła przechowywane w postaci zaszyfrowanej, wylogowanie po bezczynności.
- **Klucze i hasła usług zewnętrznych** (TRACES, poczta) są przechowywane wyłącznie na serwerze firmy.

## Korzyści dla firmy

1. **Jedno źródło prawdy** — stany, dokumenty i koszty we wszystkich magazynach na bieżąco.
2. **Mniej pracy ręcznej** — dokument powstaje raz i zasila stany, raporty, EUDR i wydruki.
3. **Zgodność z EUDR** — gotowość na obowiązki od **30.12.2026**: identyfikowalność partii, dokumentacja, DDS.
4. **Kontrola marż i kosztów** — wynik na operacji, transport i koszty dodatkowe w jednym miejscu.
5. **Profesjonalne dokumenty** — zamówienia, zlecenia, WZ i PZ na papierze firmowym w jednolitym wyglądzie.

## Stan prac i kolejne kroki

- **Gotowe** — moduły opisane powyżej; program sprawdzany automatycznie ponad 900 testami (logika, serwer, przeglądarka, telefon).
- **W realizacji: moduł Wagi i kwity wagowe**:
  - połączenie z miernikiem wagi najazdowej **RHEWA 82c**;
  - kamera odczytująca numery rejestracyjne pojazdów;
  - kamera pokazująca z góry materiał na naczepie;
  - kwit wagowy (ważenie wjazd / wyjazd, netto) powiązany z przyjęciem lub wydaniem.
- **Do wdrożenia**:
  1. instalacja na serwerze firmy z PostgreSQL i certyfikatem HTTPS;
  2. konfiguracja poczty;
  3. import danych i szkolenie pracowników;
  4. konto w systemie EUDR (TRACES) — najpierw testowe, potem produkcyjne.
- **Do decyzji** — wprowadzanie danych głosem (pilotaż na 2–3 stanowiskach).
