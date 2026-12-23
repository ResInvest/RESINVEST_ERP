# ResInvest ERP 1.0.0 — technical documentation for the IT department

Response to the document “Application and server infrastructure requirements”.
Status as of 23 December 2026, software version **1.0.0**. Author: Mateusz Roesner.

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
| Server | **Node.js 22 LTS** (JavaScript, ES modules), built-in `node:http` module; no web framework |
| Database | **PostgreSQL 14+** (company mode, 16 or 17 recommended) or **SQLite** built into Node.js (`node:sqlite`, single-workstation / fallback mode) |
| Client | a single HTML5 + JavaScript page (no framework, no resources loaded from the internet), runs in the browser |
| Mobile app | Android (WebView with the same program), downloaded from the company server |
| Installer | Inno Setup (Windows x64), bundles the Node.js runtime verified with a SHA-256 checksum |
| Tests | `node:test` (unit and server tests), Playwright / Chromium (user interface tests) |

Design principle: one business-rule engine (`app/src/engine.js` and modules) runs both on the server and in the
browser, so the rules (stock levels, permissions, warehouse isolation) are enforced **on the server** for every
operation.

### 1.3 Development and test status

The software is functionally complete for the scope listed in section 1.1 and has passed automated tests:

| Test type | Result (16 Dec 2026) |
|---|---|
| Unit tests (engine, rules, reports) | 270 passed, 0 failed |
| Server tests (login, sessions, e-mail, backups, updates, weighbridge, EUDR) | 96 passed, 0 failed |
| Browser user-interface tests (13 suites) | passed; one suite could not run because the test browser crashed in the build environment (same symptom on the previous version) |
| Load test | 40 concurrent workstations, 5,319 requests, **0 errors**, data consistency confirmed |
| Automated security test | **64 / 64** checks passed |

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
| **Recommended (installer)** | **Windows Server 2019 / 2022 / 2025** or Windows 10 / 11, **64-bit** | the `.exe` installer needs administrator rights; the Node.js runtime is included in the installer |
| Possible (without installer) | Linux x64, e.g. Ubuntu Server 22.04 / 24.04, Debian 12 | Node.js ≥ 22.13 from distribution packages or nodejs.org; manual start (section 5.2.6). The software is built and tested on Linux |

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
| Engine | **PostgreSQL 14 or newer** (16 / 17 recommended) | SQLite (built into Node.js, nothing to install) |
| Location | the same server or a separate database server on the network | file `C:\ProgramData\ResInvestERP\resinvest.sqlite` |
| Account | dedicated account `resinvest_app` **without administrator rights**, database `resinvest` | — |
| Encoding | UTF-8 | UTF-8 |
| Connection | TCP 5432, optional TLS (`DB_SSL`, `DB_SSL_CA`) | local file, WAL mode, `synchronous=FULL` |

The installer has a “Database” page. With the PostgreSQL administrator (`postgres`) password entered once, it creates
the application account and database, moves the data from SQLite with a consistency check of every table, and only
then switches the server to PostgreSQL. The PostgreSQL administrator password is **not stored**. The application
account password is written only to `server.env`. Table structure: section 5.3.3.

### 2.4 Architecture

A **client–server web application** (browser ↔ HTTP server on the company network). Details and diagram: section 5.1.

- Server: a single Node.js process (ResInvest ERP Server). It handles the API, sessions, backups and e-mail, and serves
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

The software works in both setups. It only needs a Windows or Linux machine with Node.js 22 and PostgreSQL:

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
| Session | random token (≥ 256 bits) in an `HttpOnly`, `SameSite=Strict` cookie (also `Secure` with HTTPS); only a hash of the token is stored in the database; expires after 30 min of inactivity and after 12 h at most |
| CSRF | the `X-RIW` application header and a matching `Origin` header are required for every write |
| E-mail links | invitation valid 72 h, password reset 1 h, address confirmation 48 h; single-use, only a hash is stored |
| Roles | Administrator, Manager, Storekeeper, Observer (read-only), Auditor (read-only and audit log); 40 fine-grained permissions that the administrator can change |
| Warehouse isolation | a user sees and changes data only of the warehouses assigned to them. The **server** filters the data before sending it and rejects operations on other warehouses |

