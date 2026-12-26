/* =========================================================================
   ResInvest ERP Serwer — szyfrowanie plików kopii (druga kopia w folderze firmy).

   Włączane kluczem BACKUP_KEY w <dane>\server.env (polecenie: riw-server.mjs --backup-key). Kopia na dysku serwera
   pozostaje zwykłym plikiem .sqlite (chronią ją uprawnienia folderu danych); szyfrowany jest plik, który opuszcza serwer.

   Format pliku .enc:  "RIWENC1\n" (8 B) | sól (16 B) | IV (12 B) | szyfrogram AES-256-GCM | znacznik (16 B)
   Klucz AES = scrypt(BACKUP_KEY, sól). GCM wykrywa każdą zmianę pliku i błędny klucz — odszyfrowanie wtedy się nie udaje.
   ========================================================================= */
import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from "node:crypto";
import { openSync, readSync, closeSync, readFileSync, writeFileSync, renameSync, statSync, rmSync } from "node:fs";

const MAGIC = Buffer.from("RIWENC1\n");
export const ENC_OVERHEAD = MAGIC.length + 16 + 12 + 16;
export const ENC_EXT = ".enc";
const derived = new Map();          // klucz pochodny dla pary (klucz, sól) — jedno wyliczenie scrypt na serię plików
function keyFor(secret, salt) {
  const id = salt.toString("hex") + ":" + secret;
  if (!derived.has(id)) { if (derived.size > 8) derived.clear(); derived.set(id, scryptSync(secret, salt, 32, { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 })); }
  return derived.get(id);
}
let runSalt = null;                 // jedna sól na uruchomienie serwera; IV losowy dla każdego pliku

export function newBackupKey() { return "RIWK-" + randomBytes(32).toString("base64url"); }
export function isEncrypted(file) {
  if (statSync(file).size < ENC_OVERHEAD) return false;
  const fd = openSync(file, "r"), b = Buffer.alloc(MAGIC.length);
  try { readSync(fd, b, 0, b.length, 0); } finally { closeSync(fd); }
  return b.equals(MAGIC);
}
/** Zapis pod nazwą tymczasową i zmiana nazwy — plik docelowy nigdy nie jest „w połowie”. */
function writeAtomic(target, parts) {
  const tmp = `${target}.tmp-${randomBytes(4).toString("hex")}`;
  try { writeFileSync(tmp, Buffer.concat(parts), { flush: true }); renameSync(tmp, target); }
  catch (e) { rmSync(tmp, { force: true }); throw e; }
}
export function encryptFile(src, target, secret) {
  runSalt = runSalt || randomBytes(16);
  const iv = randomBytes(12), c = createCipheriv("aes-256-gcm", keyFor(secret, runSalt), iv);
  c.setAAD(MAGIC);
  const body = Buffer.concat([c.update(readFileSync(src)), c.final()]);
  writeAtomic(target, [MAGIC, runSalt, iv, body, c.getAuthTag()]);
}
export function decryptFile(src, target, secret) {
  if (!isEncrypted(src)) throw new Error("Plik nie jest zaszyfrowaną kopią ResInvest ERP");
  if (!secret) throw new Error("Kopia jest zaszyfrowana — podaj klucz BACKUP_KEY (server.env)");
  const b = readFileSync(src), m = MAGIC.length, salt = b.subarray(m, m + 16), iv = b.subarray(m + 16, m + 28);
  const d = createDecipheriv("aes-256-gcm", keyFor(secret, salt), iv, { authTagLength: 16 });
  d.setAAD(MAGIC); d.setAuthTag(b.subarray(b.length - 16));
  let out;
  try { out = Buffer.concat([d.update(b.subarray(m + 28, b.length - 16)), d.final()]); }
  catch (e) { throw new Error("Nie można odszyfrować kopii: błędny klucz BACKUP_KEY albo plik został zmieniony lub uszkodzony"); }
  writeAtomic(target, [out]);
}
