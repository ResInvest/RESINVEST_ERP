; =========================================================================
;  ResInvest ERP · instalator Windows (Inno Setup 7; zgodny z Inno Setup 6.3+)
;  Kodowanie pliku: UTF-8 z BOM (wymagane dla polskich i czeskich znaków — Inno Setup 7
;  przerywa kompilację przy bajtach niezgodnych ze stroną kodową pliku).
;
;  Budowanie (Windows, z katalogu resinvest-erp):
;    powershell -ExecutionPolicy Bypass -File installer\build-installer.ps1
;  Skrypt: buduje ResInvest_ERP.html, generuje dane przykładowe, pobiera
;  Node.js 24, PostgreSQL 17 i Visual C++ Runtime (weryfikacja SHA-256) do installer\runtime
;  i kompiluje ten plik dla każdego wariantu (/DEditionId=firma|gmail|otwarta).
;  Wynik (installer\Output):
;    ResInvestERP_SerwerFirma.exe     — wariant firma,
;    ResInvestERP_GoogleSerwer.exe    — wariant gmail,
;    ResInvestERP_SerwerNoLimit.exe   — wariant otwarta (bez ograniczeń).
;  Kreator otwiera się na pełnym ekranie (okno zmaksymalizowane, elementy skalowane).
;
;  Warianty (installer\editions\*.json → tools\make-edition.mjs → installer\build\<wariant>\):
;   * firma   — konta tylko @resinvest.group, poczta Microsoft 365 (SMTP),
;   * gmail   — konta @gmail.com / @googlemail.com, poczta Gmail (SMTP, hasło aplikacji),
;   * otwarta — tryb firmowy bez ograniczenia domeny (dowolny adres e-mail), poczta SMTP.
;  Wszystkie warianty mają ten sam AppId: zmiana wariantu = aktualizacja w miejscu, dane zostają.
;
;  Składniki:
;   * Program (tryb lokalny)   — samodzielny plik HTML; dane w przeglądarce,
;                                logowanie lokalne, bez serwera i bez internetu.
;   * Serwer (wielostanowiskowy) — ResInvest ERP Serwer: Node.js 24 + PostgreSQL 17, obie części jako usługi Windows
;                                (ResInvestERP, ResInvestERP-DB) uruchamiane razem z systemem, bez logowania.
;                                Strona „Baza danych”: PostgreSQL 17 z instalatora (domyślnie), istniejący serwer
;                                PostgreSQL firmy albo SQLite; dane z SQLite są przenoszone i sprawdzane,
;                                konta i sesje po stronie serwera, dziennik
;                                zmian z łańcuchem skrótów, kopie codzienne.
;                                Dane: C:\ProgramData\ResInvestERP i ResInvestERP-DB (dostęp: system,
;                                administratorzy, konto usługi; nie są
;                                usuwane przy odinstalowaniu).
;  Instalacja cicha: /DBMODE=local|sqlite (nowa instalacja: domyślnie local; aktualizacja: bez zmiany bazy). Poczta (zaproszenia,
;                                reset hasła): C:\ProgramData\ResInvestERP\server.env
;                                — tworzony z .env.example tylko przy pierwszej instalacji.
; =========================================================================

#ifndef EditionId
  #define EditionId "firma"
#endif
#include AddBackslash(SourcePath) + "build\" + EditionId + "\edition.iss"

#define AppName "ResInvest ERP"
#define AppVersion "1.0.0"
#define AppPublisher "ResInvest Commodities"
#define AppURL "http://localhost:8080/"
#define ServerPort "8080"

