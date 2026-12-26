/* =========================================================================
   ResInvest ERP Serwer — rdzeń: baza SQLite, silnik, komendy, konta, kopie.
   Silnik bazy: SQLite — plik lokalny (node:sqlite), jak dotychczas — albo PostgreSQL — tryb firmowy,
   centralna baza (sterownik `pg`); wybór: DB_DRIVER w server.env, warstwa: server/db/*. Logika poniżej jest wspólna.

   Trwałość (od 3.10 — zapis przyrostowy):
   * tabela `state`   — „rdzeń” stanu (kartoteki, konfiguracja, numeracja; JSON) + suma SHA-256,
   * tabela `rows`    — rekordy rosnących kolekcji (operacje, księga, audyt, powiadomienia, plany, wersje robocze,
                        inwentaryzacje): jeden wiersz na rekord, kolejność `ord`, suma SHA-256 każdego wiersza;
                        zapis komendy dotyczy tylko zmienionych wierszy (czas zapisu nie rośnie z historią),
   * rekordy kolekcji w pamięci są zamrożone (Object.freeze) i współdzielone między wersjami stanu: kopia robocza
     komendy to rdzeń + płytkie tablice; zmiana istniejącego rekordu bez kopii jest wykrywana (TypeError)
     i komenda wykonuje się ponownie na pełnej kopii — wynik zawsze jak przy pełnej kopii,
   * tabela `journal` — dziennik zmian append-only (wyzwalacze blokują UPDATE/DELETE),
                        łańcuch skrótów SHA-256 (wykrycie ręcznej ingerencji),
   * każda komenda: silnik na kopii stanu → jedna transakcja (BEGIN IMMEDIATE)
     zapisuje stan i wpis dziennika → dopiero potem stan w pamięci (wszystko albo nic),
   * WAL + synchronous=FULL, kopie `VACUUM INTO` (spójne, bez zatrzymywania pracy).
   Konta: hasła scrypt (N=2^15), sesje losowe 256 bit (w bazie tylko skrót),
   blokada konta po nieudanych próbach, dziennik logowań.
   Tokeny e-mail (zaproszenie, reset hasła, potwierdzenie adresu): losowe 256 bit,
   w bazie tylko skrót SHA-256, jednorazowe, z terminem ważności; kolejka `outbox`
   zapisuje każdą wysyłkę (bez treści linków).
   Powiadomienia (3.5): kolejka `outbox` ze statusem QUEUED → SENT / FAILED (ponowienia po 1 min,
   5 min, 15 min, 1 h, 6 h) → DEAD; treść usuwana po wysłaniu.
   ========================================================================= */
