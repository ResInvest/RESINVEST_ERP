/* Testy serwera — Wagi i kwity wagowe (3.18):  node --test tests/weigh-server318.test.mjs
   * podział strumienia miernika na telegramy (kwit RHEWA w kawałkach, STX/ETX, telegram ciągły), spoczynek wagi,
   * kamery: logowanie Digest (RFC 2617) i Basic, zdarzenie kamery numerów (XML / JSON),
   * serwer z atrapą miernika (TCP) i atrapami kamer: masa na żywo, ważenie z serwera (zdjęcia z kamer w folderze skanów,
     odczytany numer), blokada ważenia z polecenia przeglądarki, łącznik przy wadze z tokenem, diagnostyka bez haseł,
     kwity w wierszach bazy i po ponownym uruchomieniu. Bez prawdziwych urządzeń. */
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { createServer as netServer } from "node:net";
import { createServer as httpServer } from "node:http";
import { createHash } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { createFramer, createStability, decodeBytes } from "../server/scale/rhewa.mjs";
import { digestHeader, parseAnpr, cameraConfig, snapshot } from "../server/scale/camera.mjs";
import { scaleConfig, createScaleConnector } from "../server/scale/connector.mjs";
import { R } from "../server/core.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const TMP = mkdtempSync(join(tmpdir(), "riw-weigh-"));
after(() => rmSync(TMP, { recursive: true, force: true }));
const freePort = () => new Promise(res => { const s = netServer(); s.listen(0, "127.0.0.1", () => { const p = s.address().port; s.close(() => res(p)); }); });
const sleep = ms => new Promise(r => setTimeout(r, ms));
const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(200, 7), Buffer.from([0xff, 0xd9])]);
const md5 = s => createHash("md5").update(s).digest("hex");

/** Atrapa kamery: Digest (realm „cam”) albo Basic; zlicza zapytania. */
function mockCamera(kind, user, pass) {
  const st = { hits: 0, ok: 0 };
  const srv = httpServer((req, res) => {
    st.hits += 1;
    const a = String(req.headers.authorization || "");
    if (kind === "basic") {
      if (a === "Basic " + Buffer.from(`${user}:${pass}`).toString("base64")) { st.ok += 1; res.writeHead(200, { "Content-Type": "image/jpeg" }); return res.end(JPEG); }
      res.writeHead(401, { "WWW-Authenticate": 'Basic realm="cam"' }); return res.end();
    }
    const p = {}; a.replace(/(\w+)=(?:"([^"]*)"|([^,\s]*))/g, (m, k, x, y) => { p[k] = x !== undefined ? x : y; return ""; });
    if (/^Digest /.test(a) && p.username === user) {
      const expect = md5(`${md5(`${user}:cam:${pass}`)}:${p.nonce}:${p.nc}:${p.cnonce}:auth:${md5(`GET:${p.uri}`)}`);
      if (p.response === expect && p.uri === req.url) { st.ok += 1; res.writeHead(200, { "Content-Type": "image/jpeg" }); return res.end(JPEG); }
    }
    res.writeHead(401, { "WWW-Authenticate": 'Digest realm="cam", nonce="n0nc3", qop="auth", opaque="op"' }); res.end();
  });
  return new Promise(r => srv.listen(0, "127.0.0.1", () => r({ srv, st, url: `http://127.0.0.1:${srv.address().port}/ISAPI/Streaming/channels/101/picture?snapShotImageType=JPEG` })));
}
/** Atrapa miernika (karta Ethernet): co 150 ms telegram ciągły z bieżącą masą. */
function mockScale() {
  const st = { kg: 39840, flag: "ST", socks: new Set() };
  const srv = netServer(sock => { st.socks.add(sock); sock.on("close", () => st.socks.delete(sock)); sock.on("error", () => {}); });
  const timer = setInterval(() => { for (const s of st.socks) s.write(`\u0002${st.flag},GS,+${String(st.kg).padStart(7)} kg\u0003\r\n`); }, 150);
  return new Promise(r => srv.listen(0, "127.0.0.1", () => r({ srv, st, port: srv.address().port, stop: () => { clearInterval(timer); for (const s of st.socks) s.destroy(); srv.close(); } })));
}

