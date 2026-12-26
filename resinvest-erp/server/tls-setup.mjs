/* =========================================================================
   ResInvest ERP Serwer — włączenie HTTPS jednym poleceniem (bez OpenSSL i bez dostępu do Internetu).

   riw-server.mjs --tls-setup [nazwa lub IP …]  tworzy w <dane>\tls:
     urzad-ca.crt   certyfikat urzędu firmy — instalowany na komputerach pracowników (GPO albo ręcznie),
     urzad-ca.key   klucz urzędu (zostaje na serwerze),
     serwer.crt     certyfikat serwera + urzędu (PEM), serwer.key — klucz serwera,
   i zapisuje TLS_CERT / TLS_KEY w server.env. Ponowne polecenie odnawia certyfikat serwera tym samym urzędem
   (komputery pracowników nie wymagają zmian). Certyfikat urzędu ma ograniczenie nazw: podpisuje tylko wskazane
   nazwy i adresy, więc przejęcie jego klucza nie pozwala podszyć się pod inne strony.
   Firma z własnym urzędem certyfikacji: wystarczy wpisać TLS_CERT i TLS_KEY w server.env.
   ========================================================================= */
import { createHash, createPrivateKey, createPublicKey, generateKeyPairSync, randomBytes, sign, X509Certificate } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync, renameSync } from "node:fs";
import { hostname, networkInterfaces } from "node:os";
import { isIP } from "node:net";
import { join } from "node:path";
import { writeEnvKeys } from "./env-file.mjs";

/* ---- minimalny zapis ASN.1 DER ---- */
const tlv = (tag, ...parts) => {
  const b = Buffer.concat(parts.map(p => Buffer.isBuffer(p) ? p : Buffer.from(p)));
  const len = b.length < 128 ? [b.length] : (h => [0x80 | h.length, ...h])([...Buffer.from(b.length.toString(16).padStart(b.length.toString(16).length + b.length.toString(16).length % 2, "0"), "hex")]);
  return Buffer.concat([Buffer.from([tag, ...len]), b]);
};
const seq = (...p) => tlv(0x30, ...p), int = b => tlv(0x02, b[0] & 0x80 ? Buffer.concat([Buffer.from([0]), b]) : b), octet = b => tlv(0x04, b), bitstr = b => tlv(0x03, Buffer.from([0]), b);
const oid = s => { const [a, b, ...r] = s.split(".").map(Number), out = [a * 40 + b]; for (let n of r) { const x = [n & 127]; while ((n = Math.floor(n / 128)) > 0) x.unshift((n & 127) | 128); out.push(...x); } return tlv(0x06, Buffer.from(out)); };
const time = d => { const s = d.toISOString().replace(/[-:T]/g, "").slice(0, 14) + "Z"; return d.getUTCFullYear() < 2050 ? tlv(0x17, Buffer.from(s.slice(2))) : tlv(0x18, Buffer.from(s)); };
const name = cn => seq(tlv(0x31, seq(oid("2.5.4.10"), tlv(0x0c, Buffer.from("ResInvest ERP")))), tlv(0x31, seq(oid("2.5.4.3"), tlv(0x0c, Buffer.from(cn)))));
const ext = (id, critical, value) => seq(oid(id), ...(critical ? [tlv(0x01, Buffer.from([0xff]))] : []), octet(value));
const ip4 = h => Buffer.from(h.split(".").map(Number));
const ECDSA_SHA256 = seq(oid("1.2.840.10045.4.3.2"));
const pem = (label, der) => `-----BEGIN ${label}-----\n${der.toString("base64").replace(/(.{64})(?=.)/g, "$1\n")}\n-----END ${label}-----\n`;
const spkiOf = key => createPublicKey(key).export({ type: "spki", format: "der" });
const keyId = key => createHash("sha1").update(spkiOf(key)).digest();

function makeCert({ subject, issuer, publicKeyOf, signKey, days, exts }) {
  const serial = randomBytes(16); serial[0] = (serial[0] & 0x7f) | 0x01;
  const from = new Date(Date.now() - 3600000), to = new Date(from.getTime() + days * 86400000);
  const tbs = seq(tlv(0xa0, int(Buffer.from([2]))), int(serial), ECDSA_SHA256, name(issuer), seq(time(from), time(to)), name(subject), spkiOf(publicKeyOf),
    tlv(0xa3, seq(...exts, ext("2.5.29.14", false, octet(keyId(publicKeyOf))), ext("2.5.29.35", false, seq(tlv(0x80, keyId(signKey)))))));
  return pem("CERTIFICATE", seq(tbs, ECDSA_SHA256, bitstr(sign("sha256", tbs, signKey))));
}
const newKey = () => generateKeyPairSync("ec", { namedCurve: "prime256v1" }).privateKey;
const keyPem = k => k.export({ type: "pkcs8", format: "pem" });
const save = (file, text) => { writeFileSync(file + ".tmp", text, { mode: 0o600 }); renameSync(file + ".tmp", file); };