import { openDatabase, databaseConfig } from "./db/index.mjs";
import { exportPgToSqlite } from "./db/transfer.mjs";
import { copyBackupTo, mirrorScans } from "./share-copy.mjs";
import { newSecret, verifyCode, newRecoveryCodes, recoveryHash } from "./totp.mjs";
import { DatabaseSync } from "node:sqlite";
import { createHash, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import { mkdirSync, readFileSync, readdirSync, statSync, unlinkSync, existsSync, appendFileSync, writeFileSync, renameSync } from "node:fs";
import { mkdir as mkdirA, writeFile as writeFileA, rename as renameA, copyFile as copyFileA, unlink as unlinkA } from "node:fs/promises";
import { dirname, join, resolve, basename, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import { spawn } from "node:child_process";

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(import.meta.url);

/* ---------------- silnik aplikacji (ten sam kod co w przeglądarce) ---------------- */
export function loadEngine() {
  const appCfg = JSON.parse(readFileSync(join(ROOT, "config", "app.config.json"), "utf8"));
  globalThis.RIW_CONFIG = Object.fromEntries(Object.entries(appCfg).filter(([k]) => !k.startsWith("_")));
  const src = f => join(ROOT, "app", "src", f);
  const I18N = require(src("i18n.js"));
  for (const f of readdirSync(join(ROOT, "app", "src")).filter(f => /^i18n\.d\d+\.js$/.test(f)).sort()) require(src(f));
  const R = require(src("engine.js"));
  const Service = require(src("service.js"));
  require(src("seed.js"));
  require(src("seed-rich.js"));
  require(src("ceereport.js"));
  const AuthLib = require(src("auth.js"));
  return { I18N, R, Service, AuthLib };
}
const { I18N, R, Service, AuthLib } = loadEngine();
export { I18N, R, Service, AuthLib };
const t = (s, p) => I18N.t(s, p);
const N_ = s => s;

export const sha256 = s => createHash("sha256").update(s).digest("hex");
const nowIso = () => new Date().toISOString();

/* ---------------- zapis przyrostowy: kolekcje wierszy ---------------- */
/** Kolekcje stanu przechowywane wiersz po wierszu (rosną z historią). Pozostałe pola = „rdzeń”. */
export const ROWS = ["operations", "ledger", "audit", "notices", "plans", "drafts", "inventory", "yard", "trains", "loadPlans", "orders", "weighings", "eudrLots", "eudrDocs", "eudrDds", "eudrSuppliers", "eudrAudits", "eudrTraining", "eudrTests"];
const ROWSET = new Set(ROWS);
/** Błąd zapisu do zamrożonego rekordu (komenda zmienia istniejący rekord bez kopii). */
export const FROZEN_WRITE = /read[- ]only|not extensible|Cannot (?:assign|add|delete|define|redefine)|frozen/i;
function deepFreeze(o) {
  if (o && typeof o === "object" && !Object.isFrozen(o)) { Object.freeze(o); for (const k of Object.keys(o)) deepFreeze(o[k]); }
  return o;
}
/** Rdzeń stanu: wszystkie pola poza kolekcjami wierszy (te jako null — zachowana kolejność kluczy). */
function coreJsonOf(s) {
  const c = {};
  for (const k of Object.keys(s)) c[k] = ROWSET.has(k) ? null : s[k];
  for (const k of ROWS) if (!(k in c)) c[k] = null;
  return JSON.stringify(c);
}

/* ---------------- zmienne środowiskowe (sekrety — tylko serwer) ---------------- */
/** Plik KLUCZ=wartość (# komentarz). Zmienne procesu mają pierwszeństwo przed plikiem. */
export function parseEnv(text) {
  const out = {};
  for (const raw of String(text || "").split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const m = /^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/.exec(line);
    if (!m) continue;
    let v = m[2].trim();
    if (/^(["']).*\1$/.test(v)) v = v.slice(1, -1); else v = v.replace(/\s+#.*$/, "");
    out[m[1]] = v;
  }
  return out;
}
/**
 * Kolejność: .env (katalog programu) → config/edition.env (wariant instalacji, nadpisywany przez instalator)
 * → config/server.env → <dataDir>/server.env → zmienne procesu. Późniejsze wygrywają: ustawienia administratora
 * w server.env zawsze mają pierwszeństwo przed wartościami wariantu.
 */
export function loadEnv(dataDir) {
  const files = [join(ROOT, ".env"), join(ROOT, "config", "edition.env"), join(ROOT, "config", "server.env"), dataDir ? join(dataDir, "server.env") : null].filter(Boolean);
  const env = {}, used = [];
  for (const f of files) if (existsSync(f)) { Object.assign(env, parseEnv(readFileSync(f, "utf8"))); used.push(f); }
  for (const [k, v] of Object.entries(process.env)) if (/^(RESEND_|AGENTMAIL_|EMAIL_|SMTP_|APP_URL|SUPABASE_|COMPANY_DOMAINS$|BACKUP_COPY_TO$|DB_|DATABASE_URL$|EUDR_|SCALE_|CAMERA_|ANPR_TOKEN$|TRUSTED_PROXIES$|TLS_CERT$|TLS_KEY$|BACKUP_KEY$|ALLOW_REMOTE_SETUP$)/.test(k)) env[k] = v;
  return { env, files: used };
}

/**
 * 3.12: domeny adresów e-mail dozwolonych przy logowaniu, rejestracji i zakładaniu kont — z server.env (wariant instalacji).
 * COMPANY_DOMAINS nieustawione → bez zmian (wartość z danych), „*” → dowolna domena, lista po przecinku → tylko te domeny.
 * Wynik: null (nieustawione) | { list } | { error }.
 */
export function parseDomains(value) {
  if (value === undefined || value === null || String(value).trim() === "") return null;
  const v = String(value).trim().toLowerCase();
  if (v === "*") return { list: [] };
  const list = [...new Set(v.split(/[\s,;]+/).map(d => d.replace(/^@/, "")).filter(Boolean))];
  const bad = list.filter(d => !/^(?=.{3,253}$)[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/.test(d));
  if (bad.length) return { error: `COMPANY_DOMAINS: nieprawidłowa domena: ${bad.join(", ")}` };
  return { list };
}

/* ---------------- konfiguracja ---------------- */
export function loadConfig(overrides = {}) {
  const file = process.env.RIW_CONFIG || join(ROOT, "config", "server.config.json");
  const base = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : {};
  const c = Object.assign({ port: 8080, host: "0.0.0.0", dataDir: "data-server", session: {}, security: {}, backup: {}, tls: {}, todayOverride: "" }, base, overrides);
  c.session = Object.assign({ idleMinutes: 30, absoluteHours: 12 }, base.session, overrides.session);
  c.security = Object.assign({ maxFailed: 5, lockMinutes: 15, ipAttemptsPer15Min: 40 }, base.security, overrides.security);
  c.backup = Object.assign({ hour: 2, keepDays: 30, dir: "" }, base.backup, overrides.backup);
  c.mail = Object.assign({ documentDomains: [] }, base.mail, overrides.mail);
  if (process.env.RIW_PORT) c.port = Number(process.env.RIW_PORT);
  if (process.env.RIW_DATA) c.dataDir = process.env.RIW_DATA;
  if (process.env.RIW_HOST) c.host = process.env.RIW_HOST;
  if (process.env.RIW_TODAY) c.todayOverride = process.env.RIW_TODAY;
  c.dataDir = resolve(ROOT, c.dataDir);
  c.backupDir = c.backup.dir ? resolve(ROOT, c.backup.dir) : join(c.dataDir, "backups");
  // 3.14: skany dokumentów i zdjęcia — folder danych (SKANY <MIESIĄC> <ROK>) i osobna kopia zapasowa skanów
  c.scansDir = join(c.dataDir, "skany");
  c.scansBackupDir = join(c.backupDir, "skany");
  return c;
}

/* ---------------- hasła ---------------- */
const SCRYPT = { N: 32768, r: 8, p: 1, keylen: 32, maxmem: 64 * 1024 * 1024 };
export function hashPassword(pw) {
  const salt = randomBytes(16);
  const hash = scryptSync(String(pw), salt, SCRYPT.keylen, { N: SCRYPT.N, r: SCRYPT.r, p: SCRYPT.p, maxmem: SCRYPT.maxmem });
  return { algo: "scrypt", salt: salt.toString("hex"), hash: hash.toString("hex"), params: JSON.stringify({ N: SCRYPT.N, r: SCRYPT.r, p: SCRYPT.p }) };
}
export function verifyPassword(pw, acc) {
  if (!acc || acc.algo !== "scrypt") return false;
  const p = JSON.parse(acc.params || "{}");
  const got = scryptSync(String(pw), Buffer.from(acc.salt, "hex"), SCRYPT.keylen, { N: p.N, r: p.r, p: p.p, maxmem: SCRYPT.maxmem });
  const exp = Buffer.from(acc.hash, "hex");
  return exp.length === got.length && timingSafeEqual(exp, got);
}

/* ---------------- dziennik tekstowy ---------------- */
export function makeLogger(dir) {
  mkdirSync(dir, { recursive: true });
  return (level, msg) => {
    const line = `${nowIso()} [${level}] ${msg}`;
    if (level === "ERROR") console.error(line); else console.log(line);
    try { appendFileSync(join(dir, `server-${nowIso().slice(0, 10)}.log`), line + "\n"); } catch (e) {}
  };
}

/* ======================================================================= */
/* Magazyn danych                                                          */
/* ======================================================================= */
export class Store {
  constructor(cfg, log) {
    this.cfg = cfg; this.log = log || (() => {});
    mkdirSync(cfg.dataDir, { recursive: true });
    // 3.14: folder skanów dokumentów i zdjęć (podfoldery „SKANY <MIESIĄC> <ROK>” tworzone przy pierwszym pliku miesiąca)
    if (cfg.scansDir) { try { mkdirSync(cfg.scansDir, { recursive: true }); } catch (e) { (log || (() => {}))("WARN", "Folder skanów: " + e.message); } }
    mkdirSync(cfg.backupDir, { recursive: true });
    this.file = join(cfg.dataDir, "resinvest.sqlite");
    // silnik bazy — cfg.database (testy, narzędzia) albo DB_DRIVER z server.env; domyślnie SQLite jak dotychczas
    this.dbCfg = cfg.database || databaseConfig(loadEnv(cfg.dataDir).env);
    this.db = openDatabase(this.dbCfg, { file: this.file, log: this.log });
    this.pg = this.db.dialect === "postgres";
    this.updateBackup = this.preUpdateBackup();
    this.db.ensureSchema();
    this.db.prepare("INSERT OR IGNORE INTO meta(key, value) VALUES ('created_at', ?)").run(nowIso());
    this.db.prepare("INSERT INTO meta(key, value) VALUES ('app_version', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(R.VERSION);
    this.db.prepare("INSERT INTO meta(key, value) VALUES ('version_epoch', '2') ON CONFLICT(key) DO UPDATE SET value = excluded.value").run();
    this.state = null; this.integrity = { ok: true, notes: [] };
    this.load();
  }
  /**
   * Aktualizacja programu (nowa wersja na istniejącej bazie): przed jakąkolwiek zmianą tabel lub migracją danych
   * zapisuje pełną kopię bazy „resinvest-…-przed-aktualizacja-<stara wersja>.sqlite”. Bez kopii serwer nie startuje.
   */
  preUpdateBackup() {
    const has = n => this.db.hasTable(n);
    if (!has("state") || !this.db.prepare("SELECT 1 FROM state WHERE id = 1").get()) return null;   // nowa, pusta baza
    const prev = has("meta") ? ((this.db.prepare("SELECT value FROM meta WHERE key = 'app_version'").get() || {}).value || "") : "";
    if (prev === R.VERSION) return null;
    // numeracja od 1.0.0 („epoka 2”): baza bez znacznika epoki pochodzi z dawnej linii 3.x — jest starsza od każdej wersji 1.x
    const epoch = has("meta") ? ((this.db.prepare("SELECT value FROM meta WHERE key = 'version_epoch'").get() || {}).value || "") : "";
    const norm = v => (!epoch && Number(String(v).split(".")[0]) >= 2) ? [0].concat(String(v).split(".").map(Number)) : String(v).split(".").map(Number);
    const cmp = (a, b) => { const x = norm(a), y = String(b).split(".").map(Number); for (let i = 0; i < 4; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) - (y[i] || 0); return 0; };
    if (prev && cmp(prev, R.VERSION) > 0) this.log("WARN", `Baza była używana przez nowszą wersję ${prev} (uruchomiona: ${R.VERSION}). Zalecany powrót do wersji ${prev}.`);
    const r = this.backup(`przed-aktualizacja-${(prev || "starsza").replace(/[^\w]/g, "_")}`);
    this.log("INFO", `Aktualizacja ${prev || "(wersja sprzed 3.9.1)"} → ${R.VERSION}: kopia bazy przed zmianami: ${r.name}`);
    return Object.assign({ from: prev || "", to: R.VERSION }, r);
  }
  /**
   * Kopia robocza dla komendy „wszystko albo nic”: rdzeń odtworzony z JSON (mały) + płytkie kopie tablic kolekcji
   * (rekordy współdzielone i zamrożone). Dopisanie / usunięcie / podmiana rekordu działa bez kopiowania historii.
   */
  workCopy() {
    const w = JSON.parse(this.coreJson);
    for (const k of ROWS) w[k] = Array.isArray(this.state[k]) ? this.state[k].slice() : [];
    return w;
  }
  /** Wysyłka przerwana zatrzymaniem serwera wraca do kolejki. Tylko serwer (nie --check / --backup-now obok pracującego serwera). */
  requeueInterrupted() { this.db.prepare("UPDATE outbox SET status = 'QUEUED' WHERE status = 'SENDING'").run(); }
  /** Pełna, zmienialna kopia stanu (ścieżka zapasowa dla komend zmieniających istniejące rekordy w miejscu). */
  fullCopy() { return R.clone(this.state); }
  today() { return R.Dates.isISO(this.cfg.todayOverride) ? this.cfg.todayOverride : R.Dates.localToday(); }
  tx(fn) {
    this.db.exec("BEGIN IMMEDIATE");
    try { const r = fn(); this.db.exec("COMMIT"); return r; } catch (e) { try { this.db.exec("ROLLBACK"); } catch (x) {} throw e; }
  }
  load() {
    const row = this.db.prepare("SELECT rev, json, sha256 FROM state WHERE id = 1").get();
    this.idx = {}; this.ord = {}; this.deltas = []; this.deltaBase = 0; this.stateSha = ""; this.ordStrict = {};
    for (const k of ROWS) { this.idx[k] = new Map(); this.ord[k] = new Map(); }
    if (!row) { this.state = null; this.coreJson = null; return; }
    if (sha256(row.json) !== row.sha256) { this.integrity.ok = false; this.integrity.notes.push("state checksum mismatch"); this.log("ERROR", "Suma kontrolna stanu nie zgadza się — sprawdź bazę / przywróć kopię."); }
    const storage = (this.db.prepare("SELECT value FROM meta WHERE key = 'storage'").get() || {}).value || "";
    let full = JSON.parse(row.json), bad = 0;
    if (storage === "rows-1") {
      for (const k of ROWS) full[k] = [];
      for (const r of this.db.prepare("SELECT coll, id, ord, json, sha FROM rows ORDER BY coll, ord").iterate()) {
        if (!ROWSET.has(r.coll)) continue;
        if (sha256(r.json) !== r.sha) { bad++; if (bad <= 5) this.integrity.notes.push(`row checksum mismatch ${r.coll}/${r.id}`); }
        full[r.coll].push(JSON.parse(r.json)); this.ord[r.coll].set(r.id, r.ord);
      }
      if (bad) { this.integrity.ok = false; this.log("ERROR", `Suma kontrolna ${bad} rekordów nie zgadza się — sprawdź bazę / przywróć kopię.`); }
      this.stateSha = (this.db.prepare("SELECT value FROM meta WHERE key = 'state_sha'").get() || {}).value || "";
    }
    const m = R.migrate(full);
    if (m.error) throw new Error("Nie można wczytać danych: " + m.error);
    this.verifyJournal();
    if (storage !== "rows-1" || m.from !== m.to) {
      // baza sprzed 3.10 (jeden dokument JSON) albo migracja schematu → pełny zapis wierszy;
      // kopia „przed-aktualizacja” powstała przy otwarciu bazy
      this.state = null; this.coreJson = null;
      this.saveState(m.state, { id: null, login: "system" }, m.from !== m.to ? "system.migrate" : "system.storage", { from: m.from, to: m.to, zapis: "przyrostowy (wiersze)", rekordy: ROWS.reduce((n, k) => n + (m.state[k] || []).length, 0) }, m.state.rev);
      this.log("INFO", storage !== "rows-1" ? `Zapis przyrostowy: dane przeniesione do wierszy (${ROWS.map(k => `${k} ${(m.state[k] || []).length}`).join(", ")})` : `Migracja danych ${m.from} → ${m.to}`);
      return;
    }
    this.state = m.state;
    for (const k of ROWS) { this.state[k] = this.state[k] || []; for (const el of this.state[k]) { this.idx[k].set(el.id, el); deepFreeze(el); } }
    this.coreJson = coreJsonOf(this.state); this.deltaBase = this.state.rev;
    // kolejność `ord` ściśle rosnąca wzdłuż tablicy (warunek szybkiej ścieżki zapisu); saveState utrzymuje ją dalej
    this.ordStrict = {};
    for (const k of ROWS) { let last = -Infinity, ok = true; for (const el of this.state[k]) { const o = this.ord[k].get(el.id); if (!(o > last)) { ok = false; break; } last = o; } this.ordStrict[k] = ok; }
  }
  /** Łańcuch skrótów dziennika — każdy wpis zawiera skrót poprzedniego. */
  verifyJournal() {
    let prev = "0".repeat(64), n = 0;
    for (const j of this.db.prepare("SELECT * FROM journal ORDER BY seq").iterate()) {
      const h = sha256([prev, j.ts, j.user_id || "", j.cmd, j.args, j.rev_before, j.rev_after, j.state_sha || ""].join("|"));
      if (j.prev_hash !== prev || j.hash !== h) { this.integrity.ok = false; this.integrity.notes.push(`journal broken at ${j.seq}`); this.log("ERROR", `Dziennik zmian naruszony przy wpisie ${j.seq}`); return false; }
      prev = j.hash; n++;
    }
    this.journalHead = prev; this.journalCount = n;
    return true;
  }
  /**
   * Zapis stanu + wpis dziennika w JEDNEJ transakcji — tylko zmienione rekordy kolekcji (porównanie tożsamości:
   * rekord niezmieniony to ten sam, zamrożony obiekt) i rdzeń. `state_sha` w dzienniku = skrót łańcuchowy zmian.
   */
  saveState(next, user, cmd, argsForJournal, revBefore) {
    const prev = this.state, full = !prev, ts = nowIso();
    const argsTxt = JSON.stringify(argsForJournal == null ? {} : argsForJournal).slice(0, 200000);
    const coreJson = coreJsonOf(next), coreSha = sha256(coreJson);
    const plan = [], digest = [coreSha];
    const delta = { rev: next.rev, up: {}, del: {}, order: false, access: !prev || this.accessKey(prev) !== this.accessKey(next) };
    for (const k of ROWS) {
      const arr = Array.isArray(next[k]) ? next[k] : (next[k] = []);
      if (!full && prev[k] === arr) continue;
      const old = this.idx[k], ordOld = this.ord[k];
      // szybka ścieżka: poprzednia tablica bez zmian pozycji (te same rekordy albo podmienione rekordy o tym samym id)
      // + rekordy dopisane na końcu — wynik identyczny jak pętla pełna, koszt O(liczba zmian) zamiast O(historia) Map/Set
      const pa = full ? null : prev[k];
      if (!full && this.ordStrict && this.ordStrict[k] && Array.isArray(pa) && arr.length >= pa.length && old.size === pa.length) {
        const up = []; let ok = true;
        for (let i = 0; i < pa.length; i++) { const el = arr[i]; if (el === pa[i]) continue; if (!el || el.id == null || el.id !== pa[i].id) { ok = false; break; } up.push(i); }
        if (ok) {
          const ords = new Array(arr.length); let last = -Infinity;
          for (const i of up) ords[i] = ordOld.get(arr[i].id);
          if (pa.length) last = ordOld.get(pa[pa.length - 1].id);
          const fresh = new Set();
          for (let i = pa.length; i < arr.length; i++) {
            const el = arr[i];
            if (!el || el.id == null) throw new Error(`Rekord bez identyfikatora w kolekcji ${k}`);
            if (old.has(el.id) || fresh.has(el.id)) throw new Error(`Powtórzony identyfikator ${el.id} w kolekcji ${k}`);
            fresh.add(el.id); up.push(i);
          }
          let renumber = false;
          for (let i = pa.length; i < arr.length; i++) {
            const v = last === -Infinity ? 0 : Math.floor(last) + 1;
            if (!(v > last)) { renumber = true; break; }
            ords[i] = v; last = v;
          }
          if (!renumber) {
            const upRows = up.map(i => { const json = JSON.stringify(arr[i]); return { i, id: String(arr[i].id), json, sha: sha256(json) }; });
            for (const r of upRows) digest.push(r.sha);
            plan.push({ k, arr, upRows, del: [], ords, renumber: false, from: pa.length });
            delta.up[k] = upRows.map(r => r.id); delta.del[k] = [];
            continue;
          }
        }
      }
      const seen = new Set(), up = [];
      for (let i = 0; i < arr.length; i++) {
        const el = arr[i];
        if (!el || el.id == null) throw new Error(`Rekord bez identyfikatora w kolekcji ${k}`);
        if (seen.has(el.id)) throw new Error(`Powtórzony identyfikator ${el.id} w kolekcji ${k}`);
        seen.add(el.id);
        if (full || old.get(el.id) !== el) up.push(i);
      }
      const del = full ? [] : [...old.keys()].filter(id => !seen.has(id));
      // kolejność: niezmienione rekordy zachowują `ord`; nowe dostają wartość między sąsiadami; inaczej renumeracja
      const ords = new Array(arr.length); let renumber = full, last = -Infinity;
      for (let i = 0; i < arr.length && !renumber; i++) {
        const o = ordOld.get(arr[i].id);
        if (o !== undefined && o > last) { ords[i] = o; last = o; continue; }
        if (o !== undefined) { renumber = true; break; }
        let nextKnown = Infinity;
        for (let j = i + 1; j < arr.length; j++) { const q = ordOld.get(arr[j].id); if (q !== undefined) { nextKnown = q; break; } }
        const v = nextKnown === Infinity ? (last === -Infinity ? 0 : Math.floor(last) + 1) : (last === -Infinity ? nextKnown - 1 : (last + nextKnown) / 2);
        if (!(v > last) || !(v < nextKnown) || nextKnown - last < 1e-6) { renumber = true; break; }
        ords[i] = v; last = v;
      }
      if (renumber) for (let i = 0; i < arr.length; i++) ords[i] = i;
      const upRows = up.map(i => { const json = JSON.stringify(arr[i]); return { i, id: String(arr[i].id), json, sha: sha256(json) }; });
      for (const r of upRows) digest.push(r.sha);
      for (const id of del) digest.push("-" + k + "/" + id);
      plan.push({ k, arr, upRows, del, ords, renumber });
      delta.up[k] = upRows.map(r => r.id); delta.del[k] = del.map(String);
      if (renumber && !full) delta.order = true;
      // nowy rekord przed rekordem już istniejącym (nie dopisany na końcu) zmienia kolejność u klientów
      if (!full && !renumber) {
        let lastOld = -1; for (let i = arr.length - 1; i >= 0; i--) if (ordOld.has(String(arr[i].id))) { lastOld = i; break; }
        if (upRows.some(r => !ordOld.has(r.id) && r.i < lastOld)) delta.order = true;
      }
    }
    const sh = sha256([this.stateSha || "", ...digest].join("|"));
    const prevHash = this.journalHead || "0".repeat(64);
    const rb = revBefore == null ? null : revBefore;
    const hash = sha256([prevHash, ts, (user && user.id) || "", cmd, argsTxt, rb, next.rev, sh].join("|"));
    const write = () => this.tx(() => {
      const upsert = this.db.prepare("INSERT INTO rows(coll, id, ord, json, sha) VALUES (?, ?, ?, ?, ?) ON CONFLICT(coll, id) DO UPDATE SET ord = excluded.ord, json = excluded.json, sha = excluded.sha");
      const delStmt = this.db.prepare("DELETE FROM rows WHERE coll = ? AND id = ?");
      const ordStmt = this.db.prepare("UPDATE rows SET ord = ? WHERE coll = ? AND id = ?");
      // PostgreSQL: wiersz stanu zablokowany na czas transakcji; zapis tylko, gdy baza jest w rewizji znanej temu serwerowi
      // (inny proces zmienił dane → nic nie zapisujemy; ochrona przed nadpisaniem cudzych zmian)
      if (this.pg && !full) {
        const cur = this.db.prepare("SELECT rev FROM state WHERE id = 1 FOR UPDATE").get();
        if (!cur || cur.rev !== prev.rev) { this.needsReload = true; throw new Error(`stan w bazie (rewizja ${cur ? cur.rev : "brak"}) różni się od stanu serwera (rewizja ${prev.rev}) — dane zmienił inny proces; serwer wczyta stan z bazy przy następnej operacji`); }
      }
      if (this.pg) this.db.deferWrites();       // zapisy tej transakcji wysyłane jedną paczką razem z COMMIT
      if (full) this.db.exec("DELETE FROM rows");
      for (const p of plan) {
        const upSet = new Set(p.upRows.map(r => r.i));
        for (const r of p.upRows) upsert.run(p.k, r.id, p.ords[r.i], r.json, r.sha);
        for (const id of p.del) delStmt.run(p.k, String(id));
        if (p.renumber && !full) for (let i = 0; i < p.arr.length; i++) if (!upSet.has(i)) ordStmt.run(p.ords[i], p.k, String(p.arr[i].id));
      }
      this.db.prepare("INSERT INTO state(id, rev, schema, json, sha256, updated_at) VALUES (1, ?, ?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET rev = excluded.rev, schema = excluded.schema, json = excluded.json, sha256 = excluded.sha256, updated_at = excluded.updated_at")
        .run(next.rev, next.schema, coreJson, coreSha, ts);
      const meta = this.db.prepare("INSERT INTO meta(key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value");
      meta.run("storage", "rows-1"); meta.run("state_sha", sh);
      this.db.prepare("INSERT INTO journal(ts, user_id, user_login, cmd, args, rev_before, rev_after, state_sha, prev_hash, hash) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
        .run(ts, (user && user.id) || null, (user && user.login) || null, cmd, argsTxt, rb, next.rev, sh, prevHash, hash);
      this.pendingHead = hash;
    });
    try { write(); }
    catch (e) {
      // PostgreSQL: połączenie zerwane w trakcie zapisu — wynik zatwierdzenia nieznany. Wpis dziennika o tym skrócie
      // istnieje tylko wtedy, gdy cała transakcja została zatwierdzona; inaczej baza wycofała wszystko (nic nie zapisano).
      // Gdy bazy nie da się teraz zapytać, wynik pozostaje nieznany: serwer nie zgaduje — przed następną operacją
      // wczyta stan z bazy (heal), a użytkownik dostaje informację, że zapis trzeba sprawdzić.
      if (!(this.pg && e && e.connectionLost) || e.notSent) throw e;      // notSent: polecenie nie dotarło do bazy — na pewno nic nie zapisano
      let found = null;
      try { if (this.db.recover()) found = !!this.db.prepare("SELECT 1 AS x FROM journal WHERE hash = ?").get(hash); } catch (x) { if (x && x.fatal) throw x; }
      if (found === null) { this.needsReload = true; e.uncertain = true; throw e; }
      if (!found) throw e;
      this.pendingHead = hash;
      this.log("WARN", `Zapis ${cmd} (rewizja ${next.rev}) potwierdzony w dzienniku po zerwaniu połączenia z bazą`);
    }
    // dopiero po udanej transakcji: indeksy, kolejność, zamrożenie nowych rekordów, stan w pamięci
    for (const p of plan) {
      const idx = full ? new Map() : this.idx[p.k], ord = this.ord[p.k];
      if (full || p.renumber) ord.clear();
      for (const id of p.del) { idx.delete(id); ord.delete(id); }
      for (const r of p.upRows) { const el = p.arr[r.i]; idx.set(el.id, el); deepFreeze(el); }
      for (let i = p.from || 0; i < p.arr.length; i++) ord.set(String(p.arr[i].id), p.ords[i]);
      this.idx[p.k] = idx;
      if (this.ordStrict) this.ordStrict[p.k] = true;
    }
    this.journalHead = this.pendingHead; this.journalCount = (this.journalCount || 0) + 1;
    this.state = next; this.coreJson = coreJson; this.stateSha = sh;
    if (!full) {
      this.deltas.push(delta);
      if (this.deltas.length > 500) { const cut = this.deltas.splice(0, this.deltas.length - 500); this.deltaBase = cut[cut.length - 1].rev; }
    } else { this.deltas = []; this.deltaBase = next.rev; }
  }
  /** Dane decydujące o widoczności (konta, role, magazyny): ich zmiana wymaga u klientów pełnego odświeżenia. */
  accessKey(s) { return JSON.stringify([s.users, s.rolePerms, s.warehouses]); }
  /**
   * Zmiany od rewizji `since` (dla synchronizacji przeglądarek): { up: {kolekcja: Set id}, del: {…} } albo null,
   * gdy potrzebny pełny stan (brak historii zmian, zmiana uprawnień / kolejności).
   */
  changesSince(since) {
    const cur = this.state && this.state.rev;
    if (!Number.isInteger(since) || since < 0 || since > cur) return null;
    if (since === cur) return { up: {}, del: {} };
    if (since < this.deltaBase) return null;                 // zmiany sprzed startu serwera / przyciętej historii
    const up = {}, del = {};
    for (const d of this.deltas) {
      if (d.rev <= since) continue;
      if (d.access || d.order) return null;
      for (const k of Object.keys(d.up)) for (const id of d.up[k]) { (up[k] = up[k] || new Set()).add(id); if (del[k]) del[k].delete(id); }
      for (const k of Object.keys(d.del)) for (const id of d.del[k]) { (del[k] = del[k] || new Set()).add(id); if (up[k]) up[k].delete(id); }
    }
    return { up, del };
  }


  /**
   * PostgreSQL: po zapisie o nieznanym wyniku albo po wykryciu zmiany danych przez inny proces stan w pamięci
   * jest wczytywany z bazy przed kolejną operacją — serwer nigdy nie pracuje na stanie innym niż zapisany.
   * Zwraca null (stan aktualny) albo odpowiedź z błędem (baza nadal niedostępna).
   */
  heal() {
    if (!this.needsReload) return null;
    try { this.load(); this.needsReload = false; this.log("WARN", `Stan wczytany ponownie z bazy (rewizja ${this.state ? this.state.rev : "—"})`); return null; }
    catch (e) { this.log("ERROR", "Ponowne wczytanie stanu z bazy nieudane: " + e.message); return { ok: false, code: "DB", error: t("Zapis w bazie nieudany — nic nie zapisano: {m}", { m: e.message }) }; }
  }
  /** Odpowiedź po nieudanym zapisie; przy nieznanym wyniku (zerwane połączenie w chwili zatwierdzania) — prośba o sprawdzenie. */
  saveError(label, e) {
    this.log("ERROR", `Zapis nieudany (${label}): ${e.message}`);
    if (e && e.uncertain) return { ok: false, code: "DB_UNCERTAIN", error: t("Połączenie z bazą danych zostało przerwane w chwili zapisu. Odśwież program i sprawdź, czy operacja została zapisana, zanim wprowadzisz ją ponownie.") };
    return { ok: false, error: t("Zapis w bazie nieudany — nic nie zapisano: {m}", { m: e.message }), code: "DB" };
  }
  /** Komenda usługi: silnik na kopii → zapis atomowy → stan w pamięci. */
  execute(userId, cmd, args, lang, meta) {
    if (!Service.has(cmd)) return { ok: false, error: t("Nieznana komenda: {c}", { c: cmd }), code: "UNKNOWN" };
    I18N.setLang(lang || "pl");
    { const h = this.heal(); if (h) return h; }
    const ctx = Object.assign({ user: { id: userId }, today: this.today() }, meta && { ip: meta.ip || "", ua: String(meta.ua || "").slice(0, 200) });
    const rev0 = this.state.rev;
    const { res, state } = this.runFast(cmd, work => Service.run(this.state, cmd, args, ctx, work));
    if (state) {
      const u = R.byId(state.users, userId) || R.byId(this.state.users, userId);
      const journalArgs = cmd === "data.import" ? { operacje: (args.state && args.state.operations || []).length, rewizja: args.state && args.state.rev } : args;
      try { this.saveState(state, u, cmd, journalArgs, rev0); }
      catch (e) { return this.saveError(cmd, e); }
      res.__changed = true;
    }
    return res;
  }
  /**
   * Szybka ścieżka komendy: kopia robocza bez kopiowania historii. Gdy kod silnika zmienia istniejący (zamrożony)
   * rekord w miejscu, zapis się nie udaje (TypeError) — komenda jest wtedy powtarzana na pełnej kopii stanu;
   * wynik jest ten sam, różni się tylko czas. Licznik `fallbacks` i dziennik wskazują miejsca do optymalizacji.
   */
  runFast(label, run) {
    let out;
    try { out = run(this.workCopy()); }
    catch (e) { if (!FROZEN_WRITE.test(String(e && e.message))) throw e; out = { res: { ok: false, code: "INTERNAL", error: e.message }, state: null }; }
    if (!out.state && out.res && out.res.code === "INTERNAL" && FROZEN_WRITE.test(String(out.res.error))) {
      this.fallbacks = (this.fallbacks || 0) + 1;
      this.log("INFO", `Komenda ${label}: zmiana istniejącego rekordu — wykonanie na pełnej kopii (${String(out.res.error).slice(0, 160)})`);
      out = run(this.fullCopy());
      if (out.state) this.reuseUnchanged(out.state);
    }
    return out;
  }
  /** Po pełnej kopii: rekordy identyczne z dotychczasowymi zastępuje oryginałami (zapis tylko faktycznie zmienionych). */
  reuseUnchanged(next) {
    for (const k of ROWS) {
      const arr = next[k], idx = this.idx[k];
      if (!Array.isArray(arr)) continue;
      for (let i = 0; i < arr.length; i++) {
        const o = arr[i] && idx.get(arr[i].id);
        if (o && JSON.stringify(o) === JSON.stringify(arr[i])) arr[i] = o;
      }
    }
  }
  /** Zmiana stanu przez hosta (bez komendy użytkownika): aktywacja, wpis audytu. Zapis atomowy jak execute. */
  applyChange(label, fn, journalArgs, actor) {
    { const h = this.heal(); if (h) return h; }
    const rev0 = this.state.rev;
    const { res, state } = this.runFast(label, work => Service.apply(this.state, fn, work));
    if (state) {
      try { this.saveState(state, actor || null, label, journalArgs || {}, rev0); }
      catch (e) { return this.saveError(label, e); }
      res.__changed = true;
    }
    return res;
  }
  /** Wpis dziennika audytu wykonany przez serwer (np. wysyłka e-mail, prośba o reset hasła). */
  auditEvent(rec, meta, actor) {
    return this.applyChange("audit." + String(rec.code || "event").toLowerCase(), s => {
      s.rev += 1;
      R.audit(s, Object.assign({ user: actor ? R.byId(s.users, actor.id) || null : null, source: rec.source || N_("Serwer") }, meta || {}), Object.assign({ entity: "user", event: "user" }, rec));
      return { ok: true };
    }, { code: rec.code, entityId: rec.entityId || "" }, actor);
  }

  /* ---------------- konta ---------------- */
  account(userId) { return this.db.prepare("SELECT * FROM accounts WHERE user_id = ?").get(userId) || null; }
  hasAccounts() { return !!this.db.prepare("SELECT 1 FROM accounts LIMIT 1").get(); }
  setPassword(userId, pw, mustChange) {
    const h = hashPassword(pw), prev = this.account(userId);
    this.db.prepare(`INSERT INTO accounts(user_id, algo, salt, hash, params, must_change, failed, locked_until, changed_at, last_login) VALUES (?, ?, ?, ?, ?, ?, 0, NULL, ?, ?)
      ON CONFLICT(user_id) DO UPDATE SET algo = excluded.algo, salt = excluded.salt, hash = excluded.hash, params = excluded.params, must_change = excluded.must_change, failed = 0, locked_until = NULL, changed_at = excluded.changed_at`)
      .run(userId, h.algo, h.salt, h.hash, h.params, mustChange ? 1 : 0, nowIso(), prev ? prev.last_login : null);
  }
  logLogin(login, userId, ok, reason, ip) {
    this.db.prepare("INSERT INTO login_log(ts, login, user_id, ok, reason, ip) VALUES (?, ?, ?, ?, ?, ?)").run(nowIso(), login || null, userId || null, ok ? 1 : 0, reason || "", ip || "");
  }
  login(login, pw, ip, otp) {
    const L = String(login || "").trim().toLowerCase();
    if (!L || !pw) return { ok: false, code: "EMPTY", error: t("Podaj e-mail służbowy i hasło") };
    const em = R.validateCompanyEmail(L, this.state && this.state.config.companyDomains);
    if (!em.ok) { this.logLogin(L, null, false, N_("adres spoza domeny firmowej"), ip); return { ok: false, code: "DOMAIN", field: "login", error: em.error }; }
    const u = this.state && this.state.users.find(x => String(x.login).toLowerCase() === L || String(x.email || "").toLowerCase() === L);
    const acc = u ? this.account(u.id) : null;
    const bad = reason => { this.logLogin(L, u ? u.id : null, false, reason, ip); return { ok: false, code: "BAD", error: t("Nieprawidłowy e-mail lub hasło.") }; };
    if (u && !acc && R.statusOf(u) === "INVITED") { verifyPassword(pw, { algo: "scrypt", salt: "00", hash: "00".repeat(32), params: JSON.stringify(SCRYPT) }); this.logLogin(L, u.id, false, N_("konto nieaktywowane (zaproszenie)"), ip); return { ok: false, code: "INVITED", error: t("Twoje konto nie zostało jeszcze aktywowane.") }; }
    if (!u || !acc) { verifyPassword(pw, { algo: "scrypt", salt: "00", hash: "00".repeat(32), params: JSON.stringify(SCRYPT) }); return bad(N_("nieznany login")); }
    if (acc.locked_until && Date.parse(acc.locked_until) > Date.now()) {
      this.logLogin(L, u.id, false, N_("konto zablokowane"), ip);
      return { ok: false, code: "LOCKED", error: t("Konto zablokowane po nieudanych próbach logowania. Spróbuj za {n} min albo poproś administratora o odblokowanie.", { n: Math.ceil((Date.parse(acc.locked_until) - Date.now()) / 60000) }) };
    }
    if (!verifyPassword(pw, acc)) {
      const failed = acc.failed + 1, lock = failed >= this.cfg.security.maxFailed;
      this.db.prepare("UPDATE accounts SET failed = ?, locked_until = ? WHERE user_id = ?").run(lock ? 0 : failed, lock ? new Date(Date.now() + this.cfg.security.lockMinutes * 60000).toISOString() : acc.locked_until, u.id);
      return bad(N_("błędne hasło"));
    }
    const st = R.statusOf(u);
    if (st === "INVITED" && u.selfRegistered && u.emailUnverified) { this.logLogin(L, u.id, false, N_("rejestracja — adres e-mail niepotwierdzony"), ip); return { ok: false, code: "UNVERIFIED", error: t("Potwierdź adres e-mail — kliknij link z wiadomości wysłanej po rejestracji. Potem administrator nada rolę i magazyn.") }; }
    if (st === "INVITED") { this.logLogin(L, u.id, false, N_("konto nieaktywowane"), ip); return { ok: false, code: "INVITED", error: u.selfRegistered ? t("Konto oczekuje na zatwierdzenie przez administratora. Otrzymasz dostęp po nadaniu roli i magazynu.") : t("Twoje konto nie zostało jeszcze aktywowane.") }; }
    if (st !== "ACTIVE") { this.logLogin(L, u.id, false, st === "SUSPENDED" ? N_("konto zawieszone") : N_("konto dezaktywowane"), ip); return { ok: false, code: "INACTIVE", error: t("Twoje konto jest nieaktywne.") }; }
    if (u.emailUnverified) { this.logLogin(L, u.id, false, N_("adres e-mail niepotwierdzony"), ip); return { ok: false, code: "UNVERIFIED", error: t("Adres e-mail nie został potwierdzony. Kliknij link z wiadomości albo poproś administratora o ponowne wysłanie.") }; }
    // logowanie dwuetapowe: hasło poprawne, ale sesja powstaje dopiero po kodzie z telefonu (albo kodzie zapasowym)
    if (this.twoFactor(u.id).on) {
      if (!String(otp || "").trim()) return { ok: false, code: "TOTP", error: t("Podaj kod z aplikacji uwierzytelniającej") };
      const used = this.checkSecondFactor(u.id, otp);
      if (!used) {
        const failed = acc.failed + 1, lock = failed >= this.cfg.security.maxFailed;
        this.db.prepare("UPDATE accounts SET failed = ?, locked_until = ? WHERE user_id = ?").run(lock ? 0 : failed, lock ? new Date(Date.now() + this.cfg.security.lockMinutes * 60000).toISOString() : acc.locked_until, u.id);
        this.logLogin(L, u.id, false, N_("błędny kod logowania dwuetapowego"), ip);
        return { ok: false, code: "TOTP", error: t("Nieprawidłowy kod. Wpisz aktualny kod z aplikacji albo kod zapasowy.") };
      }
      if (used === "recovery") this.logLogin(L, u.id, true, N_("użyty kod zapasowy logowania dwuetapowego"), ip);
    }
    this.db.prepare("UPDATE accounts SET failed = 0, locked_until = NULL, last_login = ? WHERE user_id = ?").run(nowIso(), u.id);
    this.logLogin(L, u.id, true, "", ip);
    return { ok: true, user: u, mustChange: !!acc.must_change };
  }
  /* ---------------- logowanie dwuetapowe (TOTP) ---------------- */
  // Zapis w tabeli meta (klucz „2fa:<konto>”) — obejmują go kopie zapasowe i przenoszenie między SQLite i PostgreSQL.
  twoFactorRecord(userId) { const r = this.db.prepare("SELECT value FROM meta WHERE key = ?").get("2fa:" + userId); try { return r ? JSON.parse(r.value) : null; } catch (e) { return null; } }
  saveTwoFactor(userId, rec) {
    if (rec) this.db.prepare("INSERT INTO meta(key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run("2fa:" + userId, JSON.stringify(rec));
    else this.db.prepare("DELETE FROM meta WHERE key = ?").run("2fa:" + userId);
  }
  twoFactor(userId) { const r = this.twoFactorRecord(userId); return { on: !!(r && r.on), since: r && r.on ? r.since : null, recoveryLeft: r && r.on ? r.recovery.length : 0 }; }
  /** Nowy klucz do zeskanowania; działa dopiero po potwierdzeniu kodem (enableTwoFactor). */
  startTwoFactor(userId) { const secret = newSecret(); this.saveTwoFactor(userId, { on: false, secret }); return secret; }
  enableTwoFactor(userId, code) {
    const r = this.twoFactorRecord(userId); if (!r || r.on) return null;
    const step = verifyCode(r.secret, code); if (step === null) return null;
    const codes = newRecoveryCodes();
    this.saveTwoFactor(userId, { on: true, secret: r.secret, step, since: nowIso(), recovery: codes.map(recoveryHash) });
    return codes;
  }
  /** Kod z aplikacji (jednorazowy w swoim okresie) albo kod zapasowy (usuwany po użyciu). Zwraca „totp” | „recovery” | null. */
  checkSecondFactor(userId, code) {
    const r = this.twoFactorRecord(userId); if (!r || !r.on) return null;
    const step = verifyCode(r.secret, code, r.step);
    if (step !== null) { this.saveTwoFactor(userId, Object.assign(r, { step })); return "totp"; }
    const h = recoveryHash(code), i = r.recovery.indexOf(h);
    if (i < 0) return null;
    r.recovery.splice(i, 1); this.saveTwoFactor(userId, r); return "recovery";
  }
  /* ---------------- sesje ---------------- */
  createSession(userId, ip, ua) {
    const token = randomBytes(32).toString("base64url"), now = Date.now();
    this.db.prepare("INSERT INTO sessions(token_hash, user_id, created_at, last_seen, expires_at, ip, ua) VALUES (?, ?, ?, ?, ?, ?, ?)")
      .run(sha256(token), userId, new Date(now).toISOString(), new Date(now).toISOString(), new Date(now + this.cfg.session.absoluteHours * 3600000).toISOString(), ip || "", String(ua || "").slice(0, 200));
    return token;
  }
  session(token) {
    if (!token) return null;
    const s = this.db.prepare("SELECT * FROM sessions WHERE token_hash = ?").get(sha256(token));
    if (!s) return null;
    const now = Date.now();
    if (Date.parse(s.expires_at) < now || now - Date.parse(s.last_seen) > this.cfg.session.idleMinutes * 60000) { this.dropSession(token); return null; }
    const u = this.state && R.byId(this.state.users, s.user_id);
    if (!u || R.statusOf(u) !== "ACTIVE" || u.emailUnverified) { this.dropSession(token); return null; }
    if (now - Date.parse(s.last_seen) > 15000) this.db.prepare("UPDATE sessions SET last_seen = ? WHERE token_hash = ?").run(new Date(now).toISOString(), s.token_hash);
    return { userId: s.user_id, user: u };
  }
  /** Czy sesja nadal trwa — bez przedłużania czasu bezczynności (kontrola otwartych połączeń na żywo). */
  sessionAlive(tokenHash) {
    const s = this.db.prepare("SELECT user_id, last_seen, expires_at FROM sessions WHERE token_hash = ?").get(tokenHash);
    if (!s || Date.parse(s.expires_at) < Date.now() || Date.now() - Date.parse(s.last_seen) > this.cfg.session.idleMinutes * 60000) return false;
    const u = this.state && R.byId(this.state.users, s.user_id);
    return !!u && R.statusOf(u) === "ACTIVE" && !u.emailUnverified;
  }
  dropSession(token) { if (token) this.db.prepare("DELETE FROM sessions WHERE token_hash = ?").run(sha256(token)); }
  dropUserSessions(userId, exceptToken) {
    if (exceptToken) this.db.prepare("DELETE FROM sessions WHERE user_id = ? AND token_hash <> ?").run(userId, sha256(exceptToken));
    else this.db.prepare("DELETE FROM sessions WHERE user_id = ?").run(userId);
  }
  purgeSessions() { this.db.prepare("DELETE FROM sessions WHERE expires_at < ?").run(nowIso()); }

  /* ---------------- pierwsze uruchomienie ---------------- */
  /**
   * Pusta baza + konfiguracja `initialAdmin` → konto administratora z hasłem startowym (zmiana wymagana przy pierwszym
   * logowaniu), 3 magazyny, katalog produktów, rejestracja z ekranu logowania włączona. Wykonywane tylko raz.
   */
  bootstrap(init) {
    if (this.hasAccounts() || !init || !init.email) return { ok: false, skipped: true };
    const L = String(init.email).trim().toLowerCase();
    if (!R.EMAIL_RE.test(L)) return { ok: false, error: "initialAdmin.email: nieprawidłowy adres" };
    const pe = AuthLib.passwordError(init.password, L); if (pe) return { ok: false, error: "initialAdmin.password: " + pe };
    const s = R.Seed.minimal({ email: L, name: String(init.name || "Administrator").trim(), today: this.today(), allowSelfRegistration: init.allowSelfRegistration !== false });
    if (!R.companyEmail(s, L)) return { ok: false, error: "initialAdmin.email: adres spoza domen firmowych" };
    s.rev = (s.rev || 0) + 1;
    this.state = null;   // pierwsze uruchomienie: zapis pełny (bez porównania z poprzednim stanem)
    this.saveState(s, { id: "u_admin", login: L }, "system.setup", { sample: false, bootstrap: true }, 0);
    this.setPassword("u_admin", init.password, true);
    this.log("INFO", `Pierwsze uruchomienie: administrator ${L} (hasło startowe z konfiguracji — zmiana wymagana przy pierwszym logowaniu)`);
    return { ok: true };
  }
  setup({ name, email, login, password, sample, lang }) {
    if (this.hasAccounts()) return { ok: false, error: t("Serwer jest już skonfigurowany") };
    const L = String(email || login || "").trim().toLowerCase();
    if (!R.EMAIL_RE.test(L)) return { ok: false, error: t("Podaj adres e-mail") };
    if (String(name || "").trim().length < 3) return { ok: false, error: t("Podaj imię i nazwisko (co najmniej 3 znaki)") };
    const pe = AuthLib.passwordError(password, L); if (pe) return { ok: false, error: pe };
    let s;
    if (sample) {
      s = R.Seed.build(this.today());
      const admin = R.byId(s.users, "u_admin");
      const clash = s.users.find(u => u.login === L && u.id !== "u_admin");
      if (clash) clash.login = clash.email = "demo." + clash.login;
      Object.assign(admin, { login: L, email: L, name: String(name).trim(), lang: lang || "" });
    } else s = R.Seed.minimal({ email: L, name: String(name).trim(), lang, today: this.today() });
    if (!R.companyEmail(s, L)) return { ok: false, error: t("Wymagany e-mail firmowy ({d})", { d: s.config.companyDomains.map(d => "@" + d).join(", ") }) };
    s.rev = (s.rev || 0) + 1;
    this.state = null;   // pierwsze uruchomienie: zapis pełny (bez porównania z poprzednim stanem)
    this.saveState(s, { id: "u_admin", login: L }, "system.setup", { sample: !!sample }, 0);
    this.setPassword("u_admin", password, false);
    if (sample) for (const u of s.users) if (u.id !== "u_admin" && R.statusOf(u) === "ACTIVE") this.setPassword(u.id, AuthLib.DEMO_PASSWORD, true);
    this.log("INFO", `Pierwsze uruchomienie: administrator ${L}, dane przykładowe: ${sample ? "tak" : "nie"}`);
    return { ok: true };
  }

  /** Rejestracja z ekranu logowania: profil „oczekuje na zatwierdzenie” + hasło (bez sesji). */
  register(rec, password, lang, meta) {
    I18N.setLang(lang || "pl");
    const pe = AuthLib.passwordError(password, rec && rec.email); if (pe) return { ok: false, errors: { password: pe }, error: pe };
    { const h = this.heal(); if (h) return h; }
    const rev0 = this.state.rev;
    // adres potwierdza się linkiem z e-maila; administratorzy dostają powiadomienie po potwierdzeniu
    const { res, state } = this.runFast("auth.register", work => Service.register(this.state, rec, this.today(), meta, { emailUnverified: true }, work));
    if (!state) return res;
    try { this.saveState(state, null, "auth.register", { email: res.rec.login }, rev0); }
    catch (e) { return this.saveError("auth.register", e); }
    this.setPassword(res.rec.id, password, false);
    this.log("INFO", `Rejestracja: ${res.rec.login} — oczekuje na potwierdzenie adresu i zatwierdzenie`);
    return { ok: true, userId: res.rec.id };
  }
  /* ---------------- tokeny e-mail (jednorazowe, w bazie tylko skrót) ---------------- */
  /** Nowy token; poprzednie niewykorzystane tokeny tego rodzaju dla użytkownika tracą ważność. */
  createToken(userId, kind, hours, email, createdBy) {
    const token = randomBytes(32).toString("base64url"), now = Date.now();
    this.tx(() => {
      this.db.prepare("UPDATE tokens SET used_at = ? WHERE user_id = ? AND kind = ? AND used_at IS NULL").run(nowIso(), userId, kind);
      this.db.prepare("INSERT INTO tokens(token_hash, user_id, kind, email, created_at, expires_at, used_at, created_by) VALUES (?, ?, ?, ?, ?, ?, NULL, ?)")
        .run(sha256(token), userId, kind, email || null, new Date(now).toISOString(), new Date(now + hours * 3600000).toISOString(), createdBy || null);
    });
    return token;
  }
  /** Sprawdzenie tokenu bez zużycia. Zwraca { ok, row } albo { ok:false, code: BAD|USED|EXPIRED }. */
  peekToken(token, kind) {
    if (!token || typeof token !== "string" || token.length < 20 || token.length > 100) return { ok: false, code: "BAD" };
    const row = this.db.prepare("SELECT * FROM tokens WHERE token_hash = ? AND kind = ?").get(sha256(token), kind);
    if (!row) return { ok: false, code: "BAD" };
    if (row.used_at) return { ok: false, code: "USED" };
    if (Date.parse(row.expires_at) < Date.now()) return { ok: false, code: "EXPIRED" };
    return { ok: true, row };
  }
  /** Zużycie tokenu (atomowo — drugi raz ten sam token nie przejdzie). */
  useToken(token, kind) {
    const p = this.peekToken(token, kind);
    if (!p.ok) return p;
    const r = this.db.prepare("UPDATE tokens SET used_at = ? WHERE token_hash = ? AND used_at IS NULL").run(nowIso(), p.row.token_hash);
    return r.changes === 1 ? p : { ok: false, code: "USED" };
  }
  dropTokens(userId, kind) { this.db.prepare(`UPDATE tokens SET used_at = ? WHERE user_id = ? AND used_at IS NULL${kind ? " AND kind = ?" : ""}`).run(...[nowIso(), userId].concat(kind ? [kind] : [])); }
  tokenInfo(userId) {
    return this.db.prepare("SELECT kind, created_at AS createdAt, expires_at AS expiresAt, used_at AS usedAt FROM tokens WHERE user_id = ? ORDER BY created_at DESC LIMIT 5").all(userId);
  }
  /** Wysyłka natychmiastowa (wiadomości z jednorazowym linkiem) — tylko wpis w dzienniku, bez treści; nie ponawiana. */
  logMail(template, to, userId, r, transport) {
    const ts = nowIso();
    this.db.prepare("INSERT INTO outbox(ts, template, to_addr, user_id, status, error, provider_id, transport, kind, subject, attempts, sent_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'auth', ?, 1, ?, ?)")
      .run(ts, template, to, userId || null, r.ok ? "SENT" : "DEAD", r.ok ? null : String(r.error || "").slice(0, 500), r.providerId || r.file || null, transport || "", r.subject || null, r.ok ? ts : null, ts);
  }
  mailLog(limit = 200) { return this.db.prepare("SELECT id, ts, template, to_addr AS \"to\", user_id AS userId, status, error, transport FROM outbox ORDER BY id DESC LIMIT ?").all(limit); }

  /* ---------------- kolejka wysyłki (powiadomienia, wiadomości testowe) ---------------- */
  /** Ponowienia po błędzie: 1 min, 5 min, 15 min, 1 h, 6 h — potem DEAD (ręczne ponowienie przez administratora). */
  static RETRY_MINUTES = [1, 5, 15, 60, 360];
  enqueueMail(template, to, userId, subject, body, noticeId) {
    const ts = nowIso();
    return Number(this.db.prepare("INSERT INTO outbox(ts, template, to_addr, user_id, status, kind, subject, body, attempts, next_at, notice_id, updated_at) VALUES (?, ?, ?, ?, 'QUEUED', ?, ?, ?, 0, ?, ?, ?)")
      .run(ts, template, to, userId || null, template === "notice" ? "notice" : template === "document" ? "document" : "test", String(subject || "").slice(0, 300), JSON.stringify(body), ts, noticeId || null, ts).lastInsertRowid);
  }
  /** Liczba wiadomości z dokumentami wysłanych przez użytkownika od podanej chwili (limit wysyłki). */
  documentsSince(userId, sinceIso) { return this.db.prepare("SELECT COUNT(*) AS n FROM outbox WHERE kind = 'document' AND user_id = ? AND ts >= ?").get(userId, sinceIso).n; }
  /** Wiadomości do wysłania teraz — pobranie oznacza je jako SENDING (jeden proces serwera). */
  claimDue(limit = 10) {
    const now = nowIso();
    return this.tx(() => {
      const rows = this.db.prepare("SELECT * FROM outbox WHERE status IN ('QUEUED','FAILED') AND body IS NOT NULL AND (next_at IS NULL OR next_at <= ?) ORDER BY id LIMIT ?").all(now, limit);
      for (const r of rows) this.db.prepare("UPDATE outbox SET status = 'SENDING', updated_at = ? WHERE id = ?").run(now, r.id);
      return rows;
    });
  }
  markSent(id, r, transport) {
    const now = nowIso();
    this.db.prepare("UPDATE outbox SET status = 'SENT', attempts = attempts + 1, error = NULL, body = NULL, provider_id = ?, transport = ?, sent_at = ?, next_at = NULL, updated_at = ? WHERE id = ?")
      .run(r.providerId || r.file || null, transport || "", now, now, id);
  }
  markFailed(id, error, transport) {
    const row = this.db.prepare("SELECT attempts FROM outbox WHERE id = ?").get(id);
    const n = (row ? row.attempts : 0) + 1, wait = Store.RETRY_MINUTES[n - 1];
    const dead = wait === undefined;
    this.db.prepare("UPDATE outbox SET status = ?, attempts = ?, error = ?, transport = ?, next_at = ?, updated_at = ? WHERE id = ?")
      .run(dead ? "DEAD" : "FAILED", n, String(error || "").slice(0, 500), transport || "", dead ? null : new Date(Date.now() + wait * 60000).toISOString(), nowIso(), id);
    return { dead, attempts: n };
  }
  /** Ponowienie ręczne: wiadomość nieudana / porzucona z zachowaną treścią — licznik prób od zera, wysyłka od razu. */
  retryMail(id) {
    const r = this.db.prepare("UPDATE outbox SET status = 'QUEUED', attempts = 0, next_at = ?, updated_at = ? WHERE id = ? AND status IN ('FAILED','DEAD') AND body IS NOT NULL").run(nowIso(), nowIso(), Number(id));
    return r.changes === 1;
  }
  outbox(status, limit = 300) {
    const rows = this.db.prepare(`SELECT id, ts, template, kind, to_addr AS "to", user_id AS userId, status, error, transport, subject, attempts, next_at AS nextAt, sent_at AS sentAt, notice_id AS noticeId, body IS NOT NULL AS retryable FROM outbox ${status ? "WHERE status = ?" : ""} ORDER BY id DESC LIMIT ?`)
      .all(...(status ? [status, limit] : [limit])).map(r => Object.assign(r, { retryable: !!r.retryable }));
    const stats = Object.fromEntries(this.db.prepare("SELECT status, COUNT(*) AS n FROM outbox GROUP BY status").all().map(r => [r.status, r.n]));
    return { rows, stats };
  }
  dropAccount(userId) { this.tx(() => { this.db.prepare("DELETE FROM sessions WHERE user_id = ?").run(userId); this.db.prepare("DELETE FROM accounts WHERE user_id = ?").run(userId); this.saveTwoFactor(userId, null); }); }

  /* ---------------- kopie zapasowe ---------------- */
  backup(reason = "manual") {
    const stamp = nowIso().replace(/[-:]/g, "").replace("T", "-").slice(0, 15);
    const name = `resinvest-${stamp}-${reason}.sqlite`, file = join(this.cfg.backupDir, name);
    if (existsSync(file)) return { ok: true, name, file };
    // SQLite: VACUUM INTO; PostgreSQL: spójny obraz bazy zapisany w tym samym formacie pliku .sqlite
    // (jedna procedura przywracania i wycofania dla obu silników)
    if (this.pg) exportPgToSqlite(this.db, file); else this.db.snapshotTo(file);
    this.verifyBackup(file);
    try { this.db.prepare("INSERT INTO meta(key, value) VALUES ('last_backup', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(nowIso()); } catch (e) { /* baza sprzed tabeli meta */ }
    this.pruneBackups();
    this.log("INFO", `Kopia zapasowa: ${name}`);
    let scans = null; try { scans = this.syncScans(); } catch (e) { this.log("WARN", "Kopia skanów: " + e.message); }
    if (this.cfg.backup.background) { this.shareInBackground(); return { ok: true, name, file, copies: [], scans }; }
    return { ok: true, name, file, copies: this.copyBackup(file, name), scans };
  }
  /**
   * Kontrola gotowej kopii: spójność pliku i ten sam stan danych, co w pracującej bazie (rewizja i głowa dziennika).
   * Kopia, której nie dałoby się przywrócić, nie jest uznawana za kopię: zmiana nazwy na „…uszkodzona” i błąd w dzienniku.
   */
  verifyBackup(file) {
    let problem = "";
    try {
      const db = new DatabaseSync(file, { readOnly: true });
      try {
        const chk = Object.values(db.prepare("PRAGMA integrity_check(1)").get() || {})[0];
        if (chk !== "ok") problem = String(chk);
        else {
          const one = (d, sql) => Object.values(d.prepare(sql).get() || { x: null })[0], HEAD = "SELECT hash AS x FROM journal ORDER BY seq DESC LIMIT 1";
          const head = this.db.hasTable("journal") ? one(db, HEAD) : null;
          // --backup-now obok pracującego serwera: baza mogła pójść dalej — wtedy głowa dziennika kopii musi być w dzienniku bazy
          const moved = head && head !== one(this.db, HEAD);
          if (moved && !this.db.prepare("SELECT 1 AS x FROM journal WHERE hash = ?").get(head)) problem = "dziennik kopii nie należy do tej bazy";
          if (!moved) for (const sql of ["SELECT sha256 AS x FROM state WHERE id = 1", HEAD, "SELECT COUNT(*) AS x FROM rows", "SELECT COUNT(*) AS x FROM accounts"])
            if (this.db.hasTable(/FROM (\w+)/.exec(sql)[1]) && one(db, sql) !== one(this.db, sql)) { problem = "zawartość różni się od bazy (" + /FROM (\w+)/.exec(sql)[1] + ")"; break; }
        }
      } finally { db.close(); }
    } catch (e) { problem = e.message; }
    if (!problem) return;
    const bad = file.replace(/\.sqlite$/, ".uszkodzona");
    try { renameSync(file, bad); } catch (e) { /* plik zostaje pod dotychczasową nazwą */ }
    this.log("ERROR", `KOPIA ZAPASOWA NIEUDANA — plik nie przeszedł kontroli: ${problem} (${bad})`);
    throw new Error("Kopia zapasowa nie przeszła kontroli: " + problem);
  }
  /**
   * 3.12: druga kopia w folderze firmy (np. udział sieciowy \\ue.cz\EPRPL\Data\BIOMASA\kopie, BACKUP_COPY_TO).
   * Baza zostaje na dysku lokalnym (SQLite w trybie WAL nie może pracować na udziale SMB) — na udział trafia tylko gotowy plik kopii.
   * Brak połączenia (VPN rozłączony) nie zatrzymuje serwera: kopia lokalna jest zawsze, błąd udziału trafia do dziennika.
   */
  copyBackup(file, name) { return copyBackupTo(this.cfg.backup.copyTo, file, name, this.cfg.backup, (l, m) => this.log(l, m)); }
  /**
   * Kopia do folderu firmy w osobnym procesie (pracujący serwer): najnowsza kopia bazy i brakujące skany.
   * Jeden proces naraz; zlecenia z tego czasu łączą się w jedno kolejne. Proces zawieszony na udziale jest kończony po 30 min.
   */
  shareInBackground() {
    if (!(this.cfg.backup.copyTo || []).length) return;
    if (this.shareProc) { this.shareAgain = true; return; }
    const b = this.cfg.backup, p = this.shareProc = spawn(process.execPath, ["--disable-warning=ExperimentalWarning", join(ROOT, "server", "share-copy.mjs")], { stdio: ["pipe", "pipe", "ignore"], windowsHide: true, timeout: 1800000 });
    let text = "";
    p.stdout.setEncoding("utf8"); p.stdout.on("data", x => { text += x; });
    p.stdin.on("error", () => { /* proces zakończył się wcześniej */ });
    p.stdin.end(JSON.stringify({ dirs: b.copyTo, key: b.key || "", keepDays: b.keepDays, backupDir: this.cfg.backupDir, scansDir: this.cfg.scansDir }));
    const done = err => {
      if (this.shareProc !== p) return;
      this.shareProc = null; let failed = !!err;
      for (const line of text.split("\n")) { try { const m = JSON.parse(line); this.log(m.level === "INFO" ? "INFO" : "WARN", String(m.text)); if (m.level !== "INFO") failed = true; } catch (e) { /* pusty wiersz */ } }
      if (err) this.log("WARN", "Kopia w folderze firmy NIEUDANA: " + err);
      this.shareRetryAt = failed ? Date.now() + 2 * 3600000 : 0;            // udział wróci (VPN) — ponowienie co 2 godziny
      if (this.shareAgain) { this.shareAgain = false; this.shareInBackground(); }
    };
    p.on("error", e => done(e.message)); p.on("close", (code, signal) => done(signal ? "przekroczony czas (" + signal + ")" : ""));
  }
  /* ---------------- 3.14: skany dokumentów ---------------- */
  /** Bezpieczna ścieżka pliku skanu („SKANY MAJ 2026/plik.jpg”) — tylko wewnątrz folderu skanów. */
  scanPath(rel, base) {
    const root = resolve(base || this.cfg.scansDir), p = resolve(root, String(rel || ""));
    if (!/^SKANY [A-ZĄĆĘŁŃÓŚŹŻ]+ \d{4}\/[A-Za-z0-9._-]{3,160}$/.test(String(rel || "")) || !p.startsWith(root.endsWith(sep) ? root : root + sep)) return null;
    return p;
  }
  /**
   * Zapis pliku skanu: plik tymczasowy → zmiana nazwy (plik nigdy nie jest „w połowie”), potem natychmiastowa kopia w backups\skany.
   * Asynchronicznie — wysyłka dużych zdjęć przez wiele osób naraz nie wstrzymuje pracy pozostałych użytkowników.
   */
  async saveScan(rel, buf) {
    const p = this.scanPath(rel); if (!p) throw new Error("Nieprawidłowa ścieżka skanu");
    await mkdirA(dirname(p), { recursive: true });
    const tmp = p + ".tmp-" + randomBytes(4).toString("hex");
    try { await writeFileA(tmp, buf, { flag: "wx" }); await renameA(tmp, p); }
    catch (e) { await unlinkA(tmp).catch(() => {}); throw e; }
    try { const b = this.scanPath(rel, this.cfg.scansBackupDir); await mkdirA(dirname(b), { recursive: true }); await copyFileA(p, b); }
    catch (e) { this.log("WARN", `Kopia skanu ${rel} nieudana: ${e.message}`); }
    return p;
  }
  /**
   * Kopia zapasowa skanów (jak kopie bazy): lustro folderu skanów w backups\skany oraz w folderze firmy (BACKUP_COPY_TO\skany).
   * Kopiowane są tylko pliki nowe albo zmienione (rozmiar) — szybkie także przy tysiącach zdjęć. Pliki nie są usuwane z kopii.
   */
  syncScans() {
    const src = this.cfg.scansDir, out = { files: 0, copied: 0, targets: [] };
    if (!existsSync(src)) return out;
    const targets = [this.cfg.scansBackupDir].concat(this.cfg.backup.background ? [] : (this.cfg.backup.copyTo || []).map(d => join(d, "skany")));
    for (const dst of targets) {
      // poza serwer trafiają pliki zaszyfrowane (gdy jest BACKUP_KEY)
      const r = mirrorScans(src, dst, dst === targets[0] ? "" : this.cfg.backup.key, (l, m) => this.log(l, m));
      if (dst === targets[0]) out.files = r.files;
      out.targets.push(r.target); if (r.target.ok) out.copied += r.copied;
    }
    if (out.copied) this.log("INFO", `Kopia skanów: ${out.copied} nowych plików (${out.files} w folderze skanów)`);
    return out;
  }
  listBackups() {
    return readdirSync(this.cfg.backupDir).filter(f => /^resinvest-.*\.sqlite$/.test(f))
      .map(f => { const st = statSync(join(this.cfg.backupDir, f)); return { name: f, size: st.size, created: st.mtime.toISOString() }; })
      .sort((a, b) => a.created < b.created ? 1 : -1);
  }
  pruneBackups() {
    const limit = Date.now() - this.cfg.backup.keepDays * 86400000;
    for (const b of this.listBackups()) if (Date.parse(b.created) < limit && /-(auto|daily)\.sqlite$/.test(b.name)) { try { unlinkSync(join(this.cfg.backupDir, b.name)); } catch (e) {} }
  }
  /** Dzienniki tekstowe serwera starsze niż rok (dziennik zmian i audyt w bazie nie są nigdy usuwane). */
  pruneLogs(days = 365) {
    const dir = join(this.cfg.dataDir, "logs"), limit = Date.now() - days * 86400000;
    let n = 0;
    try { for (const f of readdirSync(dir)) if (/^server-\d{4}-\d\d-\d\d\.log$/.test(f) && Date.parse(f.slice(7, 17)) < limit) { unlinkSync(join(dir, f)); n++; } } catch (e) { /* brak folderu dzienników */ }
    return n;
  }
  lastBackup() { const r = this.db.prepare("SELECT value FROM meta WHERE key = 'last_backup'").get(); return r ? r.value : null; }
  /** Kopia automatyczna: raz dziennie po wskazanej godzinie, oraz przy starcie, jeśli ostatnia jest starsza niż 24 h. */
  autoBackup(force) {
    if (!this.state) return null;
    const last = this.lastBackup(), now = new Date();
    const due = force ? (!last || Date.now() - Date.parse(last) > 86400000) : (now.getHours() >= this.cfg.backup.hour && (!last || last.slice(0, 10) !== nowIso().slice(0, 10)));
    return due ? this.backup(force ? "auto" : "daily") : null;
  }
  backupPath(name) {
    const f = basename(String(name || ""));
    if (!/^resinvest-[\w-]+\.sqlite$/.test(f)) return null;
    const p = join(this.cfg.backupDir, f);
    return existsSync(p) ? p : null;
  }
  close() { try { this.db.close(); } catch (e) {} }
}