Login through Microsoft 365 / Google (SSO) and a second factor (2FA) are **not available yet** (chapter 6).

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
| Transport | HTTPS built into the server (PEM certificate files in `tls.cert` / `tls.key`) or a reverse proxy (IIS / nginx). **Without a certificate the server runs over HTTP**, which is acceptable only on a trusted LAN or through the VPN |
| PostgreSQL connection | optional TLS (`DB_SSL=require`, `DB_SSL_CA`) |
| Data at rest | the software **does not encrypt** the database or files itself. Volume encryption (BitLocker / LUKS) is recommended, with access to `C:\ProgramData\ResInvestERP` limited to the server account and administrators |
| Integrity | change log with a **SHA-256** hash chain and state checksums; checked with the `--check` command (`ResInvestERP-Kontrola.cmd`) |
| Audit history | there is no command that deletes the log; documents are never deleted (only cancelled / corrected with a reason); importing a backup keeps the earlier audit entries |
| User-uploaded files | scan type detected from the file content (PDF, JPG, PNG, WEBP, HEIC, TIFF), limit of 25 MB per file and 80 scans per document, file names assigned by the server (no path traversal) |
| HTTP headers | Content-Security-Policy with no external sources, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer` |

### 3.4 Security testing

An **internal automated security test** was carried out (`tools/pentest.mjs`, 64 checks, all passed): access without
login, server takeover through the setup endpoint, CSRF, warehouse isolation (IDOR), privilege escalation, audit
history protection, path traversal, HTML / SQL injection, oversized requests, headers, sessions after logout,
password lockout, per-IP attempt limit, account enumeration. The test found one vulnerability (importing a backup
erased the earlier audit history), which was fixed in 1.0.0.

A penetration test by an independent firm and a scan of the target infrastructure **have not been carried out**.
We recommend such a test before the software is made available outside the company network.
Results: `docs/TESTY_1.0.0.md`.

### 3.5 Vulnerabilities and updates

- **Dependencies:** the software has only one external library, the PostgreSQL driver `pg`, with 13 supporting
  packages (MIT / ISC licences). Everything else is built into Node.js. The small number of dependencies reduces the
  attack surface. Checked with `npm audit` for every release build.
- **Node.js:** the installer contains a specific Node.js 22 LTS version (currently 22.22.2) verified with a SHA-256
  checksum. Node.js security fixes require building a new installer (change of `NODE_VERSION`). The 22 LTS line
  receives security support until April 2027, so it must be replaced with Node.js 24 LTS before then.
- **PostgreSQL and operating system:** updates released by the vendors are installed by the IT department according to
  the company's standard policy.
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
 │ ResInvest_ERP.html           │ ◀────────────────▶  │ ResInvest ERP Server (Node.js 22, 1 process)  │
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
| `C:\Program Files\ResInvest ERP\` | program: `server\`, `app\`, `runtime\node.exe`, `node_modules\` (PostgreSQL driver), `config\server.config.json`, `.cmd` scripts |
| `C:\ProgramData\ResInvestERP\` | **data**: `server.env` (passwords and keys), `resinvest.sqlite` (SQLite mode), `skany\` (scans), `backups\`, `logs\`, `mail-outbox\` |

The data in `ProgramData` is not removed on update or uninstall.

### 5.2 Installation and configuration

#### 5.2.1 Preparation

1. A Windows Server x64 machine (sections 2.1–2.2) with a static IP address or a DNS name (e.g. `erp.resinvest.local`).
2. **PostgreSQL 16 or 17** (EDB installer for Windows) on the same server or a separate one. Note the password of the
   `postgres` account.
3. Mail server details (company SMTP: host, port, account, password) or a Resend key.
4. Optional: a TLS certificate (PEM) for the server name, a network share for backups, the weighbridge indicator
   address.

#### 5.2.2 Installer

Installer: `ResInvestERP_SerwerFirma.exe` (company edition, limited to `@resinvest.group` addresses).
Other editions: `ResInvestERP_GoogleSerwer.exe`, `ResInvestERP_SerwerNoLimit.exe`. All of them share the same
identifier, so they update in place.

1. Run the installer as administrator and select the **Multi-user server** component.
2. Tasks: “Allow access from the local network” (firewall rule for TCP 8080) and, optionally, “Start the server when
   signing in to Windows” (a scheduled task is recommended instead, see 5.2.5).
3. **PostgreSQL database** page: server `127.0.0.1` or the database server address, port `5432`, database
   `resinvest`, account `resinvest_app`. Leave the account password empty and the installer will generate a strong
   one. Enter the PostgreSQL administrator login and password (used once, not stored).
4. **E-mail** page: host, port, encryption (SSL 465 / STARTTLS 587), account and password. The password is stored only
   in `server.env`. E-mail can also be set up later in the program (Mail → E-mail settings).
5. After installation: open `http://<server>:8080` and sign in with the initial administrator account
   (`magazyn@resinvest.group`, initial password from the installation). The program forces a password change.

#### 5.2.3 Configuration files

| File | Contents |
|---|---|
| `C:\Program Files\ResInvest ERP\config\server.config.json` | port (`8080`), listen address (`0.0.0.0` = network, `127.0.0.1` = local only), sessions (30 min / 12 h), lockouts, backup time (2:00) and retention (30 days), TLS certificate paths |
| `C:\ProgramData\ResInvestERP\server.env` | `APP_URL`, `DB_DRIVER=postgres`, `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, `DB_PASSWORD`, `DB_SSL`, e-mail (`SMTP_*` / `RESEND_*`, `EMAIL_FROM`), `BACKUP_COPY_TO`, `COMPANY_DOMAINS`, weighbridge (`SCALE_*`), cameras (`CAMERA_*`) |

Full list of variables with descriptions: `.env.example`. The `server.env` file should be protected with NTFS
permissions (administrators and the account the server runs under only).

#### 5.2.4 HTTPS

Option A, built-in: in `server.config.json` set `"tls": { "cert": "C:\\...\\erp.crt", "key": "C:\\...\\erp.key" }`
(PEM, including the intermediate chain), set `APP_URL=https://erp.resinvest.local:8080` and restart the server.
The session cookie then gets the `Secure` flag.

