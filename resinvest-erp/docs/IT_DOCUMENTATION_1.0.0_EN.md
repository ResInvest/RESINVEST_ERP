# ResInvest ERP 1.0.0 — technical documentation for the IT department

Response to the document “Application and server infrastructure requirements”.
Status as of 26 December 2026, software version **1.0.0**. Author: Mateusz Roesner.

This document describes the software as it actually is. Anything the software does not have yet, or that needs
a decision by the IT department, is clearly marked in chapter 6 “Limitations and recommendations”.

Note on terms: Polish warehouse document codes are kept as they appear in the software:
**PZ** — goods receipt, **WZ** — goods issue, **PW** — production receipt (production slip),
**MM** — inter-warehouse transfer. File and folder names (e.g. `skany` = scans, `backups\skany`,
`przed-aktualizacja-<version>` = before-update) are given exactly as they exist on the server.

---

## 1. Application overview

### 1.1 Purpose and functions

ResInvest ERP is a warehouse and trading system for wood biomass (timber, wood chips, agricultural products) in the
RiC Zabrze, RiC Brąszewice, RiC Rokitki and RiC Trzcianka warehouses. Main functions:

| Area | Functions |
|---|---|
| Warehouse documents | purchase (PZ), wood-chip production (PW / production slip), sale (WZ), direct sale from the forest, MM transfers (in transit → receipt), stock-taking with month-end closing |
| Corrections | corrections and cancellations of documents with a reason; documents are never deleted, every change stays in the history |
| Transport | own fleet, external carriers, rail; trips, haulage slips, costs |
| Weighbridge | readings from the RHEWA 82c weighbridge indicator, cameras, weighing slips |
| Reports | daily, weekly, monthly, yearly; stock, turnover, fleet; RiC PL group report (CEE delivery system layout); export to XLSX, CSV, PDF, printing, sending by e-mail |
| Documents | scans of PZ / WZ / MM / slips attached to documents, generator of purchase orders and transport orders on company letterhead |
| Planning | purchase planner, storage yard plan, train schedule, loading simulation |
| EUDR | due diligence documentation for raw timber (data prepared for TRACES) |
| Administration | accounts, roles and permissions, warehouse assignment, audit log, backups, data import / export |

The user interface is available in three languages: Polish, Czech and English. It works on desktop, tablet and phone
(responsive layout, Android app).

### 1.2 Technologies

