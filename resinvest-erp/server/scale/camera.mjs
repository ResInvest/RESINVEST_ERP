/* =========================================================================
   ResInvest ERP Serwer 3.18 — kamery przy wadze

   * kamera numerów rejestracyjnych (ANPR / LPR) — CAMERA_PLATE_URL: adres zdjęcia JPEG (np. ISAPI …/picture, CGI snapshot),
     odczyt numeru: kamera wysyła zdarzenie na /api/scale/anpr?token=… (XML / JSON / tekst — pole licensePlate,
     plateNumber, PlateNumber, plate) albo przysyła je program łącznika,
   * kamera ładunku (widok z góry na naczepę) — CAMERA_TOP_URL.
   Logowanie do kamer: CAMERA_PLATE_USER / CAMERA_PLATE_PASS, CAMERA_TOP_USER / CAMERA_TOP_PASS — wyłącznie w server.env
   (uwierzytelnianie Basic albo Digest; hasła nie trafiają do przeglądarki ani do bazy).
   Zdjęcie z chwili ważenia zapisuje serwer w folderze skanów (SKANY <MIESIĄC> <ROK>/WAGA_…) i dołącza do kwitu.
   ========================================================================= */
import http from "node:http";
import https from "node:https";
import { createHash, randomBytes } from "node:crypto";

export const CAMS = { plate: "PLATE", top: "TOP" };
const MAX_IMG = 6 * 1024 * 1024;

export function cameraConfig(env) {
  const e = env || {}, out = {};
  for (const [cam, k] of Object.entries(CAMS)) {
    const url = String(e[`CAMERA_${k}_URL`] || "").trim();
    if (!/^https?:\/\/[^\s]+$/i.test(url)) continue;
    out[cam] = { url, user: String(e[`CAMERA_${k}_USER`] || ""), pass: String(e[`CAMERA_${k}_PASS`] || ""), insecure: /^(1|true|tak)$/i.test(String(e[`CAMERA_${k}_TLS_INSECURE`] || "")) };
  }
  return out;
}

function get(url, headers, insecure, timeoutMs) {
  return new Promise((resolve, reject) => {
    const u = new URL(url), mod = u.protocol === "https:" ? https : http;
    const req = mod.request(u, { method: "GET", headers, timeout: timeoutMs, rejectUnauthorized: !insecure }, res => {
      const chunks = []; let n = 0;
      res.on("data", c => { n += c.length; if (n > MAX_IMG) { req.destroy(new Error("obraz za duży")); return; } chunks.push(c); });
      res.on("end", () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) }));
      res.on("error", reject);
    });
    req.on("timeout", () => req.destroy(new Error("brak odpowiedzi kamery")));
    req.on("error", reject);
    req.end();
  });
}
const md5 = s => createHash("md5").update(s).digest("hex");
/** Nagłówek Digest (RFC 2617, qop=auth) dla odpowiedzi 401 kamery. */
export function digestHeader(www, method, uri, user, pass, cnonce, nc) {
  const p = {};
  String(www).replace(/^Digest\s+/i, "").replace(/(\w+)=(?:"([^"]*)"|([^,\s]*))/g, (m, k, a, b) => { p[k.toLowerCase()] = a !== undefined ? a : b; return ""; });
  const ha1 = md5(`${user}:${p.realm}:${pass}`), ha2 = md5(`${method}:${uri}`), qop = p.qop ? String(p.qop).split(",").map(x => x.trim()).find(x => x === "auth") : "";
  const ncs = String(nc || 1).padStart(8, "0"), cn = cnonce || randomBytes(8).toString("hex");
  const resp = qop ? md5(`${ha1}:${p.nonce}:${ncs}:${cn}:${qop}:${ha2}`) : md5(`${ha1}:${p.nonce}:${ha2}`);
  return `Digest username="${user}", realm="${p.realm}", nonce="${p.nonce}", uri="${uri}", response="${resp}"` + (qop ? `, qop=${qop}, nc=${ncs}, cnonce="${cn}"` : "") + (p.opaque ? `, opaque="${p.opaque}"` : "") + (p.algorithm ? `, algorithm=${p.algorithm}` : "");
}
const isImage = b => b && b.length > 4 && ((b[0] === 0xff && b[1] === 0xd8) || (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47));

