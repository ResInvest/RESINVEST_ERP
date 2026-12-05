#!/usr/bin/env node
/* =========================================================================
   ResInvest ERP 3.18 — łącznik wagi: komputer przy wadze → serwer firmy

   Gdy miernik (RHEWA 82c, RS-232) jest podłączony do komputera w budce wagowej, a serwer stoi gdzie indziej, ten program
   czyta port COM (albo kartę Ethernet miernika) i przesyła każdy telegram na serwer (/api/scale/reading) z tokenem
   SCALE_TOKEN. Na serwerze w server.env: SCALE_MODE=bridge i ten sam SCALE_TOKEN.

   Użycie (Windows, Node.js z instalacji programu):
     node tools\scale-bridge.mjs --server https://serwer:8443 --token <SCALE_TOKEN> --serial COM3 --baud 9600 [--parity none --data-bits 8 --stop-bits 1]
     node tools\scale-bridge.mjs --server https://serwer:8443 --token <SCALE_TOKEN> --host 192.168.1.50 --port 4001
     node tools\scale-bridge.mjs --env C:\ResInvest\scale-bridge.env          (te same klucze co w server.env: SCALE_*, BRIDGE_SERVER)
   Opcje: --scale S1 (identyfikator wagi), --insecure (certyfikat serwera z własnym podpisem), --sim (test bez miernika), --verbose.
   ========================================================================= */
import { readFileSync } from "node:fs";
import http from "node:http";
import https from "node:https";
import { createScaleConnector } from "../server/scale/connector.mjs";

const argv = process.argv.slice(2);
const opt = k => { const i = argv.indexOf("--" + k); return i < 0 ? undefined : (argv[i + 1] && !argv[i + 1].startsWith("--") ? argv[i + 1] : true); };
const env = {};
if (opt("env")) for (const line of readFileSync(String(opt("env")), "utf8").split(/\r?\n/)) { const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(line); if (m && !line.trim().startsWith("#")) env[m[1]] = m[2].replace(/^"(.*)"$/, "$1"); }
const map = { serial: "SCALE_SERIAL", baud: "SCALE_BAUD", parity: "SCALE_PARITY", "data-bits": "SCALE_DATA_BITS", "stop-bits": "SCALE_STOP_BITS", host: "SCALE_HOST", port: "SCALE_PORT", poll: "SCALE_POLL", "poll-ms": "SCALE_POLL_MS", format: "SCALE_FORMAT", scale: "SCALE_ID", token: "SCALE_TOKEN", server: "BRIDGE_SERVER" };
for (const [k, e] of Object.entries(map)) if (opt(k) !== undefined) env[e] = String(opt(k));
env.SCALE_MODE = opt("sim") ? "sim" : env.SCALE_HOST ? "tcp" : env.SCALE_SERIAL ? "serial" : (env.SCALE_MODE || "");
const server = String(env.BRIDGE_SERVER || "").replace(/\/+$/, ""), token = String(env.SCALE_TOKEN || ""), scaleId = String(env.SCALE_ID || "S1").toUpperCase();
const insecure = !!opt("insecure") || /^(1|true|tak)$/i.test(String(env.BRIDGE_INSECURE || "")), verbose = !!opt("verbose");
if (!server || !token || !["tcp", "serial", "sim"].includes(env.SCALE_MODE)) {
  console.error("Użycie: node tools/scale-bridge.mjs --server https://serwer:8443 --token <SCALE_TOKEN> (--serial COM3 --baud 9600 | --host <ip> --port 4001 | --sim)");
  process.exit(2);
}
const log = (lvl, m) => console.log(`${new Date().toISOString()} ${lvl} ${m}`);

let queue = [], sending = false, okCount = 0, lastErr = "";
function post(body) {
  return new Promise(resolve => {
    const u = new URL(`${server}/api/scale/reading?scaleId=${encodeURIComponent(scaleId)}`), mod = u.protocol === "https:" ? https : http;
    const data = Buffer.from(JSON.stringify(body));
    const req = mod.request(u, { method: "POST", rejectUnauthorized: !insecure, timeout: 8000, headers: { "Content-Type": "application/json", "Content-Length": data.length, "X-Scale-Token": token } }, res => {
      let txt = ""; res.on("data", c => { txt += c; }); res.on("end", () => resolve({ status: res.statusCode, txt }));
    });
    req.on("timeout", () => req.destroy(new Error("brak odpowiedzi serwera")));
    req.on("error", e => resolve({ status: 0, txt: e.message }));
    req.end(data);
  });
}
async function pump() {
  if (sending) return;
  sending = true;
  while (queue.length) {
    const item = queue[0];
    const r = await post(item);
    if (r.status === 200) { queue.shift(); okCount += 1; if (lastErr) { log("INFO", "połączenie z serwerem przywrócone"); lastErr = ""; } if (verbose && item.raw) log("INFO", `→ ${item.raw.replace(/\s+/g, " ").slice(0, 80)}`); }
    else if (r.status === 403 || r.status === 404) { log("ERROR", `serwer odrzucił łącznik (${r.status}): ${r.txt.slice(0, 200)}`); queue.shift(); }
    else { if (lastErr !== r.txt) log("WARN", `serwer niedostępny: ${r.txt.slice(0, 120)} — ponawiam`); lastErr = r.txt; await new Promise(res => setTimeout(res, 3000)); }
  }
  sending = false;
}
// telegramy: tylko podział strumienia (interpretacja masy na serwerze — jedna konfiguracja formatu w server.env)
const conn = createScaleConnector({ env, log, parse: text => { queue.push({ raw: text }); if (queue.length > 50) queue = queue.slice(-50); pump(); return null; } }).start();
setInterval(() => { queue.push({ ping: true }); pump(); }, 20000).unref();
setInterval(() => { const l = conn.live(); log("INFO", `waga ${scaleId}: ${l.connected ? "połączona" : "brak połączenia " + (l.error || "")} · telegramów ${l.frames} · wysłano ${okCount}`); }, 300000).unref();
log("INFO", `łącznik wagi ${scaleId} → ${server} (${env.SCALE_MODE})`);
process.on("SIGINT", () => { conn.stop(); process.exit(0); });
setInterval(() => {}, 1 << 30);
