/* =========================================================================
   ResInvest ERP Serwer 3.18 — trasy HTTP modułu Wagi i kwity wagowe

   Bez sesji (urządzenia; token SCALE_TOKEN / ANPR_TOKEN z server.env, porównanie w stałym czasie):
     POST /api/scale/reading?token=…&scaleId=S1   odczyt od łącznika przy wadze (tools/scale-bridge.mjs): telegram albo { kg, stable }
     POST /api/scale/anpr?token=…                 zdarzenie kamery numerów rejestracyjnych (XML / JSON / tekst)
   Z sesją (uprawnienie „weigh.run”):
     GET  /api/scale/live?scaleId=S1              bieżąca masa, spoczynek, połączenie, ostatni odczytany numer, kamery
     GET  /api/scale/camera?cam=plate|top         podgląd z kamery (JPEG przez serwer — hasło kamery nie trafia do przeglądarki)
     POST /api/scale/capture                      ważenie: masa z miernika (albo wpis ręczny z powodem) + zdjęcia z kamer → kwit
     GET  /api/scale/image?id=…&key=…             zdjęcie zapisane przy ważeniu
     GET  /api/scale/diag                         ostatnie telegramy miernika i ustawienia łącznika (uprawnienie „weigh.manual”)
   ========================================================================= */
