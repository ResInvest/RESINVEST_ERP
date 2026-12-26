/* =========================================================================
   ResInvest ERP Serwer — kody jednorazowe TOTP (RFC 6238: SHA-1, 6 cyfr, okres 30 s) do logowania dwuetapowego.
   Zgodne z aplikacjami Microsoft Authenticator, Google Authenticator, Aegis i menedżerami haseł.
   ========================================================================= */
import { createHmac, createHash, randomBytes, timingSafeEqual } from "node:crypto";

const ALPHA = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
export const STEP_SECONDS = 30;
export function base32(buf) {
  let bits = 0, v = 0, out = "";
  for (const b of buf) { v = (v << 8) | b; bits += 8; while (bits >= 5) { out += ALPHA[(v >>> (bits - 5)) & 31]; bits -= 5; } v &= (1 << bits) - 1; }
  return bits ? out + ALPHA[(v << (5 - bits)) & 31] : out;
}
export function fromBase32(s) {
  let bits = 0, v = 0; const out = [];
  for (const ch of String(s).toUpperCase().replace(/[\s=-]/g, "")) {
    const i = ALPHA.indexOf(ch); if (i < 0) throw new Error("Nieprawidłowy klucz");
    v = (v << 5) | i; bits += 5; if (bits >= 8) { out.push((v >>> (bits - 8)) & 255); bits -= 8; } v &= (1 << bits) - 1;
  }
  return Buffer.from(out);
}
export const newSecret = () => base32(randomBytes(20));
export function codeAt(secret, step) {
  const msg = Buffer.alloc(8); msg.writeBigUInt64BE(BigInt(step));
  const h = createHmac("sha1", fromBase32(secret)).update(msg).digest(), o = h[19] & 15;
  return String((h.readUInt32BE(o) & 0x7fffffff) % 1000000).padStart(6, "0");
}
/**
 * Sprawdzenie kodu: bieżący okres ±1 (rozjazd zegara telefonu do 30 s). `lastStep` — ostatnio użyty okres:
 * ten sam kod nie zadziała drugi raz (podejrzany kod jest bezużyteczny). Zwraca numer okresu albo null.
 */
export function verifyCode(secret, code, lastStep = -1, now = Date.now()) {
  const c = String(code == null ? "" : code).replace(/\s/g, "");
  if (!/^\d{6}$/.test(c)) return null;
  const cur = Math.floor(now / 1000 / STEP_SECONDS);
  for (const step of [cur, cur - 1, cur + 1]) if (step > lastStep && timingSafeEqual(Buffer.from(codeAt(secret, step)), Buffer.from(c))) return step;
  return null;
}
export const otpUri = (secret, login, issuer = "ResInvest ERP") => `otpauth://totp/${encodeURIComponent(issuer)}:${encodeURIComponent(login)}?secret=${secret}&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=6&period=${STEP_SECONDS}`;

/** Kody zapasowe (utrata telefonu): 8 jednorazowych kodów po 50 bitów; w bazie tylko skróty. */
export const newRecoveryCodes = () => Array.from({ length: 8 }, () => base32(randomBytes(7)).slice(0, 10).replace(/^(.{5})/, "$1-"));
export const recoveryHash = code => createHash("sha256").update("riw-recovery:" + String(code).toUpperCase().replace(/[^A-Z2-7]/g, "")).digest("hex");