/** Zdjęcie z kamery: { ok, body (JPEG/PNG), type } albo { ok:false, error }. */
export async function snapshot(cam, timeoutMs) {
  if (!cam) return { ok: false, error: "kamera nie jest skonfigurowana" };
  const to = timeoutMs || 4000;
  try {
    const u = new URL(cam.url), uri = u.pathname + u.search;
    const base = { "User-Agent": "ResInvestERP-Scale/1", Accept: "image/jpeg,image/*" };
    let r = await get(cam.url, cam.user ? Object.assign({ Authorization: "Basic " + Buffer.from(`${cam.user}:${cam.pass}`).toString("base64") }, base) : base, cam.insecure, to);
    const www = r.headers["www-authenticate"];
    if (r.status === 401 && cam.user && www && /digest/i.test(String(www))) {
      const w = Array.isArray(www) ? www.find(x => /digest/i.test(x)) : www;
      r = await get(cam.url, Object.assign({ Authorization: digestHeader(w, "GET", uri, cam.user, cam.pass) }, base), cam.insecure, to);
    }
    if (r.status === 401 || r.status === 403) return { ok: false, error: "kamera odrzuciła logowanie (sprawdź użytkownika i hasło w server.env)" };
    if (r.status !== 200) return { ok: false, error: `kamera odpowiedziała kodem ${r.status}` };
    if (!isImage(r.body)) return { ok: false, error: "kamera nie zwróciła obrazu JPEG / PNG (sprawdź adres zdjęcia)" };
    return { ok: true, body: r.body, type: r.body[0] === 0xff ? "image/jpeg" : "image/png" };
  } catch (e) { return { ok: false, error: e.message }; }
}

/** Numer rejestracyjny ze zdarzenia kamery ANPR (XML / JSON / tekst). */
export function parseAnpr(body, contentType) {
  const s = Buffer.isBuffer(body) ? body.toString("utf8") : String(body || "");
  if (!s.trim()) return null;
  const clean = v => String(v || "").toUpperCase().replace(/[^A-Z0-9 -]/g, "").replace(/\s+/g, " ").trim();
  const ok = v => { const k = clean(v).replace(/[^A-Z0-9]/g, ""); return k.length >= 4 && k.length <= 12 && /\d/.test(k) ? clean(v) : null; };
  let plate = null, conf = null;
  if (/json/i.test(contentType || "") || /^\s*[{[]/.test(s)) {
    try {
      const walk = o => { if (!o || typeof o !== "object" || (plate && conf !== null)) return; for (const [k, v] of Object.entries(o)) { if (plate && conf !== null) return; if (!plate && /^(licen[cs]eplate|platenumber|plate|plateno|platetext|number)$/i.test(k) && typeof v === "string" && ok(v)) plate = ok(v); else if (/^(confidence|conf|reliability)$/i.test(k) && conf === null && Number.isFinite(Number(v))) conf = Number(v); else if (typeof v === "object") walk(v); } };
      walk(JSON.parse(s));
    } catch (e) { /* nie JSON — dalej jak tekst */ }
  }
  if (!plate) { const m = /<(licensePlate|plateNumber|PlateNumber|plate|PlateText)>\s*([^<]{3,20})\s*</i.exec(s); if (m) plate = ok(m[2]); }
  if (conf === null) { const m = /<(confidenceLevel|confidence|Reliability)>\s*([\d.]+)\s*</i.exec(s); if (m) conf = Number(m[2]); }
  if (!plate) { const m = /(?:plate|tablica|numer)\s*[=:]\s*"?([A-Z0-9 -]{4,14})"?/i.exec(s); if (m) plate = ok(m[1]); }
  if (!plate && s.length <= 20) plate = ok(s);
  return plate ? { plate, confidence: conf } : null;
}
