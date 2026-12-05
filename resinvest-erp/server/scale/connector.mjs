/* =========================================================================
   ResInvest ERP Serwer 3.18 — łącznik miernika wagi (bez dodatkowych bibliotek)

   Tryby (SCALE_MODE w <dane>/server.env):
     tcp     — karta Ethernet miernika RHEWA (interfejs 1) albo konwerter RS-232 → Ethernet (np. serwer portów szeregowych):
               SCALE_HOST, SCALE_PORT; połączenie odnawiane samo (co 2 … 30 s),
     serial  — port szeregowy komputera z serwerem: SCALE_SERIAL (COM3 / /dev/ttyS0), SCALE_BAUD (600–38400),
               SCALE_PARITY (none / even / odd), SCALE_DATA_BITS (7 / 8), SCALE_STOP_BITS (1 / 2) — ustawienia jak w mierniku
               (menu interfejsu); Windows: polecenie „mode”, Linux: „stty”,
     bridge  — odczyty przysyła program łącznika z komputera przy wadze (tools/scale-bridge.mjs → /api/scale/reading),
     sim     — symulator (szkolenie, pokaz; odczyty oznaczone „symulator”),
     off     — brak wagi (tylko wpis ręczny).
   Opcjonalnie: SCALE_POLL (zapytanie wysyłane do miernika, np. „\x05” albo „hex:05”) co SCALE_POLL_MS.
   Ostatni odczyt trzymany w pamięci serwera (nie w bazie): masa, spoczynek, czas, numer kwitu / pamięci legalizacyjnej.
   ========================================================================= */
import net from "node:net";
import { openSync, closeSync, createReadStream, write as fsWrite } from "node:fs";
import { execFile } from "node:child_process";
import { createFramer, createStability, decodeBytes } from "./rhewa.mjs";

const PARITY = { none: "n", even: "e", odd: "o", n: "n", e: "e", o: "o" };
const RAW_KEEP = 12;

/** Ustawienia łącznika z server.env (wartości domyślne jak w instrukcji miernika: 9600, 8, brak parzystości, 1 bit stopu). */
export function scaleConfig(env) {
  const e = env || {}, n = (k, d) => { const v = Number(e[k]); return Number.isFinite(v) && v > 0 ? v : d; };
  const mode = String(e.SCALE_MODE || "off").toLowerCase();
  const format = String(e.SCALE_FORMAT || "auto").toLowerCase();
  return {
    mode: ["tcp", "serial", "bridge", "sim", "off"].includes(mode) ? mode : "off",
    scaleId: String(e.SCALE_ID || "S1").toUpperCase(),
    host: String(e.SCALE_HOST || ""), port: n("SCALE_PORT", 4001),
    serial: String(e.SCALE_SERIAL || ""), baud: n("SCALE_BAUD", 9600), parity: PARITY[String(e.SCALE_PARITY || "none").toLowerCase()] || "n",
    dataBits: n("SCALE_DATA_BITS", 8) === 7 ? 7 : 8, stopBits: n("SCALE_STOP_BITS", 1) === 2 ? 2 : 1,
    format: ["auto", "ticket", "line", "regex"].includes(format) ? format : "auto", regex: String(e.SCALE_REGEX || ""),
    poll: decodeBytes(e.SCALE_POLL), pollMs: Math.max(n("SCALE_POLL_MS", 1000), 100),
    division: n("SCALE_DIVISION", 20), stableMs: n("SCALE_STABLE_MS", 1500),
    // kwit miernika przychodzi po naciśnięciu „drukuj” — wolno go użyć do 2 minut; odczyt ciągły musi być świeży (15 s)
    maxAgeMs: n("SCALE_MAX_AGE_S", format === "ticket" ? 120 : 15) * 1000,
    device: String(e.SCALE_DEVICE || "RHEWA 82c").slice(0, 60),
    token: String(e.SCALE_TOKEN || "")
  };
}

/**
 * Łącznik jednej wagi. parse(text) → odczyt (R.Weigh.parseReading z ustawieniami formatu).
 * Zwraca { live(), raw(), status(), accept(reading|text, origin), start(), stop() }.
 */
