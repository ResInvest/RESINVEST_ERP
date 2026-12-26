# Wprowadzanie danych głosem (dyktowanie) — analiza i propozycja

**Wniosek:** wprowadzanie danych głosem jest możliwe. Część działa już teraz, bez zmian w programie. Pełne
„dyktowanie operacji” (np. „zakup trzydzieści metrów drewna od Lander Agro po dwieście trzydzieści złotych”)
wymaga etapowego wdrożenia. Zawsze potrzebny jest ekran potwierdzenia przed zapisem.

## 1. Możliwe rozwiązania

| | A. Dyktowanie systemowe | B. Przycisk mikrofonu w programie | C. Własne rozpoznawanie mowy na serwerze firmy |
|---|---|---|---|
| Jak działa | Windows: **Win + H**; telefon: mikrofon na klawiaturze (Gboard, iPhone) — tekst wpada w każde pole programu | przycisk 🎤 przy polach; przeglądarka zamienia mowę na tekst (Web Speech API, język `pl-PL`) | nagranie trafia do serwera ResInvest; model rozpoznawania mowy (np. otwarty model Whisper) działa na serwerze w firmie |
| Zmiany w programie | **żadne** — działa od razu | średnie (przyciski, ustawienie, instrukcja) | duże (usługa na serwerze, model, kolejka) |
| Gdzie idzie dźwięk | do Microsoft / Google / Apple (usługa systemu) | Chrome → Google, Edge → Microsoft | **nie opuszcza firmy** |
| Przeglądarki | wszystkie | Chrome, Edge (Firefox — nie) | wszystkie |
| Wymagania | — | **HTTPS** na serwerze firmy (przeglądarka nie da dostępu do mikrofonu pod adresem `http://192.168…`) — serwer ma już ustawienie `tls.cert` / `tls.key` | serwer z wydajnym procesorem (najlepiej karta graficzna); 1–3 s na zdanie |
| Koszt | 0 | niski | średni (sprzęt, wdrożenie) |
| Prywatność danych firmy | jak usługa systemu | jak usługa przeglądarki | najlepsza |

## 2. Ograniczenia, które trzeba uwzględnić

- **Liczby i jednostki** są najczęstszym źródłem błędów („trzydzieści” / „trzynaście”, „MP” / „m³”). Program musi
  pokazać odczytane wartości i czekać na potwierdzenie. Nic nie może zapisać się automatycznie z samego głosu.
- **Nazwy kontrahentów** należy dopasowywać do kartoteki (np. „lander” → „Lander Agro”). Gdy jest kilka możliwości, program pyta.
- **Hałas na placu** (ładowarka, rębak) obniża skuteczność. Pomaga mikrofon w słuchawkach albo zestawie słuchawkowym.
- **Dane osobowe w nagraniach** (rozwiązania A i B wysyłają dźwięk do dostawcy usługi) trzeba uwzględnić w polityce ochrony danych firmy.

## 3. Proponowane wdrożenie etapami

1. **Od razu, bez programowania:** instrukcja dla pracowników.
   - Na komputerze: kliknij pole (np. „Uwagi”) i naciśnij **Win + H**.
   - Na telefonie: ikona mikrofonu na klawiaturze.
   - Sprawdza się przy uwagach, opisach i warunkach zamówień.
2. **Pilotaż przycisku 🎤** (rozwiązanie B):
   - zakres: pola tekstowe formularza operacji i zamówień;
   - włączany przez administratora i domyślnie wyłączony;
   - z informacją, dokąd trafia dźwięk;
   - warunek: HTTPS na serwerze firmy;
   - w trybie bez serwera tylko tam, gdzie przeglądarka zezwoli na mikrofon.
3. **Dyktowanie całej operacji lub zamówienia:**
   - zdanie jest rozkładane na pola: rodzaj, ilość, jednostka, produkt, kontrahent, cena, magazyn, data;
   - wykorzystuje kartoteki programu;
   - ekran „Sprawdź i zatwierdź” pokazuje wypełniony formularz;
   - dziennik zmian odnotowuje, że dane wprowadzono głosem.
4. **Opcjonalnie rozpoznawanie mowy na serwerze firmy** (rozwiązanie C), gdy firma nie chce wysyłać dźwięku do usług zewnętrznych.

## 4. Rekomendacja

- **Od razu**: etap 1.
- **Do pilotażu**: etap 2 na 2–3 stanowiskach. Najpierw trzeba włączyć HTTPS na serwerze firmy — certyfikat od informatyków.
- **Decyzja o etapach 3 i 4**: po pilotażu, na podstawie skuteczności w hałasie i liczby poprawek.
