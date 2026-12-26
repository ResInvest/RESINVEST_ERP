# ResInvest ERP — program overview

## What it is

**ResInvest ERP** is the company's warehouse and trading system for woody biomass. It covers:

- timber purchasing;
- wood chip production;
- sales, transfers between warehouses and transport (road and rail);
- compliance with the EU Deforestation Regulation (**EUDR**);
- issuing commercial documents on the company letterhead;
- weighing vehicles on the weighbridge with cameras and weighing slips.

One program replaces spreadsheets, paper slips and manual summaries. All warehouses work from a single, shared source of data.

## How it works

- **Company server** — the program is installed on a server at the company (Windows installer). Data is kept in a central **PostgreSQL** database.
- **Workstations** — staff open the program in a web browser on a computer, on a phone or in the Android app. Nothing is installed on workstations.
- **Three languages** — the program works in **Polish**, **Czech** and **English**. Each user chooses their own language.
- **Offline work** — possible on a single workstation (local mode). There is also a demo version for training.
- **Many users at once** — changes are visible to everyone immediately. Each employee sees only their own warehouses and has permissions according to their role: Administrator, Manager, Warehouse clerk, Viewer, Auditor.

## Key features

| Area | What it provides |
|---|---|
| **Warehouse operations** | goods receipts (PZ), wood chip production (RW / PW, daily production slip), sales (WZ), MM transfers, own / third-party / rail transport, additional costs; corrections and cancellations with full history |
| **Stock and settlement** | stock in m³, stacked cubic metres (MP) and tonnes with conversion factors, stocktaking, period closing, opening balance, result per operation (purchase, production, sale) |
| **Planning and reports** | purchase planner, dashboard, daily / monthly / annual reports in PDF and Excel, document registers, search and filters |
| **Yard and rail** | stockpile plan of the yard, train schedule, loading simulation and execution, loader operator panel (phone) |
| **EUDR — raw timber** | lot register with origin and GPS, documentation, three-step due diligence, DDS register and connection to the European Commission's TRACES system (test and production), internal audit, staff training |
| **Document generator** | purchase orders, service orders (transport, chipping, forestry services) and WZ / PZ documents on the ResInvest letterhead — A4 print or PDF, templates, statuses, fulfilment from deliveries |
| **Weighbridge and weighing slips** | weight reading from the **RHEWA 82c** weighbridge indicator, a registration plate camera and a camera showing the load on the trailer (photos at every weighing), weighing slip (entry / exit, gross, tare, net), PZ / WZ document with the tonnage from the scale |
| **Documents and scans** | photos and scans of slips, invoices and documents attached to operations, stored in the server folder with a backup copy |
| **Communication** | e-mail notifications, invitations for new employees, password reset |

## Security and control

- **Change log** — every change is recorded (who, when, what before and after). The log cannot be deleted and is protected by a chain of checksums.
- **Backups** — daily and before every update, with an additional copy on the company drive. The program can restore data and verify its consistency.
- **Access** — roles and permissions per warehouse, passwords stored in encrypted form, automatic sign-out after inactivity.
- **Keys and passwords for external services** (TRACES, e-mail) are stored only on the company server.

## Benefits for the company

1. **A single source of truth** — stock, documents and costs across all warehouses, up to date.
2. **Less manual work** — a document is entered once and feeds stock, reports, EUDR and printouts.
3. **EUDR compliance** — ready for the obligations applying from **30 December 2026**: lot traceability, documentation, DDS.
4. **Margin and cost control** — result per operation, transport and additional costs in one place.
5. **Professional documents** — purchase orders, service orders, WZ and PZ on the company letterhead with a consistent look.
6. **Reliable tonnage** — weight straight from the scale, photos of the vehicle and load at every weighing, no retyping of slips.

## Status and next steps

- **Done** — the modules described above; the program is checked automatically by more than 900 tests (logic, server, browser, phone).
- **New: Weighbridge and weighing slips module** — ready in the program:
  - connection to the **RHEWA 82c** weighbridge indicator (network or RS-232 cable);
  - a camera reading vehicle registration plates;
  - a camera showing the load on the trailer from above;
  - a weighing slip (entry / exit weighing, net weight) linked to the receipt or issue.
- **To roll out**:
  1. installation on the company server with PostgreSQL and an HTTPS certificate;
  2. e-mail configuration;
  3. data import and staff training;
  4. an account in the EUDR system (TRACES) — test first, then production;
  5. connecting the RHEWA 82c indicator and the cameras at the weighbridge — the indicator's data format to be agreed with the RHEWA service, on-site trials.
- **For decision** — voice data entry (pilot on 2–3 workstations).
