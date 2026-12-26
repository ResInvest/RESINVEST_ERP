/* =========================================================================
   ResInvest ERP Serwer — druga kopia w folderze firmy (BACKUP_COPY_TO): kopie bazy i skany.

   Pracujący serwer uruchamia ten plik jako OSOBNY PROCES: niedostępny udział sieciowy (rozłączony VPN) potrafi wstrzymać
   operację na pliku na kilkadziesiąt sekund, a serwer nie może wtedy przestać odpowiadać użytkownikom.
   Polecenia konsoli (--backup-now) i testy wołają te same funkcje bezpośrednio.
   Zadanie (JSON) przychodzi przez standardowe wejście — klucz szyfrowania nie pojawia się w wierszu poleceń.
   ========================================================================= */
import { mkdirSync, copyFileSync, renameSync, statSync, readdirSync, unlinkSync, existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { encryptFile, ENC_EXT, ENC_OVERHEAD } from "./backup-crypto.mjs";

const SCAN_FOLDER = /^SKANY [A-ZĄĆĘŁŃÓŚŹŻ]+ \d{4}$/;

/** Kopia bazy na każdy udział: plik tymczasowy → zmiana nazwy, kontrola rozmiaru, usunięcie starych kopii automatycznych. */
export function copyBackupTo(dirs, file, name, { key = "", keepDays = 90 } = {}, log = () => {}) {
  const out = [];
  for (const dir of dirs || []) {
    try {
      mkdirSync(dir, { recursive: true });
      const target = join(dir, key ? name + ENC_EXT : name), size = statSync(file).size + (key ? ENC_OVERHEAD : 0);
      let done = false; try { done = statSync(target).size === size; } catch (e) { /* jeszcze nie ma */ }
      if (!done) {
        if (key) encryptFile(file, target, key);
        else { const tmp = target + ".tmp"; copyFileSync(file, tmp); renameSync(tmp, target); }
        if (statSync(target).size !== size) throw new Error("plik na udziale ma inny rozmiar niż kopia lokalna");
        log("INFO", `Kopia w folderze firmy${key ? " (zaszyfrowana)" : ""}: ${target}`);
      }
      const limit = Date.now() - keepDays * 86400000;
      for (const f of readdirSync(dir)) if (/^resinvest-.*-(auto|daily)\.sqlite(\.enc)?$/.test(f)) { try { if (statSync(join(dir, f)).mtimeMs < limit) unlinkSync(join(dir, f)); } catch (e) { /* plik zajęty — następnym razem */ } }
      out.push({ dir, ok: true });
    } catch (e) {
      out.push({ dir, ok: false, error: e.message });
      log("WARN", `Kopia w folderze firmy NIEUDANA (${dir}) — sprawdź połączenie VPN / dostęp do udziału: ${e.message}`);
    }
  }
  return out;
}
/** Lustro folderu skanów: tylko pliki nowe albo zmienione (rozmiar); z kopii nic nie jest usuwane. */
export function mirrorScans(src, dst, key = "", log = () => {}) {
  let files = 0, copied = 0;
  try {
    for (const folder of existsSync(src) ? readdirSync(src) : []) {
      if (!SCAN_FOLDER.test(folder)) continue;
      const sd = join(src, folder), dd = join(dst, folder);
      for (const f of readdirSync(sd)) {
        if (f.includes(".tmp-")) continue;
        const sp = join(sd, f), dp = join(dd, key ? f + ENC_EXT : f), st = statSync(sp);
        files++;
        let same = false; try { same = statSync(dp).size === st.size + (key ? ENC_OVERHEAD : 0); } catch (e) { /* brak w kopii */ }
        if (!same) { mkdirSync(dd, { recursive: true }); if (key) encryptFile(sp, dp, key); else copyFileSync(sp, dp); copied++; }
      }
    }
    return { files, copied, target: { dir: dst, ok: true, copied } };
  } catch (e) {
    log("WARN", `Kopia skanów NIEUDANA (${dst}): ${e.message}`);
    return { files, copied, target: { dir: dst, ok: false, error: e.message } };
  }
}
/** Całe zadanie: najnowsza kopia bazy (także ta, która powstała, gdy udział był niedostępny) i brakujące skany. */
export function shareJob(job, log) {
  const names = existsSync(job.backupDir) ? readdirSync(job.backupDir).filter(f => /^resinvest-.*\.sqlite$/.test(f)) : [];
  const last = names.map(n => ({ n, t: statSync(join(job.backupDir, n)).mtimeMs })).sort((a, b) => b.t - a.t)[0];
  const copies = last ? copyBackupTo(job.dirs, join(job.backupDir, last.n), last.n, job, log) : [];
  const scans = job.dirs.map((d, i) => copies[i] && !copies[i].ok ? null : mirrorScans(job.scansDir, join(d, "skany"), job.key, log).target);
  return { copies, scans };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const say = (level, text) => process.stdout.write(JSON.stringify({ level, text }) + "\n");
  try { shareJob(JSON.parse(readFileSync(0, "utf8")), say); } catch (e) { say("WARN", "Kopia w folderze firmy: " + e.message); process.exitCode = 1; }
}
