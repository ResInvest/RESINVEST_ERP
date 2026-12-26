/* =========================================================================
   ResInvest ERP Serwer — PostgreSQL 17 dołączony do instalatora (strona „Baza danych” → „na tym komputerze”).

   riw-server.mjs --data <dane> --pg-setup [plik.json]     (plik: { resultFile }; wymaga administratora)

   Kroki:
     1. serwer już pracuje na PostgreSQL (DB_DRIVER=postgres) → dane i ustawienia bez zmian; gdy to baza z tego modułu,
        tylko odświeżenie usługi i jej uruchomienie (aktualizacja programu),
     2. nowy klaster w <dane>-DB\17: hasła SCRAM-SHA-256, sumy kontrolne stron, UTF-8, tylko adres 127.0.0.1,
        pierwszy wolny port od 5432; hasła losowe, nigdy w wierszu poleceń ani w dzienniku,
     3. usługa Windows „ResInvestERP-DB” (start z systemem, konto bez uprawnień administratora) i uprawnienia folderu,
     4. konto programu, baza i przeniesienie danych z SQLite — server/db-setup.mjs (kontrola zgodności przed przełączeniem).
   Błąd na dowolnym etapie: program zostaje na dotychczasowej bazie, a klaster utworzony w tej próbie jest usuwany.

   Kody wyjścia jak w db-setup.mjs (0 gotowe, 2 błąd przygotowania, 3 migracja nieudana, 4 w bazie są inne dane).
   ========================================================================= */