Option B, reverse proxy: IIS (ARR) or nginx on port 443 with the company certificate, forwarding to
`http://127.0.0.1:8080`. In `server.config.json` set `"host": "127.0.0.1"`. The proxy must pass the `Host` and
`Origin` headers unchanged (CSRF check) and must not buffer `/api/events` responses (SSE).

#### 5.2.5 Running the server without a signed-in user (recommended)

The 1.0.0 installer starts the server with a shortcut when a user signs in to Windows. On a server without a
permanent user session, create a Task Scheduler task that runs at system startup (built into Windows, no extra
software). From an administrator command prompt:

```bat
schtasks /create /tn "ResInvest ERP Serwer" /sc onstart /ru SYSTEM /rl HIGHEST /f ^
  /tr "\"C:\Program Files\ResInvest ERP\runtime\node.exe\" --disable-warning=ExperimentalWarning \"C:\Program Files\ResInvest ERP\server\riw-server.mjs\" --data \"C:\ProgramData\ResInvestERP\""
```

In the task settings, enable “If the task fails, restart every” (e.g. every 1 min, 3 times) and disable “Stop the task
if it runs longer than”. With this setup, untick the start-at-sign-in option in the installer so that two processes
are not started.

Instead of the SYSTEM account you can use a dedicated service account with write access to
`C:\ProgramData\ResInvestERP` and to the backup share. This is more secure and is required when backups go to a
network share with domain permissions.

This setup matches how the software is built (same parameters as the `ResInvestERP-Serwer.cmd` script). It must be
verified on the target server before production use (restart the machine → the program is available without anyone
signing in).

#### 5.2.6 Linux (without installer)

```bash
# Node.js 22 LTS, PostgreSQL 16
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
| Node.js (server runtime) | 22 LTS (installer: 22.22.2), minimum 22.13 | MIT | software installer |
| PostgreSQL | 14+ (16 / 17 recommended) | PostgreSQL License | IT department (EDB installer or managed service) |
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
| `meta` | software version, schema, version-numbering epoch marker |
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
| 2. Install PostgreSQL, scheduled `pg_dump` backup | IT | database ready |
| 3. Install the software (5.2.2), HTTPS (5.2.4), start at boot (5.2.5) | IT + author | program available at the company address |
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
2. Run the new installer as administrator. It stops the server, makes a `przed-aktualizacja-<version>` backup and
   replaces the program files, and it does not touch the data in `ProgramData`.
3. On start-up the server adjusts the data structure itself (schema migration), and an entry is added to the log.
4. Check: `ResInvestERP-Kontrola.cmd`, then sign in and review the latest documents.
5. The installer blocks installing an older version over a newer database. Version 1.0.0 recognises databases from the
   former 3.x numbering.

Rolling back an update: install the previous installer and restore the `przed-aktualizacja-…` backup
(`--restore`, `docs/AKTUALIZACJE.md`). For PostgreSQL: `tools/db-migrate.mjs rollback` (`docs/POSTGRESQL.md`).

#### 5.4.4 Disaster recovery

| Situation | Procedure |
|---|---|
| Data corruption / user error | stop the server → `node server\riw-server.mjs --data … --restore <backup file>` → `--check` → start |
| Loss of the server | new machine → PostgreSQL + installer → restore the latest backup from the share → copy `skany` from `backups\skany` → `--check` |
| Loss of PostgreSQL | restore the `pg_dump` or the program's own backup (`.sqlite`) with `--restore` into a new database |
| Forgotten administrator password | `ResInvestERP-ResetHasla.cmd` on the server (requires access to the server console) |

Target values with a daily backup: data loss (RPO) up to 24 h. A virtual machine backup or PostgreSQL replication can
shorten this. Recovery time (RTO) is about 1–2 h with a prepared procedure.

---

## 6. Limitations and recommendations

| # | Current state | Recommendation |
|---|---|---|
| 1 | The server is not a native Windows service; the installer starts it when a user signs in | a scheduled task at startup (5.2.5); a native Windows service in a later version |
| 2 | HTTP on port 8080 by default | HTTPS with the company certificate (5.2.4) and external access only through the VPN |
| 3 | No SSO login (Microsoft 365 / Google) and no 2FA | to be considered in later versions; until then, password policy and VPN |
| 4 | The software does not encrypt data at rest | BitLocker / volume encryption, NTFS permissions on `ProgramData\ResInvestERP` |
| 5 | A single server instance (no cluster / high availability) | virtual machine backup, PostgreSQL replication; performance is sufficient for about 40 concurrent workstations |
| 6 | No independent penetration test | external test before making the software available outside the company network |
| 7 | Node.js 22 LTS: security support until 04/2027 | move to Node.js 24 LTS in 2027 (new installer) |
| 8 | The software has not yet been used in production | pilot in one warehouse (5.4.1, step 7) |

Technical contact for the software: Mateusz Roesner (author of the software).
