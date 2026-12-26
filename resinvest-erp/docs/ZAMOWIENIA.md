# ResInvest ERP 3.17 — Generator dokumentów: zamówienia, zlecenia, WZ i PZ (papier firmowy)

Menu **Generator dokumentów**. Moduł służy do wystawiania dokumentów do zakupów i usług, które firma zleca:

- **zamówienia zakupu** (ZAM) — drewno, zrębka, biomasa;
- **zlecenia usług** (ZLC) — transport, rąbanie, usługi leśne, załadunek i inne, według własnych szablonów.

Dokument drukuje się na **papierze firmowym** (A4, z logo) albo zapisuje jako PDF.

## Co można zrobić

| Czynność | Gdzie |
|---|---|
| Nowe zamówienie / zlecenie (z szablonu albo bez) | **Nowe zamówienie / zlecenie** |
| Zamówienie na podstawie dokumentu zakupu (powtórzenie dostawy) albo planu zakupów dnia | **Z dokumentu / planu** |
| Kopia istniejącego dokumentu | karta dokumentu → **Kopiuj** |
| Własne szablony (np. „Zlecenie załadunku wagonów”) | **Szablony** → **Nowy szablon** (szablon wbudowany: **Kopiuj**) |
| Dane firmy, logo, kolor, stopka, osoba podpisująca | **Papier firmowy** (administrator) |
| Wydruk A4 na papierze firmowym / „Zapisz jako PDF” | karta dokumentu → **Drukuj na papierze firmowym** |
| PDF programu (bez logo — np. do archiwum) | karta dokumentu → **PDF** |
| Pusty formularz zamówienia / zlecenia do wypełnienia ręcznie, czysty papier firmowy | przyciski nad rejestrem |
| Realizacja: które dostawy (PZ) już przyszły | karta dokumentu → **Dokument zakupu** |
| Rejestr do Excela | **Excel** |

## Papier firmowy i układy dokumentów

- **Papier firmowy ResInvest Commodities PL S.A.** jest domyślny:
  - nagłówek obrazkowy na całą szerokość strony (`app/assets/letterhead/resinvest-naglowek.jpg`);
  - stopka: siedziba, adres do korespondencji, NIP, REGON, KRS, sąd rejestrowy, kapitał zakładowy, strona www;
  - dane i plik pochodzą z szablonu Word spółki i są zapisane w `config/app.config.json` → `letterhead`;
  - nagłówek i stopka drukują się na każdej stronie;
  - administrator może je zmienić w programie (**Papier firmowy**), łącznie z wymianą obrazu nagłówka.
- **Układy wydruku** (wybierane w dokumencie i w szablonie):

| Układ | Wzór | Pola |
|---|---|---|
| **Zamówienie** (domyślny dla ZAM) | „Zamówienie — DRENO” | tabela „pole — wartość”: przedmiot zamówienia, zamawiający, sprzedający, czas obowiązywania, miejsce i warunki odbioru, ilość (z tolerancją, np. +/-10%), jednostka, surowiec i pomiar, termin płatności, cena za jednostkę netto, szacunkowa wartość netto, metoda płatności, osoba prowadząca, uwagi (punkty); szkic drukuje się jako „ZAMÓWIENIE — PROJEKT” ze znakiem wodnym |
| **Zlecenie** (domyślny dla ZLC) | „Zlecenie — VASCO” | sekcje w ramkach: zleceniobiorca / zleceniodawca, krótki opis usługi, cena netto (np. „Zabrze - Chorzów: 900zł/fracht”), płatność, dokładny opis usługi, rodzaj towaru, punkt wyjściowy i wejściowy, terminy załadunku, osoby prowadzące po obu stronach, miejsce i data, podpisy |
| **Tabela pozycji z VAT** | — | wiele pozycji z VAT, sumy według stawek, kwota słownie |

- **WZ i PZ** (przycisk **Dokument WZ / PZ**):
  - dokumenty przyjęcia i wydania z ewidencji magazynowej, drukowane na papierze firmowym;
  - zawartość: numer, daty, magazyn, dostawca / odbiorca, towar, ilość, masa, opcjonalnie ceny, kursy transportu, uwagi, podpisy;
  - nowy dokument WZ / PZ powstaje z operacji w programie (**Nowa operacja**) — ruch magazynowy i numer nadaje ewidencja, więc nie ma drugiego wpisywania ani rozbieżności stanów.

## Zasady

- **Kontrahent**:
  - wybiera się go z kartoteki;
  - nowego można wpisać w dokumencie;
  - zaznaczenie „Dopisz do kartoteki kontrahentów” dopisuje go do kartoteki w tej samej zmianie danych (wymaga uprawnienia do edycji kartotek);
  - program sprawdza NIP (suma kontrolna) i nie dopuszcza duplikatów.
- **Pozycje**:
  - mają ilość, jednostkę, cenę netto i stawkę VAT (23, 8, 5, 0 %, zw., np.);
  - VAT jest liczony od sumy netto w każdej stawce;
  - kwota brutto jest drukowana także słownie.
- **Numeracja**: `ZAM/001/12/2026` i `ZLC/001/12/2026`, osobno dla rodzaju i miesiąca.
- **Statusy**:
  - kolejność: Szkic → Wystawione → Wysłane do kontrahenta → Potwierdzone → W realizacji → Zrealizowane;
  - „W realizacji” i „Zrealizowane” program ustawia sam z powiązanych dokumentów zakupu.
- **Zmiana po wysłaniu** wymaga podania powodu. Tworzy nową wersję dokumentu (na wydruku: „wersja 2”).
- **Usuwanie i anulowanie**: usuwa się tylko szkic. Wystawiony dokument się anuluje, z powodem — numer nie wraca do puli.
- **Stan magazynu**: zamówienie go nie zmienia. Ruch powstaje dopiero z dokumentu zakupu (PZ). Jeden dokument zakupu może być powiązany tylko z jednym zamówieniem.
- **Historia**: każda zmiana ma wpis w dzienniku zmian programu.

## Uprawnienia

- `orders.edit` („Zamówienia i zlecenia — wystawianie…”): domyślnie Kierownik i Administrator. Inne role mogą je dostać w **Role i uprawnienia**.
- Przeglądanie, wydruk i puste formularze: każdy z dostępem do raportów (`report.view`).
- Papier firmowy: tylko Administrator (`settings.edit`).
- Pracownik magazynu widzi dokumenty swoich magazynów.

## Technicznie

- **Silnik**: `app/src/orders.js` (`R.Orders`). Komendy: `order.save`, `order.status`, `order.link`, `order.from`, `order.template`, `letterhead.save`.
- **Dane**: kolekcja `orders` (wiersze bazy SQLite / PostgreSQL). Papier firmowy jest w `config.letterhead`, a szablony własne w `config.orderTemplates`.
- **Logo**: zapisywane w konfiguracji jako obraz PNG / JPG / WEBP, najwyżej 400 kB.
- **Ekrany i wydruk**: `app/src/orders-view.js`. Wydruk to dokument HTML A4 (`@page size:A4`) wysyłany do okna drukowania przeglądarki. W aplikacji na telefon używane jest drukowanie systemu Android.
- **Testy**: `tests/orders317.test.mjs` (silnik), `tests/orders-server317.test.mjs` (baza serwera), `tests/e2e317orders.cjs` (przeglądarka).