import { existsSync, mkdirSync, readFileSync, writeFileSync, rmSync, readdirSync, appendFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { createServer } from "node:net";
import { randomBytes } from "node:crypto";
import { join } from "node:path";
import { ROOT, loadEnv, parseEnv } from "./core.mjs";
import { PgDb } from "./db/index.mjs";
import { dbSetup } from "./db-setup.mjs";

export const PG_MAJOR = "17";
export const DB_SERVICE = "ResInvestERP-DB";
const WIN = process.platform === "win32", EXE = WIN ? ".exe" : "";

/** Ustawienia klastra dopisywane do postgresql.conf (ostatni wpis klucza wygrywa). */
export function clusterConfig(port) {
  return ["", "# --- ResInvest ERP (instalator) ---", "listen_addresses = '127.0.0.1'", `port = ${port}`, "max_connections = 40", "shared_buffers = 256MB",
    "password_encryption = scram-sha-256", "logging_collector = on", "log_directory = 'log'", "log_filename = 'postgresql-%a.log'", "log_truncate_on_rotation = on", "log_rotation_age = 1d",
    "log_connections = off", "log_min_duration_statement = 5000", "lc_messages = 'C'", ""].join("\n");
}
/** Dostęp do klastra: tylko z tego komputera i tylko z hasłem (także administrator bazy). */
export const HBA = ["# ResInvest ERP (instalator): wyłącznie połączenia z tego komputera, hasło SCRAM-SHA-256", "host    all    all    127.0.0.1/32    scram-sha-256", ""].join("\n");

const portFree = port => new Promise(ok => { const s = createServer(); s.once("error", () => ok(false)); s.listen({ port, host: "127.0.0.1", exclusive: true }, () => s.close(() => ok(true))); });
export async function freePort(from = 5432, to = 5480) { for (let p = from; p <= to; p++) if (await portFree(p)) return p; throw new Error(`Brak wolnego portu dla bazy danych (${from}–${to})`); }

function run(file, args, opts = {}) {
  const r = spawnSync(file, args, Object.assign({ encoding: "utf8", windowsHide: true, timeout: 300000, stdio: ["ignore", "pipe", "pipe"] }, opts));
  if (r.error) throw new Error(`${file.split(/[\\/]/).pop()}: ${r.error.message}`);
  if (r.status !== 0) throw new Error(`${file.split(/[\\/]/).pop()} (kod ${r.status}): ${String(r.stderr || r.stdout || "").trim().split(/\r?\n/).slice(-4).join(" ").slice(0, 600)}`);
  return r.stdout;
}
/** Obsługa usługi — na Windows riw-service.exe; testy podstawiają własną (pg_ctl). */
function windowsService(pgRoot) {
  const exe = join(ROOT, "runtime", "riw-service.exe");
  return {
    install: (data, network) => run(exe, ["db-install", join(pgRoot, "bin", "pg_ctl.exe"), data, ...(network ? ["ns"] : [])]),
    start: () => run(exe, ["start", DB_SERVICE]), stop: () => run(exe, ["stop", DB_SERVICE]), remove: () => run(exe, ["remove", DB_SERVICE]),
    /** Folder klastra: system, administratorzy i konto usługi bazy; bez dziedziczenia (zwykli użytkownicy nie mają dostępu). */
protect: dir => run(exe, ["protect", DB_SERVICE, dir]),
    /** Na czas initdb: program odrzuca uprawnienia administratora, więc potrzebny jest jawny dostęp bieżącego użytkownika. */
    openFor: dir => run("icacls", [dir, "/grant", (/\$$/.test(process.env.USERNAME || "$") ? "*S-1-5-18" : `${process.env.USERDOMAIN ? process.env.USERDOMAIN + "\\" : ""}${process.env.USERNAME}`) + ":(OI)(CI)F", "/Q"])
  };
}
async function waitReady(client, seconds = 90) {
  let last = null;
  for (const t0 = Date.now(); Date.now() - t0 < seconds * 1000;) {
    try { const pg = new PgDb({ client, reconnectSeconds: 0 }); pg.close(); return; } catch (e) { last = e; await new Promise(r => setTimeout(r, 500)); }
  }
  throw new Error("Baza danych nie odpowiada po uruchomieniu: " + (last && last.message));
}

export async function pgSetup(cfg, b = {}, log = () => {}, { pgRoot = join(ROOT, "pgsql"), service = null } = {}) {
  const base = cfg.dataDir + "-DB", data = join(base, PG_MAJOR), adminFile = join(base, "administrator-bazy.env"), lines = [];
  const svc = service || windowsService(pgRoot), env = loadEnv(cfg.dataDir).env;
  const ours = existsSync(join(data, "PG_VERSION")) && existsSync(adminFile);
  if (String(env.DB_DRIVER || "").toLowerCase().startsWith("p") && !ours) return { code: 0, lines: ["Baza danych: PostgreSQL wskazany w server.env — bez zmian."] };
  if (!existsSync(join(pgRoot, "bin", "initdb" + EXE))) return { code: 2, lines: ["Brak plików PostgreSQL w folderze programu (pgsql)."] };

  let created = false, network = false;
  const startService = async client => {
    for (;;) {
      try { svc.install(data, network); if (svc.protect) svc.protect(base); svc.start(); await waitReady(client, network ? 90 : 60); return; }
      catch (e) { if (network) throw e; log("WARN", `Usługa bazy na koncie wirtualnym nie ruszyła (${e.message}) — próba na koncie NetworkService`); try { svc.stop(); } catch (x) { /* nie działała */ } network = true; }
    }
  };
  try {
    let admin;
    if (ours) {
      admin = parseEnv(readFileSync(adminFile, "utf8"));
      await startService({ host: "127.0.0.1", port: Number(admin.PG_PORT), user: "postgres", password: admin.PG_ADMIN_PASSWORD, database: "postgres" });
      lines.push(`PostgreSQL ${PG_MAJOR}: usługa ${DB_SERVICE} działa (127.0.0.1:${admin.PG_PORT}).`);
    } else {
      if (existsSync(data) && readdirSync(data).length) return { code: 2, lines: [`Folder ${data} nie jest pusty, a nie zawiera bazy utworzonej przez instalator — nic nie zmieniono.`] };
      admin = { PG_PORT: String(await freePort()), PG_ADMIN_PASSWORD: "Pg-" + randomBytes(24).toString("base64url") };
      created = true;
      mkdirSync(data, { recursive: true });
      if (svc.openFor) svc.openFor(base);
      const pw = join(base, "haslo-" + randomBytes(4).toString("hex") + ".tmp");
      try {
        writeFileSync(pw, admin.PG_ADMIN_PASSWORD + "\n", { mode: 0o600 });
        run(join(pgRoot, "bin", "initdb" + EXE), ["-D", data, "-U", "postgres", "-A", "scram-sha-256", "--pwfile=" + pw, "-E", "UTF8", "--locale=C", "--data-checksums"], { cwd: base });
      } finally { rmSync(pw, { force: true }); }
      appendFileSync(join(data, "postgresql.conf"), clusterConfig(admin.PG_PORT));
      writeFileSync(join(data, "pg_hba.conf"), HBA);
      writeFileSync(adminFile, "# Konto administratora bazy (postgres) — do obsługi serwisowej. Program go nie używa.\r\n" + Object.entries(admin).map(([k, v]) => `${k}=${v}\r\n`).join(""), { mode: 0o600 });
      await startService({ host: "127.0.0.1", port: Number(admin.PG_PORT), user: "postgres", password: admin.PG_ADMIN_PASSWORD, database: "postgres" });
      lines.push(`PostgreSQL ${PG_MAJOR}: zainstalowany na tym komputerze (127.0.0.1:${admin.PG_PORT}, usługa ${DB_SERVICE}).`);
    }
    if (ours && String(env.DB_DRIVER || "").toLowerCase().startsWith("p")) return { code: 0, lines };
    const r = dbSetup(cfg, { mode: "postgres", host: "127.0.0.1", port: admin.PG_PORT, database: "resinvest", user: "resinvest_app", adminUser: "postgres", adminPassword: admin.PG_ADMIN_PASSWORD, ssl: "disable" }, log);
    if (r.code === 0) return { code: 0, lines: lines.concat(r.lines) };
    throw Object.assign(new Error(r.lines.join(" ")), { code: r.code });
  } catch (e) {
    // porażka: usługa i klaster z tej próby usunięte (klaster z wcześniejszej instalacji zostaje), program na dotychczasowej bazie
    if (created) { try { svc.stop(); } catch (x) { /* nie działała */ } try { svc.remove(); } catch (x) { log("WARN", "Usunięcie usługi bazy: " + x.message); } try { rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 500 }); } catch (x) { log("WARN", "Usunięcie folderu bazy: " + x.message); } }
    return { code: Number.isInteger(e.code) ? e.code : 2, lines: lines.concat("Błąd przygotowania bazy PostgreSQL: " + e.message, "Program pracuje dalej na dotychczasowej bazie.") };
  }
}