export function createScaleConnector({ env, log, parse }) {
  const c = scaleConfig(env);
  const L = (lvl, m) => { try { log(lvl, `[waga ${c.scaleId}] ${m}`); } catch (e) { /* bez dziennika */ } };
  const judge = createStability({ stableMs: c.stableMs, division: c.division });
  const state = { connected: false, error: "", since: null, last: null, raw: [], frames: 0 };
  let sock = null, fd = null, rs = null, pollTimer = null, retryTimer = null, simTimer = null, backoff = 2000, stopped = true;

  const pushRaw = (text, ok) => { state.raw.unshift({ at: new Date().toISOString(), text: String(text).slice(0, 400), ok }); state.raw.length = Math.min(state.raw.length, RAW_KEEP); };
  /** Odczyt z telegramu (tekst) albo gotowy odczyt (łącznik zdalny); src: scale | sim. */
  function accept(input, src) {
    let r = typeof input === "string" ? parse(input) : input;
    if (typeof input === "string") { state.frames += 1; pushRaw(input, !!r); }
    if (!r || !Number.isFinite(Number(r.kg))) return null;
    r = judge(Object.assign({}, r, { kg: Number(r.kg) }));
    state.last = { kg: Math.round(r.kg), stable: !!r.stable, at: new Date().toISOString(), unit: r.unit || "kg", kind: r.kind || "", ticketNo: r.ticketNo || "", alibi: r.alibi || "",
      gross: r.gross ?? null, tare: r.tare ?? null, net: r.net ?? null, src: src === "sim" ? "sim" : "scale", device: c.device };
    return state.last;
  }
  const framer = createFramer(text => accept(text, "scale"), { format: c.format });
  const up = () => { if (!state.connected) L("INFO", "połączono"); state.connected = true; state.error = ""; state.since = new Date().toISOString(); backoff = 2000; };
  const down = msg => { if (state.connected || state.error !== msg) L("WARN", `brak połączenia: ${msg}`); state.connected = false; state.error = msg; };
  const retry = start => { if (stopped) return; clearTimeout(retryTimer); retryTimer = setTimeout(start, backoff); if (retryTimer.unref) retryTimer.unref(); backoff = Math.min(backoff * 2, 30000); };
  const startPoll = writeFn => { clearInterval(pollTimer); if (!c.poll) return; pollTimer = setInterval(() => { try { writeFn(c.poll); } catch (e) { /* zapytanie odrzucone */ } }, c.pollMs); if (pollTimer.unref) pollTimer.unref(); };

  /* ---- TCP: karta Ethernet miernika / konwerter RS-232 → Ethernet ---- */
  function startTcp() {
    if (!c.host) return down("brak SCALE_HOST");
    sock = net.connect({ host: c.host, port: c.port });
    sock.setKeepAlive(true, 10000);
    sock.setTimeout(0);
    sock.on("connect", () => { up(); startPoll(b => sock.write(b)); });
    sock.on("data", d => framer.push(d));
    sock.on("error", e => down(e.code || e.message));
    sock.on("close", () => { clearInterval(pollTimer); if (state.connected) down("połączenie zamknięte"); sock = null; retry(startTcp); });
  }
  /* ---- port szeregowy: ustawienie parametrów poleceniem systemu, odczyt jak z pliku urządzenia ---- */
  function serialSetup(cb) {
    const name = c.serial;
    if (process.platform === "win32") {
      const com = name.replace(/^\\\\\.\\/, "").toUpperCase();
      execFile("mode", [`${com}:`, `BAUD=${c.baud}`, `PARITY=${c.parity}`, `DATA=${c.dataBits}`, `STOP=${c.stopBits}`, "to=off", "xon=off", "odsr=off", "octs=off", "dtr=on", "rts=on", "idsr=off"], { windowsHide: true, timeout: 8000 },
        err => cb(err, `\\\\.\\${com}`));
    } else {
      const args = ["-F", name, String(c.baud), c.dataBits === 7 ? "cs7" : "cs8", c.stopBits === 2 ? "cstopb" : "-cstopb", c.parity === "n" ? "-parenb" : "parenb", c.parity === "o" ? "parodd" : "-parodd", "raw", "-echo", "-ixon", "-crtscts", "clocal"];
      execFile("stty", args, { timeout: 8000 }, err => cb(err, name));
    }
  }
  function startSerial() {
    if (!c.serial) return down("brak SCALE_SERIAL");
    serialSetup((err, path) => {
      if (stopped) return;
      if (err) { down(`ustawienie portu ${c.serial}: ${String(err.message).split("\n")[0]}`); return retry(startSerial); }
      try { fd = openSync(path, "r+"); }
      catch (e) { down(`otwarcie portu ${c.serial}: ${e.code || e.message}`); return retry(startSerial); }
      up();
      rs = createReadStream(null, { fd, autoClose: false, highWaterMark: 256 });
      rs.on("data", d => framer.push(d));
      rs.on("error", e => { down(e.code || e.message); closeSerial(); retry(startSerial); });
      rs.on("end", () => { down("port zamknięty"); closeSerial(); retry(startSerial); });
      startPoll(b => fsWrite(fd, b, () => {}));
    });
  }
  function closeSerial() { clearInterval(pollTimer); try { if (rs) rs.destroy(); } catch (e) { /* */ } rs = null; try { if (fd !== null) closeSync(fd); } catch (e) { /* */ } fd = null; }
  /* ---- symulator: wjazd pojazdu, ustabilizowanie, zjazd (telegramy jak z miernika) ---- */
  function startSim() {
    up();
    let t0 = Date.now(), target = 0, prev = 0, phase = 0;
    const PH = [{ d: 12000, kg: () => 0 }, { d: 6000, ramp: true }, { d: 30000, hold: true }, { d: 6000, down: true }];
    simTimer = setInterval(() => {
      const el = Date.now() - t0, p = PH[phase];
      if (el > p.d) { phase = (phase + 1) % PH.length; t0 = Date.now(); if (phase === 1) target = (Math.random() < 0.5 ? 38000 + Math.random() * 4000 : 14000 + Math.random() * 2500); return; }
      let kg = 0, stable = true;
      if (p.ramp) { kg = target * Math.min(1, el / p.d) + (Math.random() - 0.5) * 400; stable = false; }
      else if (p.hold) { kg = target + (el < 3000 ? (Math.random() - 0.5) * 120 : 0); stable = el >= 3000; }
      else if (p.down) { kg = target * Math.max(0, 1 - el / p.d); stable = false; }
      kg = Math.max(0, Math.round(kg / c.division) * c.division);
      prev = kg;
      accept(`${stable ? "ST" : "US"},GS,+${String(kg).padStart(7)} kg`, "sim");
    }, 500);
    if (simTimer.unref) simTimer.unref();
    return prev;
  }
  return {
    config: c,
    start() {
      stopped = false;
      if (c.mode === "tcp") startTcp();
      else if (c.mode === "serial") startSerial();
      else if (c.mode === "sim") startSim();
      else if (c.mode === "bridge") { state.error = "czeka na łącznik przy wadze"; }
      if (c.mode !== "off") L("INFO", `tryb ${c.mode}${c.mode === "tcp" ? ` ${c.host}:${c.port}` : c.mode === "serial" ? ` ${c.serial} ${c.baud} ${c.dataBits}${c.parity.toUpperCase()}${c.stopBits}` : ""}, format ${c.format}`);
      return this;
    },
    stop() { stopped = true; clearTimeout(retryTimer); clearInterval(pollTimer); clearInterval(simTimer); framer.stop(); if (sock) { sock.removeAllListeners("close"); sock.destroy(); sock = null; } closeSerial(); state.connected = false; },
    /** Telegram / odczyt od łącznika zdalnego (bridge) — zaznacza połączenie. */
    remote(input) { up(); state.bridgeAt = new Date().toISOString(); return typeof input === "string" ? (framer.push(input + "\n"), framer.flush(), state.last) : accept(input, "scale"); },
    feed: chunk => framer.push(chunk),
    flush: () => framer.flush(),
    accept,
    live() {
      const l = state.last, bridgeLost = c.mode === "bridge" && state.bridgeAt && Date.now() - Date.parse(state.bridgeAt) > 60000;
      return { mode: c.mode, scaleId: c.scaleId, device: c.device, connected: state.connected && !bridgeLost, error: bridgeLost ? "łącznik przy wadze nie odpowiada" : state.error, since: state.since,
        reading: l ? Object.assign({}, l, { ageMs: Date.now() - Date.parse(l.at), fresh: Date.now() - Date.parse(l.at) <= c.maxAgeMs }) : null, maxAgeMs: c.maxAgeMs, format: c.format, frames: state.frames };
    },
    raw: () => state.raw.slice()
  };
}
