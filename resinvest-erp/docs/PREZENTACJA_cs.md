# ResInvest ERP — prezentace programu

## Co to je

**ResInvest ERP** je firemní skladový a obchodní systém pro obchod s dřevní biomasou. Pokrývá:

- nákup dřeva;
- výrobu štěpky;
- prodej, převody mezi sklady a dopravu (silniční i železniční);
- soulad s nařízením EU o odlesňování (**EUDR**);
- vystavování obchodních dokladů na hlavičkovém papíře;
- vážení vozidel na mostové váze s kamerami a vážními lístky.

Jeden program nahrazuje tabulky, papírové lístky a ruční přehledy. Všechny sklady pracují s jedním společným zdrojem dat.

## Jak funguje

- **Firemní server** — program se instaluje na server ve firmě (instalátor pro Windows). Data jsou v centrální databázi **PostgreSQL**.
- **Pracoviště** — zaměstnanci otevírají program v prohlížeči na počítači, v telefonu nebo v aplikaci pro Android. Na pracovištích se nic neinstaluje.
- **Tři jazyky** — program funguje v **polštině**, **češtině** a **angličtině**. Každý uživatel si zvolí svůj jazyk.
- **Práce bez sítě** — možná na jednom pracovišti (lokální režim). K dispozici je také demonstrační verze pro školení.
- **Více uživatelů současně** — změny vidí všichni okamžitě. Každý zaměstnanec vidí jen své sklady a má oprávnění podle role: Administrátor, Vedoucí, Skladník, Pozorovatel, Auditor.

## Hlavní funkce

| Oblast | Přínos |
|---|---|
| **Skladové operace** | příjemky (PZ), výroba štěpky (RW / PW, denní výrobní lístek), prodej (WZ), převody MM, vlastní / cizí / železniční doprava, vedlejší náklady; opravy a storna s úplnou historií |
| **Stavy a vyúčtování** | stavy v m³, prostorových metrech (PRM) a tunách s přepočty, inventura, uzávěrka období, počáteční stav, výsledek operace (nákup, výroba, prodej) |
| **Plánování a reporty** | plánovač nákupů, nástěnka, denní / měsíční / roční reporty v PDF a Excelu, registry dokladů, vyhledávání a filtry |
| **Skládka a železnice** | plán hromad na skládce, harmonogram vlaků, simulace a realizace nakládky, panel obsluhy nakladače (telefon) |
| **EUDR — surové dřevo** | registr dávek s původem a GPS, dokumentace, náležitá péče ve 3 krocích, registr DDS a napojení na systém TRACES Evropské komise (test i produkce), interní audit, školení zaměstnanců |
| **Generátor dokumentů** | nákupní objednávky, zakázky na služby (doprava, štěpkování, lesnické služby) a doklady WZ a PZ na hlavičkovém papíře ResInvest — tisk A4 nebo PDF, šablony, stavy, plnění z dodávek |
| **Váha a vážní lístky** | údaj hmotnosti z vyhodnocovací jednotky mostové váhy **RHEWA 82c**, kamera registračních značek a kamera nákladu na návěsu (fotografie při každém vážení), vážní lístek (vjezd / výjezd, brutto, tára, netto), doklad PZ / WZ s tonáží z váhy |
| **Doklady a skeny** | fotografie a skeny lístků, faktur a dokladů u operací, uložení ve složce serveru se zálohou |
| **Komunikace** | e-mailová oznámení, pozvánky pro nové zaměstnance, obnova hesla |

## Bezpečnost a kontrola

- **Deník změn** — každá změna je zaznamenána (kdo, kdy, co před a po). Deník nelze smazat; chrání ho řetězec kontrolních součtů.
- **Zálohy** — denně a před aktualizací, s další kopií na firemní disk. Program umožňuje data obnovit a ověřit jejich konzistenci.
- **Přístup** — role a oprávnění podle skladů, hesla uložená v zašifrované podobě, odhlášení po nečinnosti.
- **Klíče a hesla externích služeb** (TRACES, e-mail) jsou uloženy výhradně na firemním serveru.

## Přínosy pro firmu

1. **Jeden zdroj pravdy** — stavy, doklady a náklady ve všech skladech průběžně.
2. **Méně ruční práce** — doklad vznikne jednou a promítne se do stavů, reportů, EUDR i tisků.
3. **Soulad s EUDR** — připravenost na povinnosti od **30. 12. 2026**: sledovatelnost dávek, dokumentace, DDS.
4. **Kontrola marží a nákladů** — výsledek operace, doprava a vedlejší náklady na jednom místě.
5. **Profesionální doklady** — objednávky, zakázky, WZ a PZ na hlavičkovém papíře v jednotném vzhledu.
6. **Spolehlivá tonáž** — hmotnost přímo z váhy, fotografie vozidla a nákladu při každém vážení, bez přepisování lístků.

## Stav prací a další kroky

- **Hotovo** — výše popsané moduly; program je automaticky ověřován více než 900 testy (logika, server, prohlížeč, telefon).
- **Nové: modul Váha a vážní lístky** — hotový v programu:
  - napojení na vyhodnocovací jednotku mostové váhy **RHEWA 82c** (síť nebo kabel RS-232);
  - kamera čtoucí registrační značky vozidel;
  - kamera zobrazující shora materiál na návěsu;
  - vážní lístek (vážení při vjezdu / výjezdu, netto) navázaný na příjem nebo výdej.
- **K zavedení**:
  1. instalace na firemní server s PostgreSQL a certifikátem HTTPS;
  2. nastavení e-mailu;
  3. import dat a školení zaměstnanců;
  4. účet v systému EUDR (TRACES) — nejprve testovací, poté produkční;
  5. připojení jednotky RHEWA 82c a kamer u váhy — formát dat jednotky dohodnout se servisem RHEWA, zkoušky na místě.
- **K rozhodnutí** — zadávání dat hlasem (pilotní provoz na 2–3 pracovištích).