import { createHash, timingSafeEqual } from "node:crypto";
import { statSync, createReadStream, unlinkSync, mkdirSync, copyFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { createScaleConnector, scaleConfig } from "./connector.mjs";
import { cameraConfig, snapshot, parseAnpr } from "./camera.mjs";

const PLATE_TTL_MS = 120000;

export function createScaleRoutes({ store, R, cfg, env, log, json, readRaw, readBody, broadcast, statePayload, sinceOf, metaOf, SEC_HEADERS }) {
  const W = R.Weigh;
  const base = scaleConfig(env);
  const cams = cameraConfig(env);
  const parse = text => W.parseReading(text, { format: base.format, regex: base.regex });
  const conns = new Map();
  const connOf = (id, create) => {
    const k = String(id || base.scaleId).toUpperCase();
    if (!conns.has(k) && create) conns.set(k, createScaleConnector({ env: Object.assign({}, env, { SCALE_ID: k, SCALE_MODE: k === base.scaleId ? env.SCALE_MODE : "bridge" }), log, parse }).start());
    return conns.get(k) || null;
  };
  if (base.mode !== "off") connOf(base.scaleId, true);
  let lastPlate = null;
  const camCache = {};
  const tokenOk = (given, want) => {
    if (!want || !given) return false;
    const a = createHash("sha256").update(String(given)).digest(), b = createHash("sha256").update(String(want)).digest();
    return timingSafeEqual(a, b);
  };
  const deny = (req, res, msg) => json(req, res, 403, { ok: false, code: "FORBIDDEN", error: msg || "Nie masz uprawnień do wykonania tej operacji." });
  const copyBackup = rel => { for (const d of (cfg.backup && cfg.backup.copyTo) || []) { try { const dst = join(d, "skany", rel); mkdirSync(dirname(dst), { recursive: true }); copyFileSync(store.scanPath(rel), dst); } catch (e) { log("WARN", `Kopia zdjęcia z wagi ${rel}: ${e.message}`); } } };
  const plateNow = () => lastPlate && Date.now() - Date.parse(lastPlate.at) <= PLATE_TTL_MS ? lastPlate : null;

  /** Trasy urządzeń — przed kontrolą nagłówka aplikacji i sesji (kamera / łącznik nie wysyłają nagłówków przeglądarki). */
  async function device(req, res, path, method, url) {
    if (path === "/api/scale/reading" && method === "POST") {
      if (!tokenOk(url.searchParams.get("token") || req.headers["x-scale-token"], base.token)) { req.resume(); return json(req, res, base.token ? 403 : 404, { ok: false, error: base.token ? "Nieprawidłowy token łącznika" : "Łącznik wagi nie jest włączony (SCALE_TOKEN)" }), true; }
      let buf; try { buf = await readRaw(req, 64 * 1024); } catch (e) { return json(req, res, 413, { ok: false, error: "Za duży telegram" }), true; }
      const text = buf.toString("latin1");
      let body = null; try { body = /^\s*\{/.test(text) ? JSON.parse(text) : null; } catch (e) { body = null; }
      const conn = connOf(url.searchParams.get("scaleId") || (body && body.scaleId), true);
      let r;
      if (body && typeof body.raw === "string") r = conn.remote(body.raw);
      else if (body && Number.isFinite(Number(body.kg))) r = conn.remote({ kg: Number(body.kg), stable: !!body.stable, unit: "kg", kind: body.kind || "line", ticketNo: String(body.ticketNo || ""), alibi: String(body.alibi || "") });
      else if (body && body.ping) { conn.remote({ ping: true }); r = null; }
      else r = conn.remote(text);
      return json(req, res, 200, { ok: true, reading: r || null }), true;
    }
    if (path === "/api/scale/anpr" && method === "POST") {
      const want = String(env.ANPR_TOKEN || base.token || "");
      if (!tokenOk(url.searchParams.get("token") || req.headers["x-scale-token"], want)) { req.resume(); return json(req, res, want ? 403 : 404, { ok: false, error: want ? "Nieprawidłowy token kamery" : "Odbiór zdarzeń kamery nie jest włączony (ANPR_TOKEN)" }), true; }
      let buf; try { buf = await readRaw(req, 4 * 1024 * 1024); } catch (e) { return json(req, res, 413, { ok: false, error: "Za duże zdarzenie" }), true; }
      const p = parseAnpr(buf.toString("utf8").slice(0, 200000), req.headers["content-type"]);
      if (p) { lastPlate = Object.assign(p, { at: new Date().toISOString(), cam: String(url.searchParams.get("cam") || "plate").slice(0, 20) }); log("INFO", `[waga] kamera: numer ${p.plate}`); }
      return json(req, res, 200, { ok: true, plate: p ? p.plate : null }), true;
    }
    return false;
  }

  async function handle(req, res, path, method, url, user) {
    if (!path.startsWith("/api/scale/")) return false;
    R.applyRoles(store.state);
    if (!R.can(user, "weigh.run")) { req.resume(); return deny(req, res), true; }
    if (path === "/api/scale/live" && method === "GET") {
      const conn = connOf(url.searchParams.get("scaleId"), false);
      return json(req, res, 200, { ok: true, live: conn ? conn.live() : { mode: "off", connected: false, reading: null }, plate: plateNow(), cams: { plate: !!cams.plate, top: !!cams.top } }), true;
    }
    if (path === "/api/scale/camera" && method === "GET") {
      const cam = String(url.searchParams.get("cam") || "");
      if (!cams[cam]) return json(req, res, 404, { ok: false, error: "Kamera nie jest skonfigurowana" }), true;
      // jedno zdjęcie na ~1 s dla wszystkich podglądów (kamera nie jest obciążana przez wiele stanowisk)
      let c = camCache[cam];
      if (!c || !c.shot || Date.now() - c.t > 900) {
        if (!c || !c.pending) camCache[cam] = c = Object.assign({}, c, { pending: snapshot(cams[cam], 4000) });
        const got = await c.pending;
        camCache[cam] = c = { t: Date.now(), shot: got };
      }
      const shot = c.shot;
      if (!shot.ok) return json(req, res, 502, { ok: false, error: shot.error }), true;
      res.writeHead(200, Object.assign({}, SEC_HEADERS, { "Content-Type": shot.type, "Content-Length": shot.body.length, "Cache-Control": "no-store" }));
      res.end(shot.body);
      return true;
    }
    if (path === "/api/scale/diag" && method === "GET") {
      if (!R.can(user, "weigh.manual")) return deny(req, res), true;
      const conn = connOf(url.searchParams.get("scaleId"), false), c = conn ? conn.config : base;
      return json(req, res, 200, { ok: true, config: { mode: c.mode, scaleId: c.scaleId, host: c.host, port: c.port, serial: c.serial, baud: c.baud, parity: c.parity, dataBits: c.dataBits, stopBits: c.stopBits, format: c.format, regex: c.regex, poll: !!c.poll, maxAgeMs: c.maxAgeMs, device: c.device, token: !!c.token, anprToken: !!(env.ANPR_TOKEN || c.token) },
        live: conn ? conn.live() : null, raw: conn ? conn.raw() : [], cams: Object.fromEntries(Object.entries(cams).map(([k, v]) => [k, { url: v.url.replace(/\/\/[^@/]*@/, "//***@"), user: !!v.user }])), plate: lastPlate }), true;
    }
    if (path === "/api/scale/image" && method === "GET") {
      const w = R.byId(store.state.weighings || [], String(url.searchParams.get("id") || "")), key = String(url.searchParams.get("key") || "");
      const img = w && [w.w1, w.w2].filter(Boolean).flatMap(x => x.images || []).find(i => i.key === key);
      if (!w || !img) return json(req, res, 404, { ok: false, error: "Nie znaleziono zdjęcia" }), true;
      if (!R.canAccessWh(user, w.whId)) return deny(req, res, "Brak dostępu do magazynu kwitu"), true;
      const p = store.scanPath(img.key);
      let st = null; try { st = p && statSync(p); } catch (e) { /* brak pliku */ }
      if (!st) return json(req, res, 404, { ok: false, error: "Plik zdjęcia nie istnieje w folderze serwera (sprawdź kopię w backups\\skany)" }), true;
      res.writeHead(200, Object.assign({}, SEC_HEADERS, { "Content-Type": /\.png$/i.test(img.key) ? "image/png" : "image/jpeg", "Content-Length": st.size, "Cache-Control": "private, max-age=86400" }));
      createReadStream(p).pipe(res);
      return true;
    }
    if (path === "/api/scale/capture" && method === "POST") {
      const b = await readBody(req, 64 * 1024).catch(() => null);
      if (!b || !["first", "second"].includes(b.op)) return json(req, res, 400, { ok: false, error: "Nieprawidłowe żądanie ważenia" }), true;
      const args = Object.assign({}, b.args || {});
      delete args.images; delete args.plateRead; delete args.reading;
      const st = store.state, open = b.op === "second" ? R.byId(st.weighings || [], String(args.id || "")) : null;
      const scaleId = String((open && open.scaleId) || args.scaleId || base.scaleId).toUpperCase();
      if (b.manual) {
        args.reading = { src: "manual", kg: b.manual.kg, reason: String(b.manual.reason || "").slice(0, 300) };
      } else {
        const conn = connOf(scaleId, false), l = conn && conn.live();
        if (!l || !l.reading) return json(req, res, 200, { ok: true, res: { ok: false, error: l && !l.connected ? `Brak połączenia z miernikiem wagi${l.error ? ` (${l.error})` : ""} — sprawdź połączenie albo wpisz masę ręcznie` : "Brak odczytu z wagi — połącz miernik (server.env: SCALE_MODE) albo wpisz masę ręcznie" }, today: store.today() }), true;
        const r = l.reading;
        args.reading = { src: r.src, kg: r.kg, stable: r.stable, at: r.at, ticketNo: r.ticketNo, alibi: r.alibi, device: r.device, maxAgeMs: l.maxAgeMs };
      }
      const pl = plateNow();
      if (pl) args.plateRead = { plate: pl.plate, confidence: pl.confidence, at: pl.at };
      // zdjęcia z kamer w chwili ważenia (bez czekania dłużej niż 4 s; brak kamery nie blokuje ważenia)
      const tag = W.plateKey(args.plate || (open && open.plate) || "POJAZD").slice(0, 12) || "POJAZD", stamp = new Date().toISOString().replace(/\D/g, "").slice(0, 14);
      const saved = [];
      const shots = await Promise.all(Object.keys(cams).map(async cam => ({ cam, shot: await snapshot(cams[cam], 4000) })));
      for (const { cam, shot } of shots) {
        if (!shot.ok) { log("WARN", `[waga] zdjęcie z kamery ${cam}: ${shot.error}`); continue; }
        const rel = `${R.scanFolder(store.today())}/WAGA_${tag}_${stamp}_${b.op === "first" ? "1" : "2"}_${cam}.${shot.type === "image/png" ? "png" : "jpg"}`;
        try { await store.saveScan(rel, shot.body); saved.push({ cam, key: rel, at: new Date().toISOString() }); }
        catch (e) { log("ERROR", `[waga] zapis zdjęcia ${rel}: ${e.message}`); }
      }
      if (saved.length) args.images = saved;
      const r = store.execute(user.id, b.op === "first" ? "weigh.first" : "weigh.second", Object.assign({ source: "Waga" }, args), "pl", metaOf(req));
      const changed = !!r.__changed; delete r.__changed; delete r.before;
      if (!r.ok) { for (const s of saved) { try { unlinkSync(store.scanPath(s.key)); } catch (e) { /* plik zostaje */ } } }
      else {
        if (changed) broadcast(store.state.rev, user.id);
        if (saved.length && (cfg.backup.copyTo || []).length) setImmediate(() => saved.forEach(s => copyBackup(s.key)));
        if (pl && W.plateKey(pl.plate) === W.plateKey(args.plate || (open && open.plate))) lastPlate = null;   // numer wykorzystany
      }
      return json(req, res, r.code === "FORBIDDEN" ? 403 : 200, Object.assign({ ok: true, res: r }, changed ? statePayload(user.id, sinceOf(b.haveRev)) : { today: store.today() })), true;
    }
    return json(req, res, 404, { ok: false, error: "Nieznana trasa wagi" }), true;
  }

  return { device, handle, stop() { for (const c of conns.values()) c.stop(); }, connectors: conns, setPlate: p => { lastPlate = p; } };
}