test("framer: kwit RHEWA w kawałkach, STX/ETX, telegram ciągły, przerwa w transmisji", async () => {
  const out = [];
  const f = createFramer(x => out.push(x), { gapMs: 50 });
  f.push("Nr. 1110 15.03.2018 14:18\r\nBru"); f.push("tto   39840 kg\r\nTara 15220 kg\r\nE Ne"); f.push("tto 24620 kg\r\n");
  assert.equal(out.length, 1);
  const r = R.Weigh.parseReading(out[0]);
  assert.deepEqual([r.ticketNo, r.gross, r.tare, r.net], ["1110", 39840, 15220, 24620]);
  f.push("\u0002ST,GS,+  12340 kg\u0003\u0002US,GS,+  12380 kg\u0003");
  assert.deepEqual(out.slice(1), ["ST,GS,+  12340 kg", "US,GS,+  12380 kg"]);
  f.push("Nr. 7 04.12.2026 08:00\r\nBrutto 41260 kg");
  await sleep(120);
  assert.equal(R.Weigh.parseReading(out[out.length - 1]).gross, 41260, "kwit bez wiersza Netto domyka przerwa w transmisji");
  assert.deepEqual([...decodeBytes("hex:05 1B")], [5, 27]); assert.equal(decodeBytes("\\x05\\r\\n").toString("latin1"), "\u0005\r\n");
  const judge = createStability({ stableMs: 1000, division: 20 });
  assert.equal(judge({ kg: 1000, stable: true, kind: "line" }, 0).stable, false);
  assert.equal(judge({ kg: 1010, stable: true, kind: "line" }, 1200).stable, true, "w granicach działki");
  assert.equal(judge({ kg: 1100, stable: true, kind: "line" }, 1300).stable, false, "zmiana masy zeruje czas spoczynku");
  assert.equal(judge({ kg: 5000, stable: true, kind: "ticket" }, 1301).stable, true, "kwit miernika — zawsze w spoczynku");
  const c = scaleConfig({ SCALE_MODE: "serial", SCALE_SERIAL: "COM3", SCALE_PARITY: "even", SCALE_DATA_BITS: "7", SCALE_FORMAT: "ticket" });
  assert.deepEqual([c.mode, c.baud, c.parity, c.dataBits, c.stopBits, c.maxAgeMs], ["serial", 9600, "e", 7, 1, 120000]);
  assert.equal(scaleConfig({ SCALE_MODE: "x" }).mode, "off");
});

test("kamery: Digest i Basic, złe hasło, zdarzenie ANPR (XML, JSON, tekst)", async () => {
  const d = await mockCamera("digest", "admin", "Haslo-Kamery-1"), b = await mockCamera("basic", "op", "Haslo-2");
  try {
    const cams = cameraConfig({ CAMERA_PLATE_URL: d.url, CAMERA_PLATE_USER: "admin", CAMERA_PLATE_PASS: "Haslo-Kamery-1", CAMERA_TOP_URL: b.url, CAMERA_TOP_USER: "op", CAMERA_TOP_PASS: "Haslo-2" });
    const s1 = await snapshot(cams.plate), s2 = await snapshot(cams.top);
    assert.equal(s1.ok, true, s1.error); assert.equal(s1.type, "image/jpeg"); assert.equal(s2.ok, true, s2.error);
    const bad = await snapshot(Object.assign({}, cams.plate, { pass: "zle" }));
    assert.equal(bad.ok, false); assert.match(bad.error, /logowanie/);
    assert.match(digestHeader('Digest realm="r", nonce="n", qop="auth"', "GET", "/x", "u", "p", "c", 1), /response="[0-9a-f]{32}", qop=auth, nc=00000001, cnonce="c"/);
    assert.equal(cameraConfig({ CAMERA_PLATE_URL: "javascript:alert(1)" }).plate, undefined);
  } finally { d.srv.close(); b.srv.close(); }
  assert.deepEqual(parseAnpr(`<EventNotificationAlert><ANPR><licensePlate>SZA7K901</licensePlate><confidenceLevel>97</confidenceLevel></ANPR></EventNotificationAlert>`, "application/xml"), { plate: "SZA7K901", confidence: 97 });
  assert.deepEqual(parseAnpr(JSON.stringify({ Events: [{ Data: { Object: { PlateNumber: "ESI 18734" }, Confidence: 88 } }] }), "application/json"), { plate: "ESI 18734", confidence: 88 });
  assert.equal(parseAnpr("plate=SK 12345").plate, "SK 12345");
  assert.equal(parseAnpr("<licensePlate>unknown</licensePlate>"), null, "numer bez cyfr odrzucony");
  assert.equal(parseAnpr(""), null);
});