[Setup]
AppId={{8C1B7E52-3E0B-4B7A-9E0D-5B2D6A1F4C10}
AppName={#AppName}
AppVersion={#AppVersion}
AppVerName={#AppName} Serwer {#AppVersion} ({#EditionName})
AppComments=Wariant: {#EditionName}; domeny kont: {#EditionDomains}
AppPublisher={#AppPublisher}
AppCopyright=Copyright (c) 2026 Mateusz Roesner — program stworzony dla ResInvest Commodities
VersionInfoCompany=ResInvest Commodities
VersionInfoDescription=ResInvest ERP — instalator
VersionInfoVersion={#AppVersion}
DefaultDirName={autopf}\ResInvest ERP
DefaultGroupName=ResInvest ERP
DisableProgramGroupPage=yes
LicenseFile=..\LICENSE
OutputDir=Output
OutputBaseFilename={#EditionOutput}
Compression=lzma2/max
SolidCompression=yes
WizardStyle=modern
; 3.14: kreator na pełnym ekranie — okno skalowalne, maksymalizowane przy starcie (InitializeWizard)
WizardResizable=yes
; Node.js 24 i PostgreSQL 17: Windows 10 / Windows Server 2016 lub nowszy
MinVersion=10.0
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
PrivilegesRequired=admin
UninstallDisplayName={#AppName} Serwer {#AppVersion} ({#EditionName})
SetupIconFile=..\app\assets\icons\ric.ico
UninstallDisplayIcon={app}\ric.ico
CloseApplications=yes
SetupLogging=yes

[Languages]
Name: "polish"; MessagesFile: "compiler:Languages\Polish.isl"
Name: "czech"; MessagesFile: "compiler:Languages\Czech.isl"
Name: "english"; MessagesFile: "compiler:Default.isl"

[Messages]
; ostatni ekran kreatora: jak zalogować się pierwszy raz (zależnie od wariantu)
#if EditionAdmin != ""
polish.FinishedLabel=Instalacja zakończona. Serwer działa jako usługa Windows i uruchamia się razem z komputerem. Program: http://localhost:8080.%n%nPierwsze logowanie:%n   e-mail:  {#EditionAdmin}%n   hasło:  {#EditionAdminPassword}%nZaloguj się na tym komputerze — hasło startowe nie działa z innych komputerów, dopóki nie ustawisz własnego.%n%nPoczta (zaproszenia, reset hasła): w programie Poczta → Konfiguracja poczty.%nInne komputery w sieci: http://<adres tego komputera>:8080
czech.FinishedLabel=Instalace dokončena. Server běží jako služba Windows a spouští se spolu s počítačem. Program: http://localhost:8080.%n%nPrvní přihlášení:%n   e-mail:  {#EditionAdmin}%n   heslo:  {#EditionAdminPassword}%nPřihlaste se na tomto počítači — počáteční heslo nefunguje z jiných počítačů, dokud si nenastavíte vlastní.%n%nPošta (pozvánky, obnova hesla): v programu Pošta → Nastavení pošty.
english.FinishedLabel=Setup is complete. The server runs as a Windows service and starts together with the computer. Program: http://localhost:8080.%n%nFirst sign-in:%n   e-mail:  {#EditionAdmin}%n   password:  {#EditionAdminPassword}%nSign in on this computer — the start password does not work from other computers until you set your own.%n%nE-mail (invitations, password reset): in the program Mail → E-mail settings.
#else
polish.FinishedLabel=Instalacja zakończona. Serwer działa jako usługa Windows i uruchamia się razem z komputerem. Program: http://localhost:8080.%n%nPierwsze uruchomienie: utwórz konto administratora (adres {#EditionDomains}) na ekranie, który się pojawi.%n%nPoczta (zaproszenia, reset hasła): w programie Poczta → Konfiguracja poczty.
czech.FinishedLabel=Instalace dokončena. Server běží jako služba Windows a spouští se spolu s počítačem. Program: http://localhost:8080.%n%nPrvní spuštění: vytvořte účet administrátora (adresa {#EditionDomains}).%n%nPošta: v programu Pošta → Nastavení pošty.
english.FinishedLabel=Setup is complete. The server runs as a Windows service and starts together with the computer. Program: http://localhost:8080.%n%nFirst start: create the administrator account ({#EditionDomains}) on the screen that appears.%n%nE-mail: in the program Mail → E-mail settings.
#endif

[CustomMessages]
; 3.15: strona „Baza danych” kreatora (PostgreSQL, przeniesienie danych z SQLite)
polish.DbTitle=Baza danych PostgreSQL
czech.DbTitle=Databáze PostgreSQL
english.DbTitle=PostgreSQL database
polish.DbSub=Centralna baza programu: operacje, dokumenty, rejestry, historia, konta.
czech.DbSub=Centrální databáze programu: operace, doklady, registry, historie, účty.
english.DbSub=Central program database: operations, documents, registers, history, accounts.
polish.DbDesc=PostgreSQL 14 lub nowszy musi być zainstalowany (na tym albo innym komputerze w sieci firmy; zalecany 17). Z hasłem administratora PostgreSQL instalator sam utworzy konto i bazę programu (puste hasło konta programu = hasło losowe, zapisane tylko w server.env); hasło administratora nie jest nigdzie zapisywane. Przy aktualizacji dotychczasowe dane z SQLite zostaną przeniesione do PostgreSQL z kontrolą zgodności każdej tabeli — plik SQLite pozostaje bez zmian jako punkt powrotu. Gdy coś się nie uda, serwer działa dalej na SQLite i nic nie jest tracone.
czech.DbDesc=PostgreSQL 14 nebo novější musí být nainstalován (na tomto nebo jiném počítači v síti firmy). S heslem administrátora PostgreSQL instalátor sám vytvoří účet a databázi programu (prázdné heslo účtu programu = náhodné heslo uložené jen v server.env); heslo administrátora se nikam neukládá. Při aktualizaci se dosavadní data ze SQLite přenesou do PostgreSQL s kontrolou shody každé tabulky — soubor SQLite zůstává beze změn jako bod návratu. Když se něco nepodaří, server dál běží na SQLite a nic se neztratí.
english.DbDesc=PostgreSQL 14 or newer must be installed (on this or another computer in the company network). With the PostgreSQL administrator password the installer creates the program account and database itself (empty program account password = random password stored only in server.env); the administrator password is not stored anywhere. On upgrade the existing SQLite data is moved to PostgreSQL with every table verified — the SQLite file stays unchanged as a fallback. If anything fails, the server keeps running on SQLite and nothing is lost.
polish.DbHost=Serwer PostgreSQL (adres lub nazwa komputera):
czech.DbHost=Server PostgreSQL (adresa nebo název počítače):
english.DbHost=PostgreSQL server (address or computer name):
polish.DbPort=Port:
czech.DbPort=Port:
english.DbPort=Port:
polish.DbName=Nazwa bazy programu:
czech.DbName=Název databáze programu:
english.DbName=Program database name:
polish.DbUser=Konto programu (bez uprawnień administratora):
czech.DbUser=Účet programu (bez oprávnění administrátora):
english.DbUser=Program account (without administrator rights):
polish.DbPass=Hasło konta programu (puste = wygeneruj):
czech.DbPass=Heslo účtu programu (prázdné = vygenerovat):
english.DbPass=Program account password (empty = generate):
polish.DbAdmin=Administrator PostgreSQL (do utworzenia konta i bazy):
czech.DbAdmin=Administrátor PostgreSQL (pro vytvoření účtu a databáze):
english.DbAdmin=PostgreSQL administrator (to create the account and database):
polish.DbAdminPass=Hasło administratora PostgreSQL (nie jest zapisywane):
czech.DbAdminPass=Heslo administrátora PostgreSQL (neukládá se):
english.DbAdminPass=PostgreSQL administrator password (not stored):
polish.DbSqlite=Bez PostgreSQL — pozostań na SQLite (jedno stanowisko, tryb awaryjny)
czech.DbSqlite=Bez PostgreSQL — zůstat na SQLite (jedno pracoviště, nouzový režim)
english.DbSqlite=Without PostgreSQL — stay on SQLite (single workstation, fallback mode)
polish.DbModeSub=Gdzie program ma przechowywać dane?
czech.DbModeSub=Kam má program ukládat data?
english.DbModeSub=Where should the program store its data?
polish.DbModeDesc=Jeżeli na tym komputerze są już dane programu (SQLite), zostaną przeniesione i porównane. Dotychczasowy plik bazy pozostaje bez zmian.
czech.DbModeDesc=Pokud jsou na tomto počítači již data programu (SQLite), budou přenesena a porovnána. Dosavadní soubor databáze zůstane beze změny.
english.DbModeDesc=If this computer already holds program data (SQLite), it is moved and compared. The existing database file stays unchanged.
polish.DbModeLocal=PostgreSQL 17 na tym komputerze (zalecane) — instalator przygotuje wszystko sam
czech.DbModeLocal=PostgreSQL 17 na tomto počítači (doporučeno) — instalátor vše připraví sám
english.DbModeLocal=PostgreSQL 17 on this computer (recommended) — the installer prepares everything
polish.DbModeServer=Istniejący serwer PostgreSQL firmy — podam adres i hasło
czech.DbModeServer=Existující firemní server PostgreSQL — zadám adresu a heslo
english.DbModeServer=An existing company PostgreSQL server — I will enter the address and password
polish.SvcBusy=Uruchamianie serwera (usługa Windows)…
czech.SvcBusy=Spouštění serveru (služba Windows)…
english.SvcBusy=Starting the server (Windows service)…
polish.SvcFailed=Serwer nie uruchomił się. Dane są bezpieczne. Szczegóły: C:\ProgramData\ResInvestERP\logs\usluga.log. Ponowna próba: Menu Start → ResInvest ERP Serwer - uruchom.
czech.SvcFailed=Server se nespustil. Data jsou v bezpečí. Podrobnosti: C:\ProgramData\ResInvestERP\logs\usluga.log. Nový pokus: nabídka Start → ResInvest ERP Server - spustit.
english.SvcFailed=The server did not start. The data is safe. Details: C:\ProgramData\ResInvestERP\logs\usluga.log. To try again: Start menu → ResInvest ERP Server - start.
polish.BackupFailed=Kopia bazy przed aktualizacją nie powiodła się (kod %1). Bez kopii nie będzie powrotu do poprzedniego stanu.%n%nCzy mimo to kontynuować aktualizację?
czech.BackupFailed=Záloha databáze před aktualizací se nezdařila (kód %1). Bez zálohy nebude možný návrat k předchozímu stavu.%n%nPřesto pokračovat v aktualizaci?
english.BackupFailed=The database backup before the upgrade failed (code %1). Without it there is no way back to the previous state.%n%nContinue with the upgrade anyway?
polish.BackupStop=Aktualizacja przerwana: brak kopii bazy sprzed aktualizacji. Pliki programu i dane pozostały bez zmian.
czech.BackupStop=Aktualizace přerušena: chybí záloha databáze před aktualizací. Soubory programu i data zůstaly beze změny.
english.BackupStop=Upgrade stopped: there is no database backup from before the upgrade. Program files and data are unchanged.
polish.StopFailed=Nie udało się zatrzymać usługi serwera (kod %1). Zatrzymaj usługę „ResInvest ERP Serwer” i uruchom instalator ponownie.
czech.StopFailed=Službu serveru se nepodařilo zastavit (kód %1). Zastavte službu „ResInvest ERP Serwer“ a spusťte instalátor znovu.
english.StopFailed=The server service could not be stopped (code %1). Stop the “ResInvest ERP Serwer” service and run the installer again.
polish.LnkRestore=Przywróć bazę z kopii
czech.LnkRestore=Obnovit databázi ze zálohy
english.LnkRestore=Restore the database from a backup
polish.LnkHttps=Włącz szyfrowanie HTTPS
czech.LnkHttps=Zapnout šifrování HTTPS
english.LnkHttps=Turn on HTTPS encryption
polish.LnkKey=Szyfrowanie kopii w folderze firmy (klucz)
czech.LnkKey=Šifrování záloh ve složce firmy (klíč)
english.LnkKey=Encrypt backups in the company folder (key)
polish.DbNeed=Podaj adres serwera PostgreSQL oraz hasło konta programu albo hasło administratora PostgreSQL.
czech.DbNeed=Zadejte adresu serveru PostgreSQL a heslo účtu programu nebo heslo administrátora PostgreSQL.
english.DbNeed=Enter the PostgreSQL server address and the program account password or the PostgreSQL administrator password.
polish.DbBusy=Przygotowanie bazy PostgreSQL i przenoszenie danych (może potrwać kilka minut)…
czech.DbBusy=Příprava databáze PostgreSQL a přenos dat (může trvat několik minut)…
english.DbBusy=Preparing the PostgreSQL database and moving the data (may take a few minutes)…
polish.DbFailed=Serwer działa dalej na dotychczasowej bazie — dane są bezpieczne. Aby spróbować ponownie, uruchom instalator jeszcze raz (strona „Baza danych” pojawi się znowu). Szczegóły: dziennik serwera i docs\POSTGRESQL.md.
czech.DbFailed=Server dál běží na dosavadní databázi — data jsou v bezpečí. Pro nový pokus spusťte instalátor znovu (stránka „Databáze“ se zobrazí znovu). Podrobnosti: protokol serveru a docs\POSTGRESQL.md.
english.DbFailed=The server keeps running on its current database — the data is safe. To try again, run the installer once more (the “Database” page appears again). Details: server log and docs\POSTGRESQL.md.
; 3.13: strona „Poczta” kreatora (zaproszenia, potwierdzenia rejestracji, reset hasła)
polish.MailTitle=Poczta
czech.MailTitle=Pošta
english.MailTitle=E-mail
polish.MailSub=Skrzynka, z której program wysyła zaproszenia, potwierdzenia rejestracji i reset hasła.
czech.MailSub=Schránka, ze které program posílá pozvánky, potvrzení registrace a obnovu hesla.
english.MailSub=Mailbox the program sends invitations, registration confirmations and password resets from.
polish.MailDesc=Wpisz login i hasło skrzynki, aby od razu wysłać wiadomość testową. Gmail: hasło aplikacji (16 liter) z myaccount.google.com → Bezpieczeństwo → Hasła aplikacji. Microsoft 365: hasło skrzynki z włączonym „Uwierzytelnionym SMTP”. Puste hasło = ustawisz później w programie (Poczta → Konfiguracja poczty). Hasło zapisuje się tylko na tym komputerze.
czech.MailDesc=Zadejte přihlášení a heslo schránky a hned se odešle testovací zpráva. Gmail: heslo aplikace (16 písmen). Microsoft 365: heslo schránky se zapnutým „Ověřeným SMTP“. Prázdné heslo = nastavíte později v programu (Pošta → Nastavení pošty). Heslo se ukládá jen na tomto počítači.
english.MailDesc=Enter the mailbox login and password to send a test message right away. Gmail: app password (16 letters). Microsoft 365: mailbox password with “Authenticated SMTP” enabled. Empty password = set it later in the program (Mail → E-mail settings). The password is stored on this computer only.
polish.MailHost=Serwer SMTP:
czech.MailHost=Server SMTP:
english.MailHost=SMTP server:
polish.MailPort=Port (465 = SSL, 587 = STARTTLS):
czech.MailPort=Port (465 = SSL, 587 = STARTTLS):
english.MailPort=Port (465 = SSL, 587 = STARTTLS):
polish.MailUser=Login — adres e-mail skrzynki:
czech.MailUser=Přihlášení — e-mailová adresa schránky:
english.MailUser=Login — mailbox e-mail address:
polish.MailPass=Hasło (Gmail: hasło aplikacji):
czech.MailPass=Heslo (Gmail: heslo aplikace):
english.MailPass=Password (Gmail: app password):
polish.MailApp=Adres programu w linkach e-mail (dla innych komputerów):
czech.MailApp=Adresa programu v odkazech e-mailů (pro ostatní počítače):
english.MailApp=Program address in e-mail links (for other computers):
polish.MailNeedUser=Podaj serwer SMTP i login (adres e-mail skrzynki) albo zostaw hasło puste.
czech.MailNeedUser=Zadejte server SMTP a přihlášení (adresu schránky), nebo nechte heslo prázdné.
english.MailNeedUser=Enter the SMTP server and login (mailbox address), or leave the password empty.
polish.MailBusy=Zapisywanie konfiguracji poczty i wysyłanie wiadomości testowej…
czech.MailBusy=Ukládání nastavení pošty a odesílání testovací zprávy…
english.MailBusy=Saving e-mail settings and sending a test message…
polish.MailLater=Poczta: zmienisz ją w programie (Poczta → Konfiguracja poczty).
czech.MailLater=Pošta: změníte ji v programu (Pošta → Nastavení pošty).
english.MailLater=E-mail: change it in the program (Mail → E-mail settings).
polish.CompLocal=Program — tryb lokalny (jedno stanowisko)
czech.CompLocal=Program — místní režim (jedno pracoviště)
english.CompLocal=Program — local mode (single workstation)
polish.CompServer=Serwer wielostanowiskowy (Node.js + PostgreSQL)
czech.CompServer=Víceuživatelský server (Node.js + PostgreSQL)
english.CompServer=Multi-user server (Node.js + PostgreSQL)
polish.TypeFull=Pełna instalacja (program i serwer)
czech.TypeFull=Úplná instalace (program a server)
english.TypeFull=Full installation (program and server)
polish.TypeLocal=Tylko program (tryb lokalny)
czech.TypeLocal=Pouze program (místní režim)
english.TypeLocal=Program only (local mode)
polish.TaskDesktop=Skrót na pulpicie
czech.TaskDesktop=Zástupce na ploše
english.TaskDesktop=Desktop shortcut
polish.TaskAutostart=Uruchamiaj serwer razem z systemem Windows (usługa, bez logowania)
czech.TaskAutostart=Spouštět server spolu se systémem Windows (služba, bez přihlášení)
english.TaskAutostart=Start the server together with Windows (service, no sign-in needed)
polish.TaskFirewall=Zezwól na dostęp z sieci lokalnej (zapora, port {#ServerPort})
czech.TaskFirewall=Povolit přístup z místní sítě (brána firewall, port {#ServerPort})
english.TaskFirewall=Allow access from the local network (firewall, port {#ServerPort})
polish.Shortcuts=Skróty:
czech.Shortcuts=Zástupci:
english.Shortcuts=Shortcuts:
polish.ServerGroup=Serwer:
czech.ServerGroup=Server:
english.ServerGroup=Server:
polish.LnkLocal=ResInvest ERP (tryb lokalny)
czech.LnkLocal=ResInvest ERP (místní režim)
english.LnkLocal=ResInvest ERP (local mode)
polish.LnkServer=ResInvest ERP Serwer - uruchom
czech.LnkServer=ResInvest ERP Server - spustit
english.LnkServer=ResInvest ERP Server - start
polish.LnkOpen=ResInvest ERP (serwer) - otwórz w przeglądarce
czech.LnkOpen=ResInvest ERP (server) - otevřít v prohlížeči
english.LnkOpen=ResInvest ERP (server) - open in browser
polish.LnkBackup=Kopia zapasowa bazy teraz
czech.LnkBackup=Záloha databáze nyní
english.LnkBackup=Back up the database now
polish.LnkCheck=Kontrola spójności bazy
czech.LnkCheck=Kontrola konzistence databáze
english.LnkCheck=Database integrity check
polish.LnkData=Folder danych serwera
czech.LnkData=Složka dat serveru
english.LnkData=Server data folder
polish.LnkEnv=Ustawienia serwera (server.env)
czech.LnkEnv=Nastavení serveru (server.env)
english.LnkEnv=Server settings (server.env)
polish.LnkShare=Folder firmy (udział sieciowy)
czech.LnkShare=Složka firmy (síťová sdílená složka)
english.LnkShare=Company folder (network share)
polish.LnkPublish=Opublikuj program w folderze firmy
czech.LnkPublish=Publikovat program ve složce firmy
english.LnkPublish=Publish the program to the company folder
polish.RunPublish=Opublikuj program w folderze firmy %1 (wymaga połączenia VPN)
czech.RunPublish=Publikovat program ve složce firmy %1 (vyžaduje připojení VPN)
english.RunPublish=Publish the program to the company folder %1 (requires a VPN connection)
polish.LnkDocs=Instrukcja (README)
czech.LnkDocs=Návod (README)
english.LnkDocs=Manual (README)
polish.RunLocal=Uruchom ResInvest ERP (tryb lokalny)
czech.RunLocal=Spustit ResInvest ERP (místní režim)
english.RunLocal=Start ResInvest ERP (local mode)
polish.RunServer=Otwórz program
czech.RunServer=Otevřít program
english.RunServer=Open the program
polish.Downgrade=Zainstalowana jest nowsza wersja ResInvest ERP (%1). Ten instalator zawiera wersję %2.%n%nInstalacja starszej wersji na nowszej bazie danych jest zablokowana. Aby wrócić do starszej wersji, przywróć kopię bazy „przed-aktualizacja” (instrukcja: docs\AKTUALIZACJE.md) i uruchom instalator z parametrem /ALLOWDOWNGRADE=1.
czech.Downgrade=Je nainstalována novější verze ResInvest ERP (%1). Tento instalátor obsahuje verzi %2.%n%nInstalace starší verze na novější databázi je zablokována. Pro návrat obnovte zálohu „przed-aktualizacja” (návod: docs\AKTUALIZACJE.md) a spusťte instalátor s parametrem /ALLOWDOWNGRADE=1.
english.Downgrade=A newer version of ResInvest ERP is installed (%1). This installer contains version %2.%n%nInstalling an older version over a newer database is blocked. To go back, restore the "przed-aktualizacja" database backup (see docs\AKTUALIZACJE.md) and run the installer with /ALLOWDOWNGRADE=1.
polish.Upgrading=Aktualizacja %1 → %2: zatrzymanie serwera i kopia bazy danych przed zmianą plików…
czech.Upgrading=Aktualizace %1 → %2: zastavení serveru a záloha databáze před změnou souborů…
english.Upgrading=Upgrade %1 → %2: stopping the server and backing up the database before replacing files…

[Types]
Name: "full"; Description: "{cm:TypeFull}"
Name: "local"; Description: "{cm:TypeLocal}"

[Components]
Name: "app"; Description: "{cm:CompLocal}"; Types: full local; Flags: fixed
Name: "server"; Description: "{cm:CompServer}"; Types: full

[Tasks]
Name: "desktopicon"; Description: "{cm:TaskDesktop}"; GroupDescription: "{cm:Shortcuts}"
Name: "autostart"; Description: "{cm:TaskAutostart}"; GroupDescription: "{cm:ServerGroup}"; Components: server
Name: "firewall"; Description: "{cm:TaskFirewall}"; GroupDescription: "{cm:ServerGroup}"; Components: server; Flags: unchecked

[Dirs]
Name: "{commonappdata}\ResInvestERP"; Components: server; Flags: uninsneveruninstall

[Files]
; --- program (tryb lokalny; ten sam plik serwuje serwer) ---
Source: "..\ResInvest_ERP.html"; DestDir: "{app}"; Components: app; Flags: ignoreversion
Source: "Output\ResInvestERP_Android.apk"; DestDir: "{app}\aplikacja"; Components: server; Flags: ignoreversion skipifsourcedoesntexist
Source: "..\README.md"; DestDir: "{app}"; Components: app; Flags: ignoreversion
Source: "..\LICENSE"; DestDir: "{app}"; Components: app; Flags: ignoreversion
Source: "..\app\assets\icons\ric.ico"; DestDir: "{app}"; Flags: ignoreversion
Source: "build\{#EditionId}\app.config.json"; DestDir: "{app}\config"; Components: app; Flags: ignoreversion
Source: "..\data\sample_data.json"; DestDir: "{app}\data"; Components: app; Flags: ignoreversion
Source: "..\docs\*.md"; DestDir: "{app}\docs"; Components: app; Flags: ignoreversion
Source: "..\tests\resinvest_demo_scenarios.md"; DestDir: "{app}\docs"; Components: app; Flags: ignoreversion
Source: "..\app\assets\fonts\LICENSE-OFL.txt"; DestDir: "{app}\docs"; DestName: "LICENSE-czcionki-OFL.txt"; Components: app; Flags: ignoreversion
; --- serwer: kod, silnik (wspólny z przeglądarką), konfiguracja, środowisko Node.js ---
Source: "..\server\*.mjs"; DestDir: "{app}\server"; Components: server; Flags: ignoreversion
; warstwa bazy danych (SQLite / PostgreSQL), narzędzie migracji i sterownik PostgreSQL (node_modules: npm ci --omit=dev przed budową)
Source: "..\server\db\*.mjs"; DestDir: "{app}\server\db"; Components: server; Flags: ignoreversion
Source: "..\server\http\*.mjs"; DestDir: "{app}\server\http"; Components: server; Flags: ignoreversion
; 3.18: łącznik miernika wagi (RHEWA 82c), kamery przy wadze; łącznik dla komputera przy wadze
Source: "..\server\scale\*.mjs"; DestDir: "{app}\server\scale"; Components: server; Flags: ignoreversion
Source: "..\tools\scale-bridge.mjs"; DestDir: "{app}\tools"; Components: server; Flags: ignoreversion
Source: "..\tools\db-migrate.mjs"; DestDir: "{app}\tools"; Components: server; Flags: ignoreversion
Source: "..\node_modules\*"; DestDir: "{app}\node_modules"; Components: server; Flags: ignoreversion recursesubdirs createallsubdirs
Source: "..\app\src\*.js"; DestDir: "{app}\app\src"; Components: server; Flags: ignoreversion
Source: "..\package.json"; DestDir: "{app}"; Components: server; Flags: ignoreversion
Source: "build\{#EditionId}\server.config.json"; DestDir: "{app}\config"; Components: server; Flags: onlyifdoesntexist uninsneveruninstall
; wariant instalacji (domeny kont) — nadpisywany zawsze; server.env administratora ma pierwszeństwo
Source: "build\{#EditionId}\edition.env"; DestDir: "{app}\config"; Components: server; Flags: ignoreversion
Source: "..\.env.example"; DestDir: "{app}\config"; Components: server; Flags: ignoreversion
; plik z kluczem poczty — tylko przy pierwszej instalacji; aktualizacja nie nadpisuje, odinstalowanie nie usuwa
Source: "build\{#EditionId}\server.env"; DestDir: "{commonappdata}\ResInvestERP"; DestName: "server.env"; Components: server; Flags: onlyifdoesntexist uninsneveruninstall
Source: "runtime\node.exe"; DestDir: "{app}\runtime"; Components: server; Flags: ignoreversion
Source: "runtime\LICENSE-node.txt"; DestDir: "{app}\runtime"; Components: server; Flags: ignoreversion skipifsourcedoesntexist
Source: "service\riw-service.exe"; DestDir: "{app}\runtime"; Components: server; Flags: ignoreversion
Source: "runtime\pgsql\*"; DestDir: "{app}\pgsql"; Components: server; Flags: ignoreversion recursesubdirs createallsubdirs
Source: "runtime\VC_redist.x64.exe"; DestDir: "{tmp}"; Components: server; Flags: deleteafterinstall; Check: NeedsVcRuntime
Source: "scripts\*.cmd"; DestDir: "{app}"; Components: server; Flags: ignoreversion

[INI]
Filename: "{app}\ResInvest ERP (serwer).url"; Section: "InternetShortcut"; Key: "URL"; String: "{#AppURL}"; Components: server

[Icons]
Name: "{group}\{cm:LnkLocal}"; Filename: "{app}\ResInvest_ERP.html"; IconFilename: "{app}\ric.ico"; Components: app
Name: "{group}\{cm:LnkServer}"; Filename: "{app}\ResInvestERP-Serwer.cmd"; WorkingDir: "{app}"; IconFilename: "{app}\ric.ico"; Components: server
Name: "{group}\{cm:LnkOpen}"; Filename: "{app}\ResInvestERP-Otworz.cmd"; Parameters: "{#AppURL}"; WorkingDir: "{app}"; IconFilename: "{app}\ric.ico"; Flags: runminimized; Components: server
Name: "{group}\{cm:LnkBackup}"; Filename: "{app}\ResInvestERP-Kopia.cmd"; WorkingDir: "{app}"; IconFilename: "{app}\ric.ico"; Components: server
Name: "{group}\{cm:LnkCheck}"; Filename: "{app}\ResInvestERP-Kontrola.cmd"; WorkingDir: "{app}"; IconFilename: "{app}\ric.ico"; Components: server
Name: "{group}\{cm:LnkData}"; Filename: "{commonappdata}\ResInvestERP"; Components: server
Name: "{group}\{cm:LnkEnv}"; Filename: "{app}\ResInvestERP-Ustawienia.cmd"; WorkingDir: "{app}"; IconFilename: "{app}\ric.ico"; Components: server
Name: "{group}\{cm:LnkRestore}"; Filename: "{app}\ResInvestERP-Przywroc.cmd"; WorkingDir: "{app}"; IconFilename: "{app}\ric.ico"; Components: server
Name: "{group}\{cm:LnkHttps}"; Filename: "{app}\ResInvestERP-HTTPS.cmd"; WorkingDir: "{app}"; IconFilename: "{app}\ric.ico"; Components: server
Name: "{group}\{cm:LnkDocs}"; Filename: "{app}\README.md"; Components: app
#if EditionShare != ""
; wariant z folderem firmy (udział sieciowy): program dla pracowników i druga kopia bazy; baza zostaje lokalnie
Name: "{group}\{cm:LnkShare}"; Filename: "{#EditionShare}"; Components: server
Name: "{group}\{cm:LnkPublish}"; Filename: "{app}\ResInvestERP-Udzial.cmd"; Parameters: """{#EditionShare}"""; WorkingDir: "{app}"; IconFilename: "{app}\ric.ico"; Components: server
Name: "{group}\{cm:LnkKey}"; Filename: "{app}\ResInvestERP-KluczKopii.cmd"; WorkingDir: "{app}"; IconFilename: "{app}\ric.ico"; Components: server
#endif
Name: "{group}\{cm:UninstallProgram,{#AppName}}"; Filename: "{uninstallexe}"
Name: "{autodesktop}\{cm:LnkLocal}"; Filename: "{app}\ResInvest_ERP.html"; Tasks: desktopicon; IconFilename: "{app}\ric.ico"; Components: app and not server
Name: "{autodesktop}\{cm:LnkOpen}"; Filename: "{app}\ResInvestERP-Otworz.cmd"; Parameters: "{#AppURL}"; WorkingDir: "{app}"; IconFilename: "{app}\ric.ico"; Flags: runminimized; Tasks: desktopicon; Components: server

[Run]
Filename: "{sys}\netsh.exe"; Parameters: "advfirewall firewall add rule name=""ResInvest ERP Serwer"" dir=in action=allow protocol=TCP localport={#ServerPort} profile=private,domain"; Flags: runhidden; Tasks: firewall
Filename: "{app}\ResInvestERP-Otworz.cmd"; Parameters: "{#AppURL}"; WorkingDir: "{app}"; Description: "{cm:RunServer}"; Flags: postinstall skipifsilent nowait runminimized runasoriginaluser; Components: server
Filename: "{app}\ResInvest_ERP.html"; Description: "{cm:RunLocal}"; Flags: shellexec postinstall skipifsilent nowait unchecked; Components: app
#if EditionShare != ""
; publikacja w folderze firmy jako zalogowany użytkownik (dostęp do udziału przez VPN), nie jako administrator instalatora
Filename: "{app}\ResInvestERP-Udzial.cmd"; Parameters: """{#EditionShare}"""; WorkingDir: "{app}"; Description: "{cm:RunPublish,{#EditionShare}}"; Flags: postinstall skipifsilent runasoriginaluser; Components: server
#endif

[UninstallRun]
Filename: "{sys}\netsh.exe"; Parameters: "advfirewall firewall delete rule name=""ResInvest ERP Serwer"""; Flags: runhidden; RunOnceId: "fw"; Tasks: firewall
; najpierw serwer (czyste zatrzymanie), potem ostatnia kopia bazy, na końcu usługi; dane i kopie zostają na dysku
Filename: "{app}\runtime\riw-service.exe"; Parameters: "stop ResInvestERP"; Flags: runhidden; RunOnceId: "stop"; Components: server
Filename: "{app}\runtime\node.exe"; Parameters: "--disable-warning=ExperimentalWarning ""{app}\server\riw-server.mjs"" --data ""{commonappdata}\ResInvestERP"" --backup-now"; WorkingDir: "{app}"; Flags: runhidden; RunOnceId: "backup"; Components: server
Filename: "{app}\runtime\riw-service.exe"; Parameters: "remove ResInvestERP"; Flags: runhidden; RunOnceId: "svc"; Components: server
Filename: "{app}\runtime\riw-service.exe"; Parameters: "remove ResInvestERP-DB"; Flags: runhidden; RunOnceId: "svcdb"; Components: server

[InstallDelete]
; 1.0.0: serwer jest usługą Windows — skrót autostartu z poprzednich wersji (start przy logowaniu) usuwany
Type: files; Name: "{commonstartup}\ResInvest ERP Serwer - uruchom.lnk"
Type: files; Name: "{commonstartup}\ResInvest ERP Server - spustit.lnk"
Type: files; Name: "{commonstartup}\ResInvest ERP Server - start.lnk"
; 3.13: skrót do server.env ma nową nazwę (poczta ustawiana w programie: Poczta → Konfiguracja poczty)
Type: files; Name: "{group}\Konfiguracja poczty i adresu (server.env).lnk"
Type: files; Name: "{group}\Nastavení pošty a adresy (server.env).lnk"
Type: files; Name: "{group}\E-mail and address settings (server.env).lnk"
; 3.12: skróty z wersji 3.11 z długą kreską w nazwie (zastąpione nazwami z „-”)
Type: files; Name: "{group}\ResInvest ERP Serwer — uruchom.lnk"
Type: files; Name: "{group}\ResInvest ERP (serwer) — otwórz w przeglądarce.lnk"
Type: files; Name: "{autodesktop}\ResInvest ERP Serwer — uruchom.lnk"
Type: files; Name: "{autodesktop}\ResInvest ERP (serwer) — otwórz w przeglądarce.lnk"
Type: files; Name: "{commonstartup}\ResInvest ERP Serwer — uruchom.lnk"
Type: files; Name: "{commonstartup}\ResInvest ERP (serwer) — otwórz w przeglądarce.lnk"
Type: files; Name: "{group}\ResInvest ERP Server — spustit.lnk"
Type: files; Name: "{group}\ResInvest ERP (server) — otevřít v prohlížeči.lnk"
Type: files; Name: "{autodesktop}\ResInvest ERP Server — spustit.lnk"
Type: files; Name: "{autodesktop}\ResInvest ERP (server) — otevřít v prohlížeči.lnk"
Type: files; Name: "{commonstartup}\ResInvest ERP Server — spustit.lnk"
Type: files; Name: "{commonstartup}\ResInvest ERP (server) — otevřít v prohlížeči.lnk"
Type: files; Name: "{group}\ResInvest ERP Server — start.lnk"
Type: files; Name: "{group}\ResInvest ERP (server) — open in browser.lnk"
Type: files; Name: "{autodesktop}\ResInvest ERP Server — start.lnk"
Type: files; Name: "{autodesktop}\ResInvest ERP (server) — open in browser.lnk"
Type: files; Name: "{commonstartup}\ResInvest ERP Server — start.lnk"
Type: files; Name: "{commonstartup}\ResInvest ERP (server) — open in browser.lnk"

[UninstallDelete]
Type: files; Name: "{app}\ResInvest ERP (serwer).url"
Type: files; Name: "{app}\config\adres-serwera.txt"

[Registry]
; numeracja wersji od 1.0.0 (epoka 2) — odróżnia nową linię od dawnej 3.x przy kontroli instalacji starszej wersji
Root: HKA; Subkey: "Software\ResInvestERP"; ValueType: dword; ValueName: "VersionEpoch"; ValueData: "2"; Flags: uninsdeletekey

[Code]
{ Aktualizacja w miejscu (ten sam AppId): dane C:\ProgramData\ResInvestERP, server.env i config\server.config.json
  zostają bez zmian. Przed podmianą plików: blokada instalacji starszej wersji, zatrzymanie serwera, kopia bazy.
  Po pierwszym uruchomieniu nowej wersji serwer sam robi drugą kopię „przed-aktualizacja-<wersja>” i migruje dane. }
const
  UninstKey = 'Software\Microsoft\Windows\CurrentVersion\Uninstall\{8C1B7E52-3E0B-4B7A-9E0D-5B2D6A1F4C10}_is1';

function InstalledVersion(): String;
begin
  Result := '';
  if not RegQueryStringValue(HKLM, UninstKey, 'DisplayVersion', Result) then
    if not RegQueryStringValue(HKCU, UninstKey, 'DisplayVersion', Result) then Result := '';
end;

{ Porównanie wersji „a.b.c”: wynik < 0, 0, > 0 }
function VersionPart(var S: String): Integer;
var P: Integer;
begin
  P := Pos('.', S);
  if P = 0 then begin Result := StrToIntDef(S, 0); S := ''; end
  else begin Result := StrToIntDef(Copy(S, 1, P - 1), 0); Delete(S, 1, P); end;
end;

function CompareVersions(A, B: String): Integer;
var I, X, Y: Integer;
begin
  Result := 0;
  for I := 1 to 4 do begin
    X := VersionPart(A); Y := VersionPart(B);
    if X <> Y then begin Result := X - Y; Exit; end;
  end;
end;

{ Numeracja od 1.0.0 (epoka 2). Instalacja bez znacznika epoki to dawna linia 3.x: starsza niż każda wersja 1.x }
function NormVersion(V: String): String;
var E: Cardinal; S: String;
begin
  Result := V; S := V;
  if RegQueryDWordValue(HKLM, 'Software\ResInvestERP', 'VersionEpoch', E) then Exit;
  if RegQueryDWordValue(HKCU, 'Software\ResInvestERP', 'VersionEpoch', E) then Exit;
  if VersionPart(S) >= 2 then Result := '0.' + V;
end;

function InitializeSetup(): Boolean;
var Old: String;
begin
  Result := True;
  Old := InstalledVersion();
  if (Old <> '') and (CompareVersions(NormVersion(Old), '{#AppVersion}') > 0) and (ExpandConstant('{param:ALLOWDOWNGRADE|0}') <> '1') then begin
    SuppressibleMsgBox(FmtMessage(CustomMessage('Downgrade'), [Old, '{#AppVersion}']), mbCriticalError, MB_OK, IDOK);
    Result := False;
  end;
end;

var
  WasInstalled: Boolean;

function EnvFile(): String;
begin
  Result := ExpandConstant('{commonappdata}\ResInvestERP\server.env');
end;

{ Wartość KEY= z istniejącego server.env (bez cudzysłowów); pusty napis, gdy brak pliku albo klucza }
function EnvValue(Key: String): String;
var Lines: TArrayOfString; I: Integer; L: String;
begin
  Result := '';
  if not LoadStringsFromFile(EnvFile(), Lines) then Exit;
  for I := 0 to GetArrayLength(Lines) - 1 do begin
    L := Trim(Lines[I]);
    if Pos(Key + '=', L) = 1 then begin
      Result := Trim(Copy(L, Length(Key) + 2, 10000));
      if (Length(Result) >= 2) and ((Result[1] = '"') or (Result[1] = #39)) then Result := Copy(Result, 2, Length(Result) - 2);
      Exit;
    end;
  end;
end;

{ riw-service.exe (usługi Windows): kod wyjścia; 0 = wykonano }
function Svc(Args: String): Integer;
begin
  if not Exec(ExpandConstant('{app}\runtime\riw-service.exe'), Args, '', SW_HIDE, ewWaitUntilTerminated, Result) then Result := -1;
end;

function RiwServer(Args: String): Integer;
begin
  if not Exec(ExpandConstant('{app}\runtime\node.exe'), '--disable-warning=ExperimentalWarning "' + ExpandConstant('{app}\server\riw-server.mjs') + '" --data "' +
    ExpandConstant('{commonappdata}\ResInvestERP') + '" ' + Args, ExpandConstant('{app}'), SW_HIDE, ewWaitUntilTerminated, Result) then Result := -1;
end;

{ Visual C++ Runtime 14.30+ (x64) — wymagany przez PostgreSQL 17 }
function NeedsVcRuntime(): Boolean;
var I, M: Cardinal;
begin
  Result := not (RegQueryDWordValue(HKLM64, 'SOFTWARE\Microsoft\VisualStudio\14.0\VC\Runtimes\x64', 'Installed', I) and (I = 1) and
    RegQueryDWordValue(HKLM64, 'SOFTWARE\Microsoft\VisualStudio\14.0\VC\Runtimes\x64', 'Minor', M) and (M >= 30));
end;

function PrepareToInstall(var NeedsRestart: Boolean): String;
var Old, Data: String; Code: Integer;
begin
  Result := '';
  Old := InstalledVersion();
  WasInstalled := Old <> '';
  if Old = '' then Exit;
  WizardForm.PreparingLabel.Caption := FmtMessage(CustomMessage('Upgrading'), [Old, '{#AppVersion}']);
  { wersje sprzed usługi: serwer uruchomiony skrótem ma tytuł okna „ResInvest ERP Serwer” }
  Exec(ExpandConstant('{sys}\taskkill.exe'), '/F /T /FI "WINDOWTITLE eq ResInvest ERP Serwer*"', '', SW_HIDE, ewWaitUntilTerminated, Code);
  if FileExists(ExpandConstant('{app}\runtime\riw-service.exe')) then begin
    Code := Svc('stop ResInvestERP');
    if Code <> 0 then begin Result := FmtMessage(CustomMessage('StopFailed'), [IntToStr(Code)]); Exit; end;
  end else Sleep(1500);
  Data := ExpandConstant('{commonappdata}\ResInvestERP');
  { kopia bazy przed aktualizacją: SQLite albo PostgreSQL (DB_DRIVER=postgres w server.env; usługa bazy jeszcze działa) }
  if FileExists(ExpandConstant('{app}\runtime\node.exe')) and FileExists(ExpandConstant('{app}\server\riw-server.mjs')) and
    (FileExists(Data + '\resinvest.sqlite') or (Lowercase(EnvValue('DB_DRIVER')) = 'postgres')) then begin
    Code := RiwServer('--backup-now');
    if (Code <> 0) and (SuppressibleMsgBox(FmtMessage(CustomMessage('BackupFailed'), [IntToStr(Code)]), mbError, MB_YESNO or MB_DEFBUTTON2, IDNO) <> IDYES) then begin
      Svc('start ResInvestERP');
      Result := CustomMessage('BackupStop');
      Exit;
    end;
  end;
  if FileExists(ExpandConstant('{app}\runtime\riw-service.exe')) then Svc('stop ResInvestERP-DB');
end;

{ ===================== 3.13: strona „Poczta” kreatora ===================== }
var
  MailPage: TInputQueryWizardPage;
  DbPage: TInputQueryWizardPage;
  DbMode: TInputOptionWizardPage;

function JsonEsc(S: String): String;
begin
  Result := S;
  StringChangeEx(Result, '\', '\\', True);
  StringChangeEx(Result, '"', '\"', True);
end;

{ ===================== 3.14: kreator na pełnym ekranie ===================== }
function GetSystemMetrics(nIndex: Integer): Integer;
  external 'GetSystemMetrics@user32.dll stdcall';
function SetTimer(hWnd, nIDEvent, uElapse, lpTimerFunc: LongWord): LongWord;
  external 'SetTimer@user32.dll stdcall';
function KillTimer(hWnd, uIDEvent: LongWord): BOOL;
  external 'KillTimer@user32.dll stdcall';

var
  FullScreenTimer: LongWord;

{ Wywoływane przez timer, aż okno kreatora będzie widoczne (Inno Setup ustala rozmiar okna dopiero przy pokazaniu):
  najpierw okno na cały obszar roboczy ekranu (bez paska zadań), potem maksymalizacja. Kreator jest skalowalny
  (WizardResizable) — strony, listy i pola rozciągają się na cały ekran. }
procedure FullScreenTick(Wnd: LongWord; Msg: LongWord; IdEvent: LongWord; Time: LongWord);
var W, H: Integer;
begin
  if not WizardForm.Visible then Exit;
  KillTimer(0, FullScreenTimer); FullScreenTimer := 0;
  { Inno Setup ogranicza skalowalne okno do 150% rozmiaru bazowego — bez limitu okno wypełnia cały ekran }
  WizardForm.Constraints.MaxWidth := 0; WizardForm.Constraints.MaxHeight := 0;
  W := GetSystemMetrics(16);                              { SM_CXFULLSCREEN: szerokość obszaru roboczego }
  H := GetSystemMetrics(17) + GetSystemMetrics(4);        { SM_CYFULLSCREEN + SM_CYCAPTION: wysokość obszaru roboczego }
  if (W > WizardForm.Width) and (H > WizardForm.Height) then begin
    WizardForm.Left := 0; WizardForm.Top := 0;
    WizardForm.Width := W; WizardForm.Height := H;
  end;
  SendMessage(WizardForm.Handle, $0112, $F030, 0);        { WM_SYSCOMMAND, SC_MAXIMIZE }
end;

procedure FullScreenWizard();
begin
  FullScreenTimer := SetTimer(0, 0, 40, CreateCallback(@FullScreenTick));
end;

procedure InitializeWizard();
var V: String;
begin
  FullScreenWizard();
  { strona „Baza danych”: wybór miejsca, a dla istniejącego serwera — druga strona z adresem i hasłami }
  DbMode := CreateInputOptionPage(wpSelectTasks, CustomMessage('DbTitle'), CustomMessage('DbModeSub'), CustomMessage('DbModeDesc'), True, False);
  DbMode.Add(CustomMessage('DbModeLocal'));
  DbMode.Add(CustomMessage('DbModeServer'));
  DbMode.Add(CustomMessage('DbSqlite'));
  DbMode.SelectedValueIndex := 0;
  DbMode.SubCaptionLabel.Anchors := [akLeft, akTop, akRight];
  DbPage := CreateInputQueryPage(DbMode.ID, CustomMessage('DbTitle'), CustomMessage('DbSub'), CustomMessage('DbDesc'));
  DbPage.Add(CustomMessage('DbHost'), False);
  DbPage.Add(CustomMessage('DbPort'), False);
  DbPage.Add(CustomMessage('DbName'), False);
  DbPage.Add(CustomMessage('DbUser'), False);
  DbPage.Add(CustomMessage('DbPass'), True);
  DbPage.Add(CustomMessage('DbAdmin'), False);
  DbPage.Add(CustomMessage('DbAdminPass'), True);
  DbPage.SubCaptionLabel.Anchors := [akLeft, akTop, akRight];
  V := EnvValue('DB_HOST'); if V = '' then V := '127.0.0.1'; DbPage.Values[0] := V;
  V := EnvValue('DB_PORT'); if V = '' then V := '5432'; DbPage.Values[1] := V;
  V := EnvValue('DB_NAME'); if V = '' then V := 'resinvest'; DbPage.Values[2] := V;
  V := EnvValue('DB_USER'); if V = '' then V := 'resinvest_app'; DbPage.Values[3] := V;
  DbPage.Values[5] := 'postgres';
  MailPage := CreateInputQueryPage(DbPage.ID, CustomMessage('MailTitle'), CustomMessage('MailSub'), CustomMessage('MailDesc'));
  MailPage.Add(CustomMessage('MailHost'), False);
  MailPage.Add(CustomMessage('MailPort'), False);
  MailPage.Add(CustomMessage('MailUser'), False);
  MailPage.Add(CustomMessage('MailPass'), True);
  MailPage.Add(CustomMessage('MailApp'), False);
  { opis nad polami rozciąga się razem z oknem (kreator na pełnym ekranie) }
  MailPage.SubCaptionLabel.Anchors := [akLeft, akTop, akRight];
  { wartości z wariantu instalacji; przy aktualizacji — z istniejącego server.env }
  V := EnvValue('SMTP_HOST'); if V = '' then V := '{#EditionSmtpHost}'; MailPage.Values[0] := V;
  V := EnvValue('SMTP_PORT'); if V = '' then V := '{#EditionSmtpPort}'; MailPage.Values[1] := V;
  V := EnvValue('SMTP_USER'); if V = '' then V := '{#EditionSmtpUser}'; MailPage.Values[2] := V;
  V := EnvValue('APP_URL'); if V = '' then V := 'http://' + Lowercase(GetComputerNameString()) + ':{#ServerPort}'; MailPage.Values[4] := V;
end;

{ Strona tylko dla serwera i tylko wtedy, gdy poczta nie jest jeszcze ustawiona (aktualizacja jej nie zmienia) }
function ShouldSkipPage(PageID: Integer): Boolean;
begin
  Result := False;
  if (MailPage <> nil) and (PageID = MailPage.ID) then
    Result := (not WizardIsComponentSelected('server')) or (EnvValue('SMTP_PASS') <> '');
  { strona „Baza danych” tylko dla serwera i tylko wtedy, gdy serwer nie pracuje jeszcze na PostgreSQL }
  if (DbMode <> nil) and (PageID = DbMode.ID) then
    Result := (not WizardIsComponentSelected('server')) or (Lowercase(EnvValue('DB_DRIVER')) = 'postgres');
  if (DbPage <> nil) and (PageID = DbPage.ID) then
    Result := (not WizardIsComponentSelected('server')) or (Lowercase(EnvValue('DB_DRIVER')) = 'postgres') or (DbMode.SelectedValueIndex <> 1);
end;

function NextButtonClick(CurPageID: Integer): Boolean;
begin
  Result := True;
  if (DbPage <> nil) and (CurPageID = DbPage.ID) then
    if (Trim(DbPage.Values[0]) = '') or ((DbPage.Values[4] = '') and (DbPage.Values[6] = '')) then begin
      MsgBox(CustomMessage('DbNeed'), mbError, MB_OK);
      Result := False;
      Exit;
    end;
  if (MailPage <> nil) and (CurPageID = MailPage.ID) and (MailPage.Values[3] <> '') then
    if (Trim(MailPage.Values[0]) = '') or (Pos('@', MailPage.Values[2]) = 0) then begin
      MsgBox(CustomMessage('MailNeedUser'), mbError, MB_OK);
      Result := False;
    end;
end;

{ Miejsce danych: wybór w kreatorze albo /DBMODE=local|sqlite. Cicha aktualizacja bez parametru nie zmienia bazy.
  „keep” = serwer pracuje już na PostgreSQL (odświeżenie usługi bazy z instalatora; zewnętrzny serwer bez zmian). }
function DbChoice(): String;
begin
  if Lowercase(EnvValue('DB_DRIVER')) = 'postgres' then begin Result := 'keep'; Exit; end;
  Result := Lowercase(ExpandConstant('{param:DBMODE|}'));
  if Result <> '' then Exit;
  if WizardSilent() then begin if WasInstalled then Result := 'sqlite' else Result := 'local'; Exit; end;
  case DbMode.SelectedValueIndex of
    0: Result := 'local';
    1: Result := 'server';
  else Result := 'sqlite';
  end;
end;

{ Po skopiowaniu plików: PostgreSQL 17 z instalatora (serwer: --pg-setup) albo połączenie z istniejącym serwerem (--db-setup),
  zapis server.env i przeniesienie danych z SQLite. Hasła trafiają do pliku w folderze tymczasowym instalatora (usuwany od razu),
  nie do wiersza poleceń. Każdy błąd zostawia serwer na dotychczasowej bazie. }
procedure SaveDbSettings();
var J, R: TArrayOfString; F, Res, Msg, Mode: String; Code, I: Integer;
begin
  Mode := DbChoice();
  if Mode = 'sqlite' then Exit;
  F := ExpandConstant('{tmp}\db-setup.json');
  Res := ExpandConstant('{tmp}\db-setup.txt');
  WizardForm.StatusLabel.Caption := CustomMessage('DbBusy');
  SetArrayLength(J, 1);
  if Mode = 'server' then
    J[0] := '{"mode":"postgres","host":"' + JsonEsc(Trim(DbPage.Values[0])) + '","port":"' + JsonEsc(Trim(DbPage.Values[1])) +
      '","database":"' + JsonEsc(Trim(DbPage.Values[2])) + '","user":"' + JsonEsc(Trim(DbPage.Values[3])) + '","password":"' + JsonEsc(DbPage.Values[4]) +
      '","adminUser":"' + JsonEsc(Trim(DbPage.Values[5])) + '","adminPassword":"' + JsonEsc(DbPage.Values[6]) + '","resultFile":"' + JsonEsc(Res) + '"}'
  else begin
    J[0] := '{"resultFile":"' + JsonEsc(Res) + '"}';
    if NeedsVcRuntime() and FileExists(ExpandConstant('{tmp}\VC_redist.x64.exe')) then begin
      Exec(ExpandConstant('{tmp}\VC_redist.x64.exe'), '/install /quiet /norestart', '', SW_HIDE, ewWaitUntilTerminated, Code);
      Log('Visual C++ Runtime: kod ' + IntToStr(Code));
    end;
  end;
  SaveStringsToUTF8File(F, J, False);
  if Mode = 'server' then Code := RiwServer('--db-setup "' + F + '"') else Code := RiwServer('--pg-setup "' + F + '"');
  DeleteFile(F);
  Msg := '';
  if LoadStringsFromFile(Res, R) then
    for I := 0 to GetArrayLength(R) - 1 do Msg := Msg + R[I] + #13#10;
  DeleteFile(Res);
  Log('Baza danych (' + Mode + '), kod ' + IntToStr(Code) + ': ' + Msg);
  if Code <> 0 then SuppressibleMsgBox(Msg + #13#10 + CustomMessage('DbFailed'), mbError, MB_OK, IDOK)
  else if (Mode <> 'keep') and (not WizardSilent()) then MsgBox(Msg, mbInformation, MB_OK);
end;

{ Usługa serwera: start razem z systemem (zadanie „autostart”), dostęp do folderu danych tylko dla systemu, administratorów
  i konta usługi, uruchomienie i sprawdzenie, że serwer odpowiada }
procedure StartServer();
var L: TArrayOfString; Mode: String; Code: Integer;
begin
  WizardForm.StatusLabel.Caption := CustomMessage('SvcBusy');
  if EnvValue('APP_URL') <> '' then begin
    SetArrayLength(L, 1); L[0] := EnvValue('APP_URL');
    SaveStringsToFile(ExpandConstant('{app}\config\adres-serwera.txt'), L, False);
  end;
  if WizardIsTaskSelected('autostart') then Mode := 'auto' else Mode := 'manual';
  Code := Svc('app-install ' + Mode);
  Log('Usługa ResInvestERP: kod ' + IntToStr(Code));
  if Code = 0 then begin
    Code := Svc('protect ResInvestERP "' + ExpandConstant('{commonappdata}\ResInvestERP') + '"');
    Log('Uprawnienia folderu danych: kod ' + IntToStr(Code));
    Code := Svc('start ResInvestERP');
    if Code = 0 then Code := RiwServer('--wait-ready 90');
  end;
  Log('Serwer odpowiada: kod ' + IntToStr(Code));
  if Code <> 0 then SuppressibleMsgBox(CustomMessage('SvcFailed'), mbError, MB_OK, IDOK);
end;

{ Po skopiowaniu plików: zapis do server.env przez serwer (--mail-setup) i wiadomość testowa na adres skrzynki.
  Hasło trafia do pliku w folderze tymczasowym instalatora (usuwany od razu), nie do wiersza poleceń. }
procedure SaveMailSettings();
var J, R: TArrayOfString; F, Res, Node, Srv, Data, Msg: String; Code, I: Integer;
begin
  if (MailPage = nil) or WizardSilent() or (not WizardIsComponentSelected('server')) then Exit;
  if (MailPage.Values[3] = '') then Exit;
  Node := ExpandConstant('{app}\runtime\node.exe');
  Srv := ExpandConstant('{app}\server\riw-server.mjs');
  Data := ExpandConstant('{commonappdata}\ResInvestERP');
  F := ExpandConstant('{tmp}\mail-setup.json');
  Res := ExpandConstant('{tmp}\mail-setup.txt');
  SetArrayLength(J, 1);
  J[0] := '{"host":"' + JsonEsc(Trim(MailPage.Values[0])) + '","port":"' + JsonEsc(Trim(MailPage.Values[1])) + '","user":"' + JsonEsc(Trim(MailPage.Values[2])) +
    '","pass":"' + JsonEsc(MailPage.Values[3]) + '","appUrl":"' + JsonEsc(Trim(MailPage.Values[4])) + '","test":true,"resultFile":"' + JsonEsc(Res) + '"}';
  SaveStringsToUTF8File(F, J, False);
  WizardForm.StatusLabel.Caption := CustomMessage('MailBusy');
  Exec(Node, '--disable-warning=ExperimentalWarning "' + Srv + '" --data "' + Data + '" --mail-setup "' + F + '"', ExpandConstant('{app}'), SW_HIDE, ewWaitUntilTerminated, Code);
  DeleteFile(F);
  Msg := '';
  if LoadStringsFromFile(Res, R) then
    for I := 0 to GetArrayLength(R) - 1 do Msg := Msg + R[I] + #13#10;
  DeleteFile(Res);
  Msg := Msg + #13#10 + CustomMessage('MailLater');
  if Code = 0 then MsgBox(Msg, mbInformation, MB_OK) else MsgBox(Msg, mbError, MB_OK);
end;

procedure CurStepChanged(CurStep: TSetupStep);
begin
  if CurStep = ssPostInstall then begin
    if WizardIsComponentSelected('server') then begin
      SaveDbSettings();
      SaveMailSettings();
      StartServer();
    end;
  end;
end;