/** Nazwy i adresy, pod którymi pracownicy otwierają program (nazwa komputera, adresy IPv4, localhost + podane). */
export function serverNames(extra = []) {
  const h = hostname().toLowerCase().replace(/[^a-z0-9.-]/g, "");
  const ips = Object.values(networkInterfaces()).flat().filter(n => n && n.family === "IPv4" && !n.internal).map(n => n.address);
  const all = [...new Set([...extra.map(x => String(x).trim().toLowerCase()), h, "localhost", "127.0.0.1", ...ips].filter(Boolean))];
  const bad = all.filter(x => isIP(x) === 6 || (!isIP(x) && !/^(?=.{1,253}$)[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)*$/.test(x)));
  if (bad.length) throw new Error("Nieprawidłowa nazwa lub adres IPv4 serwera: " + bad.join(", "));
  return all;
}
export function tlsSetup(dataDir, extra = []) {
  const dir = join(dataDir, "tls"), f = n => join(dir, n), names = serverNames(extra);
  mkdirSync(dir, { recursive: true });
  let caKey, caPem, caCn, newCa = true;
  if (existsSync(f("urzad-ca.key")) && existsSync(f("urzad-ca.crt")) && existsSync(f("nazwy.json"))) {
    // ten sam urząd, gdy obejmuje wszystkie nazwy i jest ważny co najmniej tak długo, jak nowy certyfikat serwera
    const allowed = JSON.parse(readFileSync(f("nazwy.json"), "utf8")), cert = new X509Certificate(readFileSync(f("urzad-ca.crt")));
    if (names.every(n => allowed.names.includes(n)) && Date.parse(cert.validTo) > Date.now() + 830 * 86400000) {
      caKey = createPrivateKey(readFileSync(f("urzad-ca.key"))); caPem = readFileSync(f("urzad-ca.crt"), "utf8"); caCn = allowed.cn; newCa = false;
    }
  }
  if (newCa) {
    caKey = newKey(); caCn = `ResInvest ERP — urząd firmy (${hostname()})`;
    const permitted = names.map(n => seq(isIP(n) ? tlv(0x87, ip4(n), Buffer.from([255, 255, 255, 255])) : tlv(0x82, Buffer.from(n))));
    caPem = makeCert({ subject: caCn, issuer: caCn, publicKeyOf: caKey, signKey: caKey, days: 3650, exts: [
      ext("2.5.29.19", true, seq(tlv(0x01, Buffer.from([0xff])), int(Buffer.from([0])))), ext("2.5.29.15", true, tlv(0x03, Buffer.from([1, 0x06]))), ext("2.5.29.30", true, seq(tlv(0xa0, ...permitted)))] });
    save(f("urzad-ca.key"), keyPem(caKey)); save(f("urzad-ca.crt"), caPem); save(f("nazwy.json"), JSON.stringify({ cn: caCn, names }));
  }
  const key = newKey();
  const cert = makeCert({ subject: names[0], issuer: caCn, publicKeyOf: key, signKey: caKey, days: 820, exts: [
    ext("2.5.29.19", true, seq()), ext("2.5.29.15", true, tlv(0x03, Buffer.from([7, 0x80]))), ext("2.5.29.37", false, seq(oid("1.3.6.1.5.5.7.3.1"))),
    ext("2.5.29.17", false, seq(...names.map(n => isIP(n) ? tlv(0x87, ip4(n)) : tlv(0x82, Buffer.from(n)))))] });
  save(f("serwer.key"), keyPem(key)); save(f("serwer.crt"), cert + caPem);
  const envFile = writeEnvKeys(dataDir, { TLS_CERT: f("serwer.crt"), TLS_KEY: f("serwer.key") });
  return { dir, names, ca: f("urzad-ca.crt"), newCa, envFile, validTo: new X509Certificate(cert).validTo, fingerprint: new X509Certificate(caPem).fingerprint256 };
}