| Layer | Technology |
|---|---|
| Server | **Node.js 24 LTS** (JavaScript, ES modules), built-in `node:http` module; no web framework |
| Database | **PostgreSQL 17** (company mode, included in the installer; the company's own PostgreSQL server from version 14) or **SQLite** built into Node.js (`node:sqlite`, single-workstation / fallback mode) |
| Client | a single HTML5 + JavaScript page (no framework, no resources loaded from the internet), runs in the browser |
| Mobile app | Android (WebView with the same program), downloaded from the company server |
| Installer | Inno Setup (Windows x64), bundles Node.js 24, PostgreSQL 17 and the Visual C++ libraries, each verified with a SHA-256 checksum; the server and the database run as Windows services |
| Tests | `node:test` (unit and server tests), Playwright / Chromium (user interface tests) |

Design principle: one business-rule engine (`app/src/engine.js` and modules) runs both on the server and in the
browser, so the rules (stock levels, permissions, warehouse isolation) are enforced **on the server** for every
operation.

### 1.3 Development and test status

The software is functionally complete for the scope listed in section 1.1 and has passed automated tests:

| Test type | Result (26 Dec 2026, Node.js 24.24.0, PostgreSQL 17.12) |
|---|---|
| Unit tests (engine, rules, reports) | 270 / 270 |
| Server tests (login, 2FA, HTTPS, backups, e-mail, updates, weighbridge, EUDR) | 112 / 112 |
| PostgreSQL 17 tests (database creation, migration, resilience, concurrency) | 58 / 58 |
| Browser user-interface tests (14 suites) | 651 / 651 |
| Load test on PostgreSQL 17 | 40 concurrent workstations, 3,561 requests, **0 errors**, data consistency confirmed |
| Automated security test | **64 / 64** checks passed |
| Installer and Windows services | tested under Wine on Linux, **not yet on real Windows** (chapter 6) |

Measurement details: `docs/TESTY_1.0.0.md` (in Polish).

The software **has not yet been through a production pilot** in the company, nor a penetration test by an independent
firm. A pilot period in one warehouse is recommended before rolling out to all of them (section 5.4).

### 1.4 Documentation

In the software repository (`resinvest-erp/`); documents other than this one are in Polish:

| Document | Contents |
|---|---|
| `README.md` | description of the software, installation, version history |
| `docs/IT_DOCUMENTATION_1.0.0_EN.md` | this document (Polish version: `docs/DOKUMENTACJA_IT_1.0.0.md`) |
| `docs/ARCHITEKTURA.md` | layers, folder structure, operation flow |
| `docs/POSTGRESQL.md` | PostgreSQL database: installation, migration from SQLite, backups, rollback |
| `docs/SECURITY.md`, `docs/AUTHENTICATION.md`, `docs/USERS_AND_ROLES.md` | security, login, roles |
| `docs/EMAIL_SETUP.md` | e-mail configuration (SMTP / Resend) |
| `docs/AKTUALIZACJE.md` | update procedure |
| `docs/WYDAJNOSC.md`, `docs/TESTY_1.0.0.md` | performance and test results |
| `docs/WAGA.md`, `docs/EUDR.md`, `docs/ZAMOWIENIA.md` | modules: weighbridge, EUDR, orders |
| `.env.example` | every server configuration variable with a description (no passwords) |

---

## 2. Infrastructure requirements

### 2.1 Operating system

| Option | System | Notes |
|---|---|---|
| **Recommended (installer)** | **Windows Server 2019 / 2022 / 2025** or Windows 10 / 11, **64-bit** | the `.exe` installer needs administrator rights; Node.js 24 and PostgreSQL 17 are included in the installer |
| Possible (without installer) | Linux x64, e.g. Ubuntu Server 22.04 / 24.04, Debian 12 | Node.js ≥ 24 from nodejs.org or the NodeSource repository; manual start (section 5.2.6). The software is built and tested on Linux |

Clients: a current version of **Chrome, Edge or Firefox** (Windows, macOS, Linux), Safari on iPad, the app on
Android 8+. Nothing needs to be installed on the workstations.

### 2.2 CPU, RAM, disk

The requirements are based on the load tests (test machine: 4 vCPU Xeon 2.1 GHz, 16 GB RAM).

| Item | Minimum (up to 10 users) | Recommended (up to 40 concurrent users) |
|---|---|---|
| CPU | 2 vCPU | 4 vCPU |
| RAM (application server + PostgreSQL on the same machine) | 4 GB | 8 GB |
| System disk | 40 GB | 60 GB |
| Data disk (database, scans, backups) | 50 GB | **200 GB, SSD** |

Disk estimate: a database with about 3,000 documents takes about 20 MB. Most of the space is used by **scans and
photos** (usually 0.3–3 MB per file). At 300 scans a month averaging 1 MB this is about 3.6 GB a year, and about
7 GB a year including the copy in `backups/skany`. Database backups: daily, kept for 30 days.

The server keeps the current data state in the process memory (fast reads), so RAM usage grows with the amount of data.
With about 3,000 operations the full state sent to the browser is about 7 MB.

### 2.3 Database

| | Company mode (recommended) | Fallback / single-workstation mode |
|---|---|---|
| Engine | **PostgreSQL 17** (17.12 in the installer) or the company's own PostgreSQL 14+ server | SQLite (built into Node.js, nothing to install) |
| Location | the same server (`C:\ProgramData\ResInvestERP-DB\17`, service `ResInvestERP-DB`) or a separate database server on the network | file `C:\ProgramData\ResInvestERP\resinvest.sqlite` |
| Account | dedicated account `resinvest_app` **without administrator rights**, database `resinvest` | — |
| Encoding | UTF-8 | UTF-8 |
| Connection | bundled database: `127.0.0.1` only, first free port from 5432; separate server: TCP 5432, optional TLS (`DB_SSL`, `DB_SSL_CA`) | local file, WAL mode, `synchronous=FULL` |

The installer has a “Database” page with three options:

1. **PostgreSQL 17 on this computer** (default). The installer creates the database, the application account and the
   Windows service. Passwords are random: the application account's in `server.env`, the database administrator's in
   `C:\ProgramData\ResInvestERP-DB\administrator-bazy.env` (both readable only by administrators and the service account).
2. **An existing company PostgreSQL server.** With the administrator password entered once, the installer creates the
   application account and database. That password is **not stored**.
3. **Without PostgreSQL** (SQLite, single-workstation mode).

On an update, data from SQLite is moved with a consistency check of every table, and only then does the server switch to
PostgreSQL. A failure at any step leaves the program on its current database. Table structure: section 5.3.3.

### 2.4 Architecture

A **client–server web application** (browser ↔ HTTP server on the company network). Details and diagram: section 5.1.

- Server: a single Node.js process (Windows service `ResInvestERP`, starts with the system, no user login needed). It handles the API, sessions, backups and e-mail, and serves
  the program.
- Client: the program opened in a browser at the server address, e.g. `http://erp-server:8080`.
- Live updates: Server-Sent Events (over the same HTTP connection). Synchronisation sends only the changes since the
  last revision.
- There is also a local (offline) single-workstation mode with data kept in the browser. It is meant for training and
  demonstrations, **not for company work**.

### 2.5 Network, ports and protocols

| Connection | Direction | Port / protocol | Required |
|---|---|---|---|
| Browsers and Android app → application server | inbound | **TCP 8080**, HTTP (HTTPS once a certificate is configured); port configurable in `config\server.config.json` | yes |
| Application server → PostgreSQL | internal | TCP 5432 | yes (company mode) |
| Server → mail server (invitations, password reset, report sending) | outbound | SMTP 465 (SSL) or 587 (STARTTLS), or HTTPS 443 (Resend) | recommended |
| Server → RHEWA 82c weighbridge indicator | outbound | TCP (port of the indicator's Ethernet card / RS-232→Ethernet converter) or a COM port | only with the weighbridge module |
| Server → weighbridge cameras | outbound | HTTP/HTTPS (fetching a picture from the camera) | only with the weighbridge module |
| Backup → network share | outbound | SMB 445 (`BACKUP_COPY_TO`) | recommended |

The software **does not need internet access** to work (it uses no CDN or external services).
Internet access is needed only to send e-mail through an external mail server.

The installer can add a Windows Firewall rule for port 8080 (domain and private profiles). Access from outside the
company network only through a **VPN** (e.g. FortiVPN) or a reverse proxy with HTTPS. The server should not be exposed
directly to the internet.

### 2.6 Number of users and access

- **40 workstations working at the same time** were tested (writes, reads, scan uploads): 0 errors. The median time
  to save a document is 15–20 ms, and 95% of requests complete in under 150 ms.
- Expected use: from a dozen to several dozen employees (warehouse staff in 4 warehouses, managers, administration,
  accounting / audit in read-only mode).
- Access: browser on the company network or through the VPN, Android app (downloaded from the server:
  `/aplikacja/ResInvestERP_Android.apk`).
- Login with a company e-mail address and password. Accounts are created by the program administrator (e-mail
  invitation), or an employee registers and the administrator approves the account.

### 2.7 Cloud or on-premises

The software works in both setups. On Windows everything is in the installer; on Linux Node.js 24 and PostgreSQL 17 are needed:

| Option | Notes |
|---|---|
| **On-premises server / virtual machine on the company network** (recommended) | simplest access to the weighbridge, cameras and network shares; remote users through the VPN |
| Virtual machine in the cloud (Azure, AWS, OVH, etc.) | possible. Requires HTTPS and access through the VPN. The weighbridge at the warehouse then connects through the **weighbridge bridge** (`ResInvestERP-LacznikWagi.cmd`), which sends readings to the server with a token. PostgreSQL can be a managed service (e.g. Azure Database for PostgreSQL) |

The software is not a SaaS service and does not require an account with any provider.

---

## 3. Security

### 3.1 Authentication and permissions

| Mechanism | Details |
|---|---|
| Login | company e-mail address (from allowed domains) and password |
| Passwords | **scrypt** hash with salt (server); at least 8 characters, letters and digits, must not contain the login; the initial password must be changed at first login |
| Lockout | account locked for 15 min after 5 wrong passwords; limit of 40 login attempts per 15 min from one IP address; the same message for a wrong password and a non-existent account |
| Second factor (2FA) | one-time TOTP codes from a phone app (Microsoft / Google Authenticator) and backup codes; enabled by the user in their profile, works without internet access. An administrator can disable it when a phone is lost |
| Initial password | until it is changed, it works only on the server computer and is rejected from any other computer |
| Session | random token (≥ 256 bits) in an `HttpOnly`, `SameSite=Strict` cookie (also `Secure` with HTTPS); only a hash of the token is stored in the database; expires after 30 min of inactivity and after 12 h at most |
| CSRF | the `X-RIW` application header and a matching `Origin` header are required for every write |
| E-mail links | invitation valid 72 h, password reset 1 h, address confirmation 48 h; single-use, only a hash is stored |
| Roles | Administrator, Manager, Storekeeper, Observer (read-only), Auditor (read-only and audit log); 40 fine-grained permissions that the administrator can change |
| Warehouse isolation | a user sees and changes data only of the warehouses assigned to them. The **server** filters the data before sending it and rejects operations on other warehouses |

Login through Microsoft 365 / Google (SSO) is **not available yet** (chapter 6).

### 3.2 Data processed

| Category | Examples |
|---|---|
| Trading and warehouse data | PZ / WZ / MM / PW documents, quantities, prices, costs, stock levels, stock-takings, corrections |
| Business partners | company name, tax ID (NIP), address, phone, contact e-mail, forest districts |
| Transport | vehicles, registration numbers, drivers (first and last name), carriers, trips |
| Employees (accounts) | first and last name, e-mail, role, warehouse, password hash, login history with IP address |
| Files | document scans, weighbridge camera photos (registration numbers, load) |
| Log | change history (who, when, what changed, state before and after) |

The software does not process special categories of personal data (GDPR Art. 9) or payment data. Personal data is
limited to contact and work-related data, so the IT department / Data Protection Officer should add the system to the
record of processing activities.

### 3.3 Data protection and encryption

| Area | Status |
|---|---|
| User passwords | scrypt with salt; passwords are never stored or logged in plain text |
| Integration passwords and keys (e-mail, database, weighbridge, cameras) | only in `C:\ProgramData\ResInvestERP\server.env` on the server; never sent to the browser or stored in the code repository |
| Transport | HTTPS built into the server: one command (Start menu → HTTPS) creates a company CA and a server certificate; your own certificate (`TLS_CERT` / `TLS_KEY`) or a reverse proxy (IIS / nginx) can be used instead. **Without a certificate the server runs over HTTP**, which is acceptable only on a trusted LAN or through the VPN |
| PostgreSQL connection | optional TLS (`DB_SSL=require`, `DB_SSL_CA`) |
| Data at rest | the data and database folders are accessible only to administrators and the service account (NTFS permissions set by the installer). The database on the server disk is **not encrypted by the software**; BitLocker / LUKS is recommended |
| Second copy outside the server | once a key is set (`BACKUP_KEY`, Start menu), database and scan copies are written to the share encrypted with AES-256-GCM. The key must be kept outside the server: without it the copies cannot be read |
| Backup verification | every database backup is opened and checked after it is written (integrity, checksums, log chain); a failure is shown in the program and in the log |
| Service accounts | the server and database services run under separate accounts without administrator rights |
| Integrity | change log with a **SHA-256** hash chain and state checksums; checked with the `--check` command (`ResInvestERP-Kontrola.cmd`) |
| Audit history | there is no command that deletes the log; documents are never deleted (only cancelled / corrected with a reason); importing a backup keeps the earlier audit entries |
| User-uploaded files | scan type detected from the file content (PDF, JPG, PNG, WEBP, HEIC, TIFF), limit of 25 MB per file and 80 scans per document, file names assigned by the server (no path traversal) |
| HTTP headers | Content-Security-Policy with no external sources, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer` |

### 3.4 Security testing

An **internal automated security test** was carried out (`tools/pentest.mjs`, 64 checks, all passed): access without
login, server takeover through the setup endpoint, CSRF, warehouse isolation (IDOR), privilege escalation, audit
history protection, path traversal, HTML / SQL injection, oversized requests, headers, sessions after logout,
password lockout, per-IP attempt limit, account enumeration. The test found one vulnerability (importing a backup
erased the earlier audit history), which was fixed in 1.0.0. A separate suite, `tests/security100.test.mjs`, covers 2FA,
backup encryption, HTTPS, trusted proxies and the initial password.

A penetration test by an independent firm and a scan of the target infrastructure **have not been carried out**.
We recommend such a test before the software is made available outside the company network.
Results: `docs/TESTY_1.0.0.md`.

### 3.5 Vulnerabilities and updates

- **Dependencies:** the software has only one external library, the PostgreSQL driver `pg`, with 13 supporting
  packages (MIT / ISC licences). Everything else is built into Node.js. The small number of dependencies reduces the
  attack surface. Checked with `npm audit` for every release build.
- **Node.js:** the installer contains Node.js 24 LTS (currently 24.24.0) verified with a SHA-256 checksum. Node.js security
  fixes are delivered with a new software installer (versions in `tools/fetch-runtime.mjs`). The 24 LTS line is supported
  until April 2028.
- **PostgreSQL 17** (currently 17.12) from the installer is updated together with the software (17.x releases need no data
  migration); version 17 is supported until November 2029. The company's own PostgreSQL server and Windows are updated by
  the IT department.
- **Software:** a new version comes as a new installer. In-place update: the installer stops the server, makes a
  `przed-aktualizacja-<version>` backup, does not remove any data, and does not allow an older version to be installed
  over a newer database (section 5.4.3).
- Vulnerability reports go to the author of the software. The fix goes to the repository and reaches the company as a
  new installer with release notes in `README.md`.

---

## 4. Operation and maintenance

| Task | How | Frequency |
|---|---|---|
| Database backup | automatically at 2:00 to `C:\ProgramData\ResInvestERP\backups` (30 days), second copy to a network share (`BACKUP_COPY_TO`); manually: `ResInvestERP-Kopia.cmd` | daily |
| Scan backup | each scan is copied immediately to `backups\skany` (and to the share, if configured) | continuous |
| PostgreSQL backup | the server writes its own backups (a `.sqlite` file in the server format, independent of the PostgreSQL version); in addition, `pg_dump` / a virtual machine backup according to IT policy is recommended | daily |
| Integrity check | `ResInvestERP-Kontrola.cmd` (`--check`): checksums and hash chain | weekly and after a failure |
| Restore test | restoring a backup on a test machine (`--restore`) | quarterly |
| Monitoring | `GET /api/health` (JSON: running, version, database type, integrity); logs in `C:\ProgramData\ResInvestERP\logs` | continuous |
| E-mail | sending queue with retries, preview in the program (Administration → Mail) | as needed |
| Accounts | creating / locking accounts, password reset (in the program or with `ResInvestERP-ResetHasla.cmd`) | as needed |
| Month-end closing | stock-taking and closing the period in the program (automatic reminder) | monthly |

---

## 5. Documentation

### 5.1 Technical architecture

```
 Workstations (browser, Android phone)                 Company server (Windows Server / Linux)
 ┌──────────────────────────────┐   HTTP(S) :8080     ┌───────────────────────────────────────────────┐
 │ ResInvest_ERP.html           │ ◀────────────────▶  │ ResInvest ERP Server (Node.js 24, 1 process)  │
 │  · UI in PL / CS / EN        │   JSON API + SSE    │  · /api/* API, sessions, CSRF, limits         │
 │  · rule engine (copy)        │                     │  · rule engine (engine.js) — validation       │
 │  · no data on local disk     │                     │  · warehouse isolation, permissions           │
 └──────────────────────────────┘                     │  · backups, e-mail, scans, weighbridge        │
                                                      └───────┬────────────┬──────────────┬───────────┘
                                                              │ TCP 5432   │ files        │ SMTP / HTTPS
                                                      ┌───────▼──────┐ ┌───▼──────────┐ ┌─▼────────────┐
                                                      │ PostgreSQL   │ │ ProgramData\ │ │ mail server  │
                                                      │ db resinvest │ │ scans, backup│ └──────────────┘
                                                      └──────────────┘ │ logs, .env   │
                                                                       └──────────────┘
                                 RHEWA 82c weighbridge (TCP / COM / bridge) · cameras (HTTP) — optional
```

Flow of a single operation: the browser sends a command (e.g. `op.commit`) → the server checks the session,
permission and warehouse → the engine validates the rules (stock cannot go negative, the document must be complete)
→ save in a single transaction (data + log entry with a SHA-256 hash) → the other workstations receive the change
through SSE.

Writes are queued (one write at a time), so two people cannot overwrite each other's data. Test: 60 simultaneous
writes, all correct.

Installation layout (Windows):

| Path | Contents |
|---|---|
| `C:\Program Files\ResInvest ERP\` | program: `server\`, `app\`, `runtime\` (`node.exe`, `riw-service.exe`), `pgsql\` (PostgreSQL 17), `node_modules\` (PostgreSQL driver), `config\server.config.json`, `.cmd` scripts |
| `C:\ProgramData\ResInvestERP\` | **data**: `server.env` (passwords and keys), `resinvest.sqlite` (SQLite mode), `skany\` (scans), `backups\`, `logs\`, `mail-outbox\`, `tls\` (certificates) |
| `C:\ProgramData\ResInvestERP-DB\` | bundled PostgreSQL 17 database (`17\`) and the database administrator password |

The data in `ProgramData` is not removed on update or uninstall.

### 5.2 Installation and configuration

#### 5.2.1 Preparation

1. A Windows Server x64 machine (sections 2.1–2.2) with a static IP address or a DNS name (e.g. `erp.resinvest.local`).
2. PostgreSQL does not have to be installed: version 17 is in the installer. Only if the database is to run on another
   company server, have its address and the `postgres` account password ready.
3. Mail server details (company SMTP: host, port, account, password) or a Resend key.
4. Optional: a TLS certificate (PEM) for the server name, a network share for backups, the weighbridge indicator
   address.

#### 5.2.2 Installer

Installer: `ResInvestERP_SerwerFirma.exe` (company edition, limited to `@resinvest.group` addresses).
Other editions: `ResInvestERP_GoogleSerwer.exe`, `ResInvestERP_SerwerNoLimit.exe`. All of them share the same
identifier, so they update in place.

1. Run the installer as administrator and select the **Multi-user server** component.
2. Tasks: “Allow access from the local network” (firewall rule for TCP 8080) and “Start the server
   together with Windows” (a service, on by default, see 5.2.5).
3. **Database** page: “PostgreSQL 17 on this computer” (default, no further questions). For an existing server enter its
   address, port `5432`, database `resinvest`, account `resinvest_app` (empty password = the installer generates a strong
   one) and the PostgreSQL administrator login and password (used once, not stored).
4. **E-mail** page: host, port, encryption (SSL 465 / STARTTLS 587), account and password. The password is stored only
   in `server.env`. E-mail can also be set up later in the program (Mail → E-mail settings).
5. After installation, **on the server computer**, open `http://localhost:8080` and sign in with the initial administrator
   account (`magazyn@resinvest.group`, initial password from the installation). The program forces a password change. Until
   then the initial password does not work from other computers.

Silent installation: `/VERYSILENT /DBMODE=local` (PostgreSQL 17) or `/DBMODE=sqlite`.

#### 5.2.3 Configuration files

| File | Contents |
|---|---|
| `C:\Program Files\ResInvest ERP\config\server.config.json` | port (`8080`), listen address (`0.0.0.0` = network, `127.0.0.1` = local only), sessions (30 min / 12 h), lockouts, backup time (2:00) and retention (30 days), TLS certificate paths |
| `C:\ProgramData\ResInvestERP\server.env` | `APP_URL`, `DB_DRIVER=postgres`, `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, `DB_PASSWORD`, `DB_SSL`, e-mail (`SMTP_*` / `RESEND_*`, `EMAIL_FROM`), `BACKUP_COPY_TO`, `BACKUP_KEY`, `TLS_CERT`, `TLS_KEY`, `TRUSTED_PROXIES`, `COMPANY_DOMAINS`, weighbridge (`SCALE_*`), cameras (`CAMERA_*`) |

Full list of variables with descriptions: `.env.example`. The installer restricts access to the data
folder (administrators and the service account). To change settings use Start menu → server settings
(`ResInvestERP-Ustawienia.cmd`); the server restarts after saving.

#### 5.2.4 HTTPS

**Option A, built-in (recommended).** Start menu → HTTPS (`ResInvestERP-HTTPS.cmd`, optionally with the server's DNS name).
The command creates in `C:\ProgramData\ResInvestERP\tls` a company CA certificate `urzad-ca.crt` (10 years, limited to the
server's names and addresses) and a server certificate (820 days), writes `TLS_CERT` / `TLS_KEY` to `server.env` and restarts
the server. Install `urzad-ca.crt` on the workstations as a trusted root certification authority (GPO). Running the command
again renews the server certificate with no changes on the workstations. The port stays the same and the address changes to
`https://`; `http://` requests are redirected.

**Option B, the company's own certificate.** Set `TLS_CERT` and `TLS_KEY` in `server.env` (PEM files, certificate with the
intermediate chain) and restart the server.

**Option C, reverse proxy.** IIS (ARR) or nginx on port 443, forwarding to `http://127.0.0.1:8080`, with
`"host": "127.0.0.1"` in `server.config.json`. `TRUSTED_PROXIES=127.0.0.1` (the proxy address) **must** be set in
`server.env`, and the proxy must send `X-Forwarded-For` and `X-Forwarded-Proto` and keep the `Host` header. Otherwise the
server rejects writes (`Origin` check) and counts all logins as one address. The proxy must not buffer `/api/events` (SSE).

In every option set `APP_URL=https://…` (the address used in e-mails). The session cookie then gets the `Secure` flag.

#### 5.2.5 Windows services (start together with the system)

| Service | Runs | Account |
|---|---|---|
| `ResInvestERP` | the application server (`riw-service.exe` → `node.exe`) | `NT SERVICE\ResInvestERP` (no administrator rights) |
| `ResInvestERP-DB` | the bundled PostgreSQL 17 | `NT SERVICE\ResInvestERP-DB` |

The services start with Windows, without anyone signing in. After a crash the server is restarted (after 5, 10, 30, 60 s).
Stopping the service ends the server without losing writes. Management: `services.msc` or `sc stop ResInvestERP` /
`sc start ResInvestERP`; log: `C:\ProgramData\ResInvestERP\logs\usluga.log`.

**Network share for backups.** The service cannot see a signed-in user's VPN connection or mapped drives. It connects to the
share with the computer account (`DOMAIN\SERVER$`), which needs write permission, or with a domain account set in
`services.msc` (give it write access to `C:\ProgramData\ResInvestERP`). When the share is unavailable, the local backup is
still made and copying to the share is retried every 2 hours without blocking the server.

After installing on the target server, test a machine restart: the program should be available from another computer without
anyone signing in to Windows.

#### 5.2.6 Linux (without installer)

```bash
# Node.js 24 LTS, PostgreSQL 17
sudo useradd -r -m -d /opt/resinvest-erp resinvest
sudo -u resinvest git clone <repository> /opt/resinvest-erp/app   # or unpack a release package
cd /opt/resinvest-erp/app/resinvest-erp && sudo -u resinvest npm ci --omit=dev && sudo -u resinvest npm run build
sudo mkdir -p /var/lib/resinvest-erp && sudo chown resinvest /var/lib/resinvest-erp
# /var/lib/resinvest-erp/server.env — as in section 5.2.3 (DB_DRIVER=postgres, …), permissions 600
```

systemd unit `/etc/systemd/system/resinvest-erp.service`:

```ini
[Unit]
Description=ResInvest ERP Server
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

`sudo systemctl enable --now resinvest-erp`. Backup to a share: a mounted directory given in `BACKUP_COPY_TO`.

### 5.3 Dependency list

#### 5.3.1 Software

| Component | Version | Licence | Provided by |
|---|---|---|---|
| Node.js (server runtime) | 24 LTS (installer: 24.24.0) | MIT | software installer |
| PostgreSQL | 17 (installer: 17.12); company's own server: 14+ | PostgreSQL License | software installer or IT department |
| Microsoft Visual C++ Redistributable x64 | 14.x | Microsoft licence | software installer (required by PostgreSQL) |
| SQLite | built into Node.js (`node:sqlite`) | public domain | — |
| Operating system | Windows Server 2019+ x64 / Linux x64 | — | IT department |
| Browser on workstations | Chrome / Edge / Firefox (current) | — | workstations |

#### 5.3.2 Software libraries (npm)

The only direct dependency: **`pg` 8.23.1** (PostgreSQL driver), loaded only in PostgreSQL mode.
Supporting packages of `pg`: `pg-pool` 3.14.0, `pg-protocol` 1.16.1, `pg-types` 2.2.0, `pg-connection-string` 2.14.1,
`pg-int8` 1.0.1, `pg-cloudflare` 1.4.1, `pgpass` 1.0.5, `postgres-array` 2.0.0, `postgres-bytea` 1.0.1,
`postgres-date` 1.0.7, `postgres-interval` 1.2.0, `split2` 4.2.0, `xtend` 4.0.2. All under the MIT or ISC licence,
versions locked in `package-lock.json`.

The program bundles the **jsQR 1.4.0** QR code decoder (Apache-2.0, `app/vendor/jsQR.LICENSE`).
Fonts and icons are embedded in the program file. The software does not download anything from the internet.

Tools used only for building and testing (not installed at the customer site): Playwright / Chromium, Inno Setup 6.4,
Wine (building the installer on Linux).

#### 5.3.3 Database — tables

| Table | Contents |
|---|---|
| `meta` | software version, schema, version-numbering epoch marker, 2FA settings of accounts |
| `state` | state header: revision, schema version, SHA-256 checksum |
| `rows` | business data stored as rows (collections: operations, ledger, business partners, products, warehouses, fleet, users, audit, plans, weighings…) with a checksum for each row |
| `journal` | log of every change: who, when, command, revisions, SHA-256 hash chain |
| `accounts` | password hashes (scrypt), lockouts, forced password change |
| `sessions` | sessions (token hash, IP, browser, expiry) |
| `tokens` | single-use links (invitation, reset, confirmation), hashes only |
| `login_log` | login history (successful / failed, IP) |
| `outbox` | e-mail sending queue with retries |

The SQLite and PostgreSQL schemas come from a single source (`server/db/schema.mjs`), which keeps both modes
consistent. Scan files are stored on disk: `C:\ProgramData\ResInvestERP\skany\SKANY <MONTH> <YEAR>\`.

#### 5.3.4 External services (optional)

| Service | Purpose | Without it |
|---|---|---|
| Company mail server (SMTP) or Resend | invitations, password reset, notifications, sending reports | e-mails are saved as `.eml` files in `mail-outbox`; the administrator creates accounts with a temporary password |
| RHEWA 82c weighbridge indicator, IP cameras | weighbridge module | weight entered manually (`weigh.manual` permission) |
| Network share | second copy of the database and scans | backups only on the server disk (not recommended) |

### 5.4 Deployment and maintenance procedures

#### 5.4.1 Deployment (first installation)

| Step | Who | Result |
|---|---|---|
| 1. Prepare the machine, DNS, virtual machine backup | IT | server meeting chapter 2 |
| 2. Share for the second copy, decision on the service account (5.2.5) and the backup key | IT | off-server copy possible |
| 3. Install the software with PostgreSQL 17 (5.2.2), HTTPS (5.2.4), machine restart test (5.2.5) | IT + author | program available at the company address |
| 4. E-mail, backup share (`BACKUP_COPY_TO`), firewall, VPN | IT | test e-mail OK, backup on the share |
| 5. Configure the program: warehouses, products, business partners, fleet, accounts and roles | program administrator | master data |
| 6. Opening balance (initial stock of each warehouse) | managers | stock matching the records |
| 7. **Pilot** in one warehouse (2–4 weeks), in parallel with the existing records | warehouse + author | list of remarks, fixes |
| 8. Checks: `--check`, backup restore test, permission review | IT | acceptance report |
| 9. Roll-out to the remaining warehouses, user training | author + managers | production use |

#### 5.4.2 Routine maintenance

As in chapter 4. At a minimum: a daily check that the 2:00 backup exists and reached the share, a weekly `--check`,
a quarterly restore test, and operating system and PostgreSQL updates according to IT policy.

#### 5.4.3 Software update

1. Announce a short break (a few minutes). Users save their work.
2. Run the new installer as administrator. It stops the service, makes a `przed-aktualizacja-<version>` backup
   (if the backup fails, it asks whether to abort) and replaces the program files, and it does not touch the data in `ProgramData`.
3. On start-up the server adjusts the data structure itself (schema migration), and an entry is added to the log.
4. Check: `ResInvestERP-Kontrola.cmd`, then sign in and review the latest documents.
5. The installer blocks installing an older version over a newer database. Version 1.0.0 recognises databases from the
   former 3.x numbering.

Rolling back an update: install the previous installer and restore the `przed-aktualizacja-…` backup
(`--restore`, `docs/AKTUALIZACJE.md`). For PostgreSQL: `tools/db-migrate.mjs rollback` (`docs/POSTGRESQL.md`).

#### 5.4.4 Disaster recovery

| Situation | Procedure |
|---|---|
| Data corruption / user error | Start menu → restore backup (`ResInvestERP-Przywroc.cmd`): stops the service, restores the backup (encrypted ones too), checks the data and starts the server |
| Loss of the server | new machine → installer (with PostgreSQL 17) → `BACKUP_KEY` into `server.env` if the copies were encrypted → restore the latest backup from the share → copy `skany` from `backups\skany` → `--check` |
| Loss of PostgreSQL | restore the `pg_dump` or the program's own backup (`.sqlite`) with `--restore` into a new database |
| Forgotten administrator password | `ResInvestERP-ResetHasla.cmd` on the server (requires access to the server console) |

Target values with a daily backup: data loss (RPO) up to 24 h. A virtual machine backup or PostgreSQL replication can
shorten this. Recovery time (RTO) is about 1–2 h with a prepared procedure.

---

## 6. Limitations and recommendations

| # | Current state | Recommendation |
|---|---|---|
| 1 | The installer and services were tested under Wine (Linux), not on the target Windows Server; PostgreSQL 17 needed a modified test copy there | acceptance test on the target machine before deployment (`installer/test-windows`), including a restart without sign-in |
| 2 | HTTP on port 8080 by default | enable HTTPS with one command or the company certificate (5.2.4) and external access only through the VPN |
| 3 | No SSO login (Microsoft 365 / Google); 2FA is available but not mandatory | require 2FA from administrators by policy; SSO in later versions |
| 4 | The database and backups on the server disk are not encrypted by the software (copies on the share can be) | BitLocker / volume encryption |
| 5 | A single server instance (no cluster / high availability) | virtual machine backup, PostgreSQL replication; performance is sufficient for about 40 concurrent workstations |
| 6 | No independent penetration test | external test before making the software available outside the company network |
| 7 | The service does not use a signed-in user's VPN, so a share reachable only through that VPN will not receive copies | permanent VPN on the server or a service account with access to the share (5.2.5) |
| 8 | The software has not yet been used in production | pilot in one warehouse (5.4.1, step 7) |

Technical contact for the software: Mateusz Roesner (author of the software).
