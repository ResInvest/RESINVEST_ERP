#!/usr/bin/env node
/* =========================================================================
   ResInvest ERP — składniki instalatora Windows: Node.js 24, PostgreSQL 17, Microsoft Visual C++ Runtime.
   Użycie:  node tools/fetch-runtime.mjs [--force]        (wynik: installer/runtime/)

   Każdy plik ma przypiętą wersję i sumę SHA-256 — inny plik przerywa budowę. Aktualizacja składnika = zmiana wersji
   i sumy w PARTS (Node.js: SHASUMS256.txt na nodejs.org; vc_redist: suma jest częścią adresu Microsoft).
   Z archiwum PostgreSQL brane są tylko pliki serwera i narzędzi (bez pgAdmin, StackBuilder, nagłówków i dokumentacji).
   ========================================================================= */
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, openSync, readSync, closeSync, readFileSync, writeFileSync, rmSync, statSync, renameSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { inflateRawSync } from "node:zlib";
import { tmpdir } from "node:os";

const OUT = join(dirname(fileURLToPath(import.meta.url)), "..", "installer", "runtime");
export const PARTS = {
  node: { version: "24.24.0", url: "https://nodejs.org/dist/v24.24.0/node-v24.24.0-win-x64.zip", sha256: "97cde0e6f2bfc44422cdb37ea507ca06f257b8bd70852ee532d44684e46561fc" },
  postgresql: { version: "17.12", url: "https://get.enterprisedb.com/postgresql/postgresql-17.12-1-windows-x64-binaries.zip", sha256: "a2cd8a774389347b70be7748ac4a37ef43cb6ee539c5fc3e85ae264b15e4a04c" },
  vcredist: { version: "2015-2022", url: "https://download.visualstudio.microsoft.com/download/pr/ced55bd0-7b56-4221-832d-ba87f2f40e8c/CC0FF0EB1DC3F5188AE6300FAEF32BF5BEEBA4BDD6E8E445A9184072096B713B/VC_redist.x64.exe", sha256: "cc0ff0eb1dc3f5188ae6300faef32bf5beeba4bdd6e8e445a9184072096b713b" }
};
const PG_BIN = /^(initdb|pg_ctl|postgres|psql|pg_dump|pg_dumpall|pg_restore|pg_isready|pg_controldata|pg_checksums|pg_resetwal|pg_upgrade|pg_basebackup|pg_verifybackup|vacuumdb|reindexdb)\.exe$|^(?!wx|testplug).*\.dll$/i;
/** Które pliki archiwum PostgreSQL trafiają do instalatora. */
export function wanted(path) {
  const p = path.replace(/^pgsql\//, "");
  if (p === path || p.endsWith("/")) return null;
  if (p === "server_license.txt" || p === "commandlinetools_3rd_party_licenses.txt") return p;
  if (p.startsWith("bin/")) return PG_BIN.test(p.slice(4)) ? p : null;
  if (p.startsWith("lib/")) return /^lib\/[^/]+\.dll$/.test(p) ? p : null;
  if (p.startsWith("share/")) return /^share\/(doc|locale\/(?!pl\/))/.test(p) ? null : p;
  return null;
}
function sha256(file) { const h = createHash("sha256"), fd = openSync(file, "r"), b = Buffer.allocUnsafe(1 << 20); try { for (let n; (n = readSync(fd, b, 0, b.length, null)) > 0;) h.update(b.subarray(0, n)); } finally { closeSync(fd); } return h.digest("hex"); }
function download(part) {
  const dir = process.env.RIW_DOWNLOADS || join(tmpdir(), "riw-skladniki"), file = join(dir, part.url.split("/").pop());
  mkdirSync(dir, { recursive: true });
  if (!existsSync(file) || sha256(file) !== part.sha256) {
    console.log("Pobieranie: " + part.url);
    const r = spawnSync("curl", ["-fsSL", "--retry", "3", "-o", file + ".part", part.url], { stdio: "inherit" });
    if (r.status !== 0) throw new Error("Pobieranie nieudane: " + part.url);
    renameSync(file + ".part", file);
  }
  const got = sha256(file);
  if (got !== part.sha256) { rmSync(file, { force: true }); throw new Error(`Suma SHA-256 nie zgadza się: ${part.url}\n  jest ${got}\n  ma być ${part.sha256}`); }
  return file;
}
/** Odczyt archiwum ZIP (katalog centralny; metody 0 i 8, bez ZIP64). */
export function* unzip(file) {
  const fd = openSync(file, "r"), read = (pos, len) => { const b = Buffer.alloc(len); let n = 0; while (n < len) { const k = readSync(fd, b, n, len - n, pos + n); if (!k) throw new Error("Archiwum ucięte: " + file); n += k; } return b; };
  try {
    const size = statSync(file).size, tail = read(Math.max(0, size - 65557), Math.min(size, 65557)), e = tail.lastIndexOf(Buffer.from([0x50, 0x4b, 5, 6]));
    if (e < 0) throw new Error("To nie jest archiwum ZIP: " + file);
    const cd = read(tail.readUInt32LE(e + 16), tail.readUInt32LE(e + 12));
    for (let p = 0; p < cd.length && cd.readUInt32LE(p) === 0x02014b50;) {
      const method = cd.readUInt16LE(p + 10), csize = cd.readUInt32LE(p + 20), nl = cd.readUInt16LE(p + 28), xl = cd.readUInt16LE(p + 30), cl = cd.readUInt16LE(p + 32), at = cd.readUInt32LE(p + 42);
      const name = cd.toString("utf8", p + 46, p + 46 + nl);
      yield { name, data() { const h = read(at, 30), raw = read(at + 30 + h.readUInt16LE(26) + h.readUInt16LE(28), csize); return method === 8 ? inflateRawSync(raw) : raw; } };
      p += 46 + nl + xl + cl;
    }
  } finally { closeSync(fd); }
}
function put(rel, data) {
  if (/(^|[\\/])\.\.([\\/]|$)/.test(rel)) throw new Error("Niedozwolona ścieżka w archiwum: " + rel);
  const f = join(OUT, rel); mkdirSync(dirname(f), { recursive: true }); writeFileSync(f, data);
}
if (process.argv[1] && process.argv[1].endsWith("fetch-runtime.mjs")) {
  const stamp = join(OUT, "SKLADNIKI.json"), want = JSON.stringify(PARTS, null, 1);
  if (!process.argv.includes("--force") && existsSync(stamp) && readFileSync(stamp, "utf8") === want) { console.log("Składniki instalatora: aktualne"); process.exit(0); }
  for (const x of ["node.exe", "LICENSE-node.txt", "pgsql", "VC_redist.x64.exe", "SKLADNIKI.json"]) rmSync(join(OUT, x), { recursive: true, force: true });
  let n = 0;
  for (const f of unzip(download(PARTS.node))) { if (/^[^/]+\/node\.exe$/.test(f.name)) { put("node.exe", f.data()); n++; } else if (/^[^/]+\/LICENSE$/.test(f.name)) { put("LICENSE-node.txt", f.data()); n++; } }
  if (n !== 2) throw new Error("Archiwum Node.js: brak node.exe albo LICENSE");
  n = 0;
  for (const f of unzip(download(PARTS.postgresql))) { const p = wanted(f.name); if (p) { put("pgsql/" + p, f.data()); n++; } }
  for (const x of ["bin/postgres.exe", "bin/initdb.exe", "bin/pg_ctl.exe", "lib/plpgsql.dll", "share/postgres.bki", "server_license.txt"]) if (!existsSync(join(OUT, "pgsql", x))) throw new Error("Archiwum PostgreSQL: brak " + x);
  put("VC_redist.x64.exe", readFileSync(download(PARTS.vcredist)));
  writeFileSync(stamp, want);
  console.log(`Node.js ${PARTS.node.version}, PostgreSQL ${PARTS.postgresql.version} (${n} plików), Visual C++ Runtime — sumy SHA-256 zgodne`);
}
