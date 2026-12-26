/* =========================================================================
   ResInvest ERP Serwer — silnik SQLite (tryb OFFLINE / jednostanowiskowy / awaryjny).

   Cienka otoczka na `node:sqlite` (DatabaseSync): te same polecenia SQL, ten sam schemat
   i te same ustawienia (WAL, synchronous=FULL) co w wersjach 3.10–3.14. Zapytania
   wykonuje bezpośrednio wbudowany sterownik — bez warstwy pośredniej i bez narzutu.
   ========================================================================= */
import { DatabaseSync } from "node:sqlite";
import { dirname, join } from "node:path";
import { SQLITE_PRAGMAS, SQLITE_DDL, OUTBOX_EXTRA, cutNul } from "./schema.mjs";

const bind = v => typeof v === "string" ? cutNul(v) : v;

export class SqliteDb {
  constructor(file, opts = {}) {
    this.dialect = "sqlite";
    this.file = file;
    this.raw = new DatabaseSync(file, opts.readOnly ? { readOnly: true } : {});
  }
  exec(sql) { return this.raw.exec(sql); }
  /** Zapis: tekst obcinany w miejscu znaku NUL — jak w PostgreSQL (Node.js 24 zapisuje i zwraca NUL w całości). */
  prepare(sql) {
    const st = this.raw.prepare(sql), run = st.run.bind(st);
    st.run = (...args) => run(...args.map(bind));
    return st;
  }
  close() { this.releaseWriterLock(); this.raw.close(); }
  hasTable(name) { return !!this.raw.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(name); }
  /** Schemat i ustawienia — identycznie jak dotychczas (kolumny kolejki 3.5 dodawane do istniejącej tabeli). */
  ensureSchema() {
    this.raw.exec(SQLITE_PRAGMAS + SQLITE_DDL);
    const cols = new Set(this.raw.prepare("PRAGMA table_info(outbox)").all().map(c => c.name));
    for (const [c, def] of OUTBOX_EXTRA) if (!cols.has(c)) this.raw.exec(`ALTER TABLE outbox ADD COLUMN ${c} ${def}`);
    this.raw.exec("CREATE INDEX IF NOT EXISTS outbox_due ON outbox(status, next_at)");
  }
  /** Spójna kopia całej bazy do pliku (bez zatrzymywania pracy). */
  snapshotTo(file) { this.raw.exec(`VACUUM INTO '${file.replace(/'/g, "''")}'`); }
  /**
   * Jeden serwer na folder danych (także na innym porcie): serwer trzyma stan w pamięci, więc dwa naraz nadpisywałyby
   * sobie zmiany. Blokada to otwarta transakcja na osobnym pliku server.lock — system zwalnia ją sam, gdy proces się
   * zakończy (także po awarii), więc nie zostaje „martwa” blokada.
   */
  acquireWriterLock() {
    if (this.lock) return { ok: true };
    const l = new DatabaseSync(join(dirname(this.file), "server.lock"));
    try { l.exec("PRAGMA busy_timeout=0; PRAGMA journal_mode=DELETE; BEGIN EXCLUSIVE"); this.lock = l; return { ok: true }; }
    catch (e) { l.close(); if (/locked|busy/i.test(e.message)) return { ok: false, holder: dirname(this.file) }; throw e; }
  }
  releaseWriterLock() { if (this.lock) { try { this.lock.close(); } catch (e) { /* zamknięta */ } this.lock = null; } }
  /** Błąd połączenia nie dotyczy pliku lokalnego. */
  recover() { return false; }
  describe() { return `SQLite · ${this.file}`; }
}