test("łącznik TCP: połączenie z atrapą miernika, odczyt i spoczynek, ponowne połączenie", async () => {
  const sc = await mockScale();
  const conn = createScaleConnector({ env: { SCALE_MODE: "tcp", SCALE_HOST: "127.0.0.1", SCALE_PORT: String(sc.port), SCALE_STABLE_MS: "300" }, log: () => {}, parse: x => R.Weigh.parseReading(x) }).start();
  try {
    await sleep(700);
    let l = conn.live();
    assert.equal(l.connected, true); assert.equal(l.reading.kg, 39840); assert.equal(l.reading.stable, true); assert.equal(l.reading.fresh, true);
    sc.st.flag = "US"; sc.st.kg = 20000; await sleep(400);
    assert.equal(conn.live().reading.stable, false);
    assert.ok(conn.raw().length > 0 && conn.raw()[0].ok);
    for (const s of sc.st.socks) s.destroy();
    await sleep(200);
    assert.equal(conn.live().connected, false);
    await sleep(2600);
    assert.equal(conn.live().connected, true, "ponowne połączenie");
  } finally { conn.stop(); sc.stop(); }
});

test("serwer: masa na żywo, kamery, ważenie z serwera ze zdjęciami, blokada ważenia z przeglądarki, łącznik, kwity po restarcie", async () => {
  const sc = await mockScale(), camP = await mockCamera("digest", "admin", "Tajne-Haslo-Kamery"), camT = await mockCamera("basic", "op", "Drugie-Haslo");
  const dataDir = join(TMP, "data"), port = await freePort(), base = `http://127.0.0.1:${port}`;
  const cfgFile = join(TMP, "server.config.json");
  writeFileSync(cfgFile, JSON.stringify({ port, host: "127.0.0.1", dataDir }));
  const TOKEN = "token-lacznika-wagi-testowy-0123456789";
  const env = Object.assign({}, process.env, { RIW_TODAY: "2026-12-04", RIW_CONFIG: cfgFile, EMAIL_TRANSPORT: "file", SCALE_MODE: "tcp", SCALE_HOST: "127.0.0.1", SCALE_PORT: String(sc.port), SCALE_STABLE_MS: "300",
    SCALE_TOKEN: TOKEN, CAMERA_PLATE_URL: camP.url, CAMERA_PLATE_USER: "admin", CAMERA_PLATE_PASS: "Tajne-Haslo-Kamery", CAMERA_TOP_URL: camT.url, CAMERA_TOP_USER: "op", CAMERA_TOP_PASS: "Drugie-Haslo" });
  delete env.COMPANY_DOMAINS;
  const start = () => spawn(process.execPath, ["--disable-warning=ExperimentalWarning", join(ROOT, "server", "riw-server.mjs")], { env, stdio: "ignore" });
  const stop = p => new Promise(res => { if (p.exitCode !== null) return res(); p.once("exit", res); p.kill("SIGTERM"); });
  const up = async () => { for (let i = 0; i < 100; i++) { try { if ((await fetch(base + "/api/health")).ok) return true; } catch (e) {} await sleep(100); } return false; };
  let cookie = "";
  const call = async (method, path, body, headers = {}) => {
    const raw = typeof body === "string";
    const r = await fetch(base + path, { method, headers: Object.assign({ "X-RIW": "1" }, raw ? { "Content-Type": "application/xml" } : { "Content-Type": "application/json" }, cookie ? { Cookie: cookie } : {}, headers), body: body === undefined ? undefined : raw ? body : JSON.stringify(body) });
    const sc2 = r.headers.get("set-cookie"); if (sc2) cookie = sc2.split(";")[0];
    const ct = r.headers.get("content-type") || "", buf = Buffer.from(await r.arrayBuffer());
    return { status: r.status, ct, text: buf.toString("utf8"), json: ct.includes("json") ? JSON.parse(buf.toString("utf8")) : null, buf };
  };
  let proc = start();
  try {
    assert.ok(await up(), "serwer wystartował");
    assert.equal((await call("POST", "/api/setup", { name: "Administrator Testowy", email: "magazyn@resinvest.group", password: "Biomasa2026", sample: true })).status, 200);
    assert.equal((await call("POST", "/api/auth/login", { login: "magazyn@resinvest.group", password: "Biomasa2026" })).status, 200);
    await sleep(800);
    const live = await call("GET", "/api/scale/live");
    assert.equal(live.status, 200); assert.equal(live.json.live.connected, true); assert.equal(live.json.live.reading.kg, 39840); assert.equal(live.json.live.reading.stable, true);
    assert.deepEqual(live.json.cams, { plate: true, top: true });
    // zdarzenie kamery numerów — bez sesji i bez nagłówka aplikacji, z tokenem
    const saved = cookie; cookie = "";
    const ev = `<EventNotificationAlert><ANPR><licensePlate>SZA7K901</licensePlate><confidenceLevel>96</confidenceLevel></ANPR></EventNotificationAlert>`;
    assert.equal((await fetch(`${base}/api/scale/anpr?token=zly`, { method: "POST", body: ev })).status, 403);
    const okEv = await fetch(`${base}/api/scale/anpr?token=${TOKEN}`, { method: "POST", headers: { "Content-Type": "application/xml" }, body: ev });
    assert.equal(okEv.status, 200); assert.equal((await okEv.json()).plate, "SZA7K901");
    assert.equal((await call("GET", "/api/scale/live")).status, 401, "podgląd wymaga sesji");
    cookie = saved;
    assert.equal((await call("GET", "/api/scale/live")).json.plate.plate, "SZA7K901");
    // podgląd kamery przez serwer (hasło kamery nie trafia do przeglądarki)
    const img = await call("GET", "/api/scale/camera?cam=plate");
    assert.equal(img.status, 200); assert.equal(img.ct, "image/jpeg"); assert.equal(img.buf[0], 0xff);
    assert.ok(camP.st.ok >= 1);
    // ważenie z polecenia przeglądarki — odrzucone
    const forged = await call("POST", "/api/cmd", { cmd: "weigh.first", args: { whId: "wh_zab", plate: "SZA 1", direction: "IN", reading: { src: "scale", kg: 1, stable: true, at: new Date().toISOString() } } });
    assert.equal(forged.status, 403);
    // pierwsze ważenie: masa z miernika, zdjęcia z obu kamer, odczytany numer
    const c1 = await call("POST", "/api/scale/capture", { op: "first", args: { whId: "wh_zab", plate: "SZA 7K901", direction: "IN", partnerId: "pa_lander", productId: "pr_zr_tow", reading: { src: "manual", kg: 1 }, images: [{ key: "../../etc/passwd" }] } });
    assert.equal(c1.status, 200); assert.equal(c1.json.res.ok, true, c1.json.res.error);
    const w = c1.json.res.weighing;
    assert.equal(w.w1.src, "scale"); assert.equal(w.w1.kg, 39840, "masa z miernika, nie z przeglądarki");
    assert.equal(w.w1.images.length, 2); assert.ok(w.w1.images.every(i => i.key.startsWith("SKANY GRUDZIEŃ 2026/WAGA_SZA7K901_")));
    assert.equal(w.w1.plateRead.plate, "SZA7K901");
    for (const i of w.w1.images) assert.ok(existsSync(join(dataDir, "skany", i.key)), "plik zdjęcia w folderze skanów");
    const pic = await call("GET", `/api/scale/image?id=${encodeURIComponent(w.id)}&key=${encodeURIComponent(w.w1.images[0].key)}`);
    assert.equal(pic.status, 200); assert.equal(pic.buf[0], 0xff);
    assert.equal((await call("GET", `/api/scale/image?id=${encodeURIComponent(w.id)}&key=x`)).status, 404);
    // drugie ważenie po rozładunku — masa niestabilna odrzucona, stabilna zamyka kwit
    sc.st.flag = "US"; sc.st.kg = 15220; await sleep(400);
    const unstable = await call("POST", "/api/scale/capture", { op: "second", args: { id: w.id } });
    assert.equal(unstable.json.res.ok, false); assert.match(unstable.json.res.error, /niestabilna/);
    sc.st.flag = "ST"; await sleep(700);
    const c2 = await call("POST", "/api/scale/capture", { op: "second", args: { id: w.id, saveTare: true } });
    assert.equal(c2.json.res.ok, true, c2.json.res.error);
    assert.deepEqual([c2.json.res.weighing.gross, c2.json.res.weighing.tare, c2.json.res.weighing.net], [39840, 15220, 24620]);
    // wpis ręczny przez serwer (administrator) — z powodem, ze zdjęciami
    const man = await call("POST", "/api/scale/capture", { op: "first", args: { whId: "wh_zab", plate: "ESI 99999", direction: "OUT" }, manual: { kg: "14 500", reason: "test wpisu ręcznego" } });
    assert.equal(man.json.res.ok, true, man.json.res.error); assert.equal(man.json.res.weighing.w1.src, "manual");
    // łącznik przy wadze (druga waga) — token
    assert.equal((await fetch(`${base}/api/scale/reading?scaleId=S2&token=zly`, { method: "POST", body: "ST,GS,+ 1000 kg" })).status, 403);
    const br = await fetch(`${base}/api/scale/reading?scaleId=S2`, { method: "POST", headers: { "X-Scale-Token": TOKEN, "Content-Type": "application/json" }, body: JSON.stringify({ raw: "ST,GS,+   8720 kg" }) });
    assert.equal(br.status, 200); assert.equal((await br.json()).reading.kg, 8720);
    assert.equal((await call("GET", "/api/scale/live?scaleId=S2")).json.live.reading.kg, 8720);
    // diagnostyka — bez haseł kamer i tokenu
    const dg = await call("GET", "/api/scale/diag");
    assert.equal(dg.status, 200); assert.ok(dg.json.raw.length > 0);
    for (const secret of ["Tajne-Haslo-Kamery", "Drugie-Haslo", TOKEN]) { assert.ok(!dg.text.includes(secret)); assert.ok(!(await call("GET", "/api/state")).text.includes(secret)); }
    // magazynier: ważenie tak, diagnostyka nie
    const st = (await call("GET", "/api/state")).json.state;
    assert.equal(st.weighings.filter(x => !x.demo).length, 2);
    await stop(proc);
    const db = new DatabaseSync(join(dataDir, "resinvest.sqlite"), { readOnly: true });
    try { assert.equal(db.prepare("SELECT COUNT(*) AS n FROM rows WHERE coll = 'weighings'").get().n, st.weighings.length); } finally { db.close(); }
    proc = start(); assert.ok(await up());
    cookie = ""; assert.equal((await call("POST", "/api/auth/login", { login: "magazyn@resinvest.group", password: "Biomasa2026" })).status, 200);
    const st2 = (await call("GET", "/api/state")).json.state;
    assert.equal(R.byId(st2.weighings, w.id).net, 24620);
    assert.equal(st2.config.weigh.tares.SZA7K901.kg, 15220);
  } finally { await stop(proc); sc.stop(); camP.srv.close(); camT.srv.close(); }
});
