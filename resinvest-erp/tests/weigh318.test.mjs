/* Testy modułu „Wagi i kwity wagowe” (silnik):  node --test tests/weigh318.test.mjs
   odczyt telegramów miernika (kwit RHEWA „Brutto / Tara / Netto”, telegram ciągły ST/US, wyrażenie regularne serwisu),
   pierwsze i drugie ważenie (przyjęcie / wydanie), brutto / tara / netto, numeracja KW, pamięć tary, ważenie z tarą z pamięci,
   odrzucenie masy niestabilnej / nieaktualnej / ponownie użytego wydruku miernika, wpis ręczny (uprawnienie + powód),
   anulowanie z powodem, powiązanie z dokumentem PZ / WZ, izolacja magazynów, dziennik audytu, dane przykładowe. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readFileSync, readdirSync } from "node:fs";

const require = createRequire(import.meta.url);
globalThis.RIW_CONFIG = JSON.parse(readFileSync(new URL("../config/app.config.json", import.meta.url), "utf8"));
require("../app/src/i18n.js");
for (const f of readdirSync(new URL("../app/src/", import.meta.url)).filter(f => /^i18n\.d\d+\.js$/.test(f)).sort()) require("../app/src/" + f);
const R = require("../app/src/engine.js");
const Service = require("../app/src/service.js");
require("../app/src/seed.js");
const W = R.Weigh;

const TODAY = "2026-12-04", NOW = TODAY + "T08:00:00.000Z";
const ctxOf = (s, uid, now) => ({ user: R.byId(s.users, uid), today: TODAY, now: now || NOW });
function run(s, uid, cmd, args, now) { const r = Service.run(s, cmd, args, ctxOf(s, uid, now)); return { s: r.state || s, res: r.res }; }
const must = (s, uid, cmd, args, now) => { const r = run(s, uid, cmd, args, now); assert.equal(r.res.ok, true, `${cmd}: ${r.res.error}`); return r; };
const base = () => { const s = R.Seed.build(TODAY); s.weighings = []; s.config = Object.assign({}, s.config, { weigh: {} }); return s; };
const scale = (kg, at, extra) => Object.assign({ src: "scale", kg, stable: true, at: at || NOW, device: "RHEWA 82c" }, extra || {});
const T = m => `${TODAY}T08:${String(m).padStart(2, "0")}:00.000Z`;

test("kwit miernika RHEWA: numer, data, brutto / tara / netto, jednostki g / kg / t", () => {
  const r = W.parseReading("Nr. 1110 15.03.2018 14:18\r\nBrutto      39840 kg\r\nTara        15220 kg\r\nE Netto     24620 kg\r\n");
  assert.equal(r.kind, "ticket"); assert.equal(r.ticketNo, "1110"); assert.equal(r.date, "2018-03-15"); assert.equal(r.time, "14:18");
  assert.equal(r.gross, 39840); assert.equal(r.tare, 15220); assert.equal(r.net, 24620); assert.equal(r.kg, 39840); assert.equal(r.stable, true);
  const g = W.parseReading("Nr. 7 01.01.2026 07:00\nBrutto 500 g\nTara 100 g\nE Netto 400 g");
  assert.equal(g.gross, 0.5); assert.equal(g.net, 0.4);
  const t = W.parseReading("Brutto 39,84 t\nTara 15,22 t\nNetto 24,62 t");
  assert.equal(t.gross, 39840); assert.equal(t.net, 24620);
  const only = W.parseReading("Nr. 12 04.12.2026 08:01\nBrutto 41 260 kg\nAlibi 5521");
  assert.equal(only.gross, 41260); assert.equal(only.alibi, "5521"); assert.equal(only.net, null);
});

test("telegram ciągły: ST / US, znak, spacje; wyrażenie regularne z ustawień serwisu", () => {
  assert.deepEqual([W.parseReading("ST,GS,+  12340 kg").kg, W.parseReading("ST,GS,+  12340 kg").stable], [12340, true]);
  assert.equal(W.parseReading("US,GS,+  12380 kg").stable, false);
  assert.equal(W.parseReading("   8720kg").kg, 8720);
  assert.equal(W.parseReading("W: 12.34 t").kg, 12340);
  assert.equal(W.parseReading("śmieci bez masy"), null);
  assert.equal(W.parseReading(""), null);
  const re = { format: "regex", regex: "^(?<stable>[SM])(?<no>\\d{4});(?<value>[\\d.]+);(?<unit>kg|t)$" };
  const a = W.parseReading("S0042;39840;kg", re), b = W.parseReading("M0043;39.86;t", re);
  assert.equal(a.kg, 39840); assert.equal(a.stable, true); assert.equal(a.ticketNo, "0042");
  assert.equal(b.kg, 39860); assert.equal(b.stable, false);
  assert.equal(W.parseReading("x", { format: "regex", regex: "(" }), null);
});

test("przyjęcie: pierwsze ważenie z ładunkiem, drugie puste → brutto / tara / netto, numer KW, historia i audyt", () => {
  let s = base();
  const a = must(s, "u_mag", "weigh.first", { scaleId: "S1", whId: "wh_zab", plate: "sza 7k901", direction: "IN", partnerId: "pa_lander", productId: "pr_zr_tow", reading: scale(39840, T(0)) }, T(0)); s = a.s;
  const w = a.res.weighing;
  assert.equal(w.no, "KW/0001/12/2026"); assert.equal(w.status, "OPEN"); assert.equal(w.plate, "SZA 7K901"); assert.equal(w.w1.kg, 39840); assert.equal(w.w1.src, "scale");
  // ten sam pojazd na tej samej wadze — drugi otwarty kwit niedozwolony
  assert.match(run(s, "u_mag", "weigh.first", { scaleId: "S1", whId: "wh_zab", plate: "SZA-7K901", direction: "IN", reading: scale(39000, T(1)) }, T(1)).res.error, /otwarty kwit/);
  const b = must(s, "u_mag", "weigh.second", { id: w.id, reading: scale(15220, T(30)), saveTare: true }, T(30)); s = b.s;
  const c = b.res.weighing;
  assert.deepEqual([c.gross, c.tare, c.net, c.status], [39840, 15220, 24620, "CLOSED"]);
  assert.equal(c.history.length, 2);
  assert.equal(W.tareOf(s, "SZA7K901").kg, 15220);
  assert.ok(s.audit.some(x => x.entity === "weighing" && x.entityId === w.id && /drugie ważenie/.test(x.action)));
  const n = must(s, "u_mag", "weigh.first", { scaleId: "S1", whId: "wh_zab", plate: "ESI 18734", direction: "IN", reading: scale(41000, T(31)) }, T(31));
  assert.equal(n.res.weighing.no, "KW/0002/12/2026");
});

test("wydanie: pusty na wjeździe, z ładunkiem na wyjeździe; odwrócone ważenia wymagają potwierdzenia; netto minimalne", () => {
  let s = base();
  const a = must(s, "u_mag", "weigh.first", { whId: "wh_zab", plate: "SK 12345", direction: "OUT", partnerId: "pa_ec_zab", reading: scale(14800, T(0)) }, T(0)); s = a.s;
  const id = a.res.weighing.id;
  const ok = must(s, "u_mag", "weigh.second", { id, reading: scale(40100, T(20)) }, T(20));
  assert.deepEqual([ok.res.weighing.gross, ok.res.weighing.tare, ok.res.weighing.net], [40100, 14800, 25300]);
  // przyjęcie, w którym drugie ważenie jest cięższe → pytanie o potwierdzenie
  let s2 = base();
  const b = must(s2, "u_mag", "weigh.first", { whId: "wh_zab", plate: "SK 55555", direction: "IN", reading: scale(15000, T(0)) }, T(0)); s2 = b.s;
  const sw = run(s2, "u_mag", "weigh.second", { id: b.res.weighing.id, reading: scale(39000, T(10)) }, T(10));
  assert.equal(sw.res.code, "SWAP");
  const conf = must(s2, "u_mag", "weigh.second", { id: b.res.weighing.id, reading: scale(39000, T(11)), confirmSwap: true }, T(11));
  assert.equal(conf.res.weighing.net, 24000); assert.equal(conf.res.weighing.swapped, true);
  // pojazd nie rozładowany
  let s3 = base();
  const c = must(s3, "u_mag", "weigh.first", { whId: "wh_zab", plate: "SK 77777", direction: "IN", reading: scale(30000, T(0)) }, T(0)); s3 = c.s;
  assert.match(run(s3, "u_mag", "weigh.second", { id: c.res.weighing.id, reading: scale(29990, T(5)) }, T(5)).res.error, /poniżej/);
});

test("masa z wagi: tylko stabilna i świeża; ten sam wydruk miernika nie może posłużyć dwa razy", () => {
  let s = base();
  const args = { whId: "wh_zab", plate: "SZA 1234A", direction: "IN" };
  assert.match(run(s, "u_mag", "weigh.first", Object.assign({}, args, { reading: scale(30000, T(0), { stable: false }) }), T(0)).res.error, /niestabilna/);
  assert.match(run(s, "u_mag", "weigh.first", Object.assign({}, args, { reading: scale(30000, T(0)) }), T(1)).res.error, /nieaktualny/);
  // kwit miernika — dłuższy dozwolony wiek odczytu (ustawienie serwera)
  const a = must(s, "u_mag", "weigh.first", Object.assign({}, args, { reading: scale(30000, T(0), { maxAgeMs: 120000, ticketNo: "1110" }) }), T(1)); s = a.s;
  assert.equal(a.res.weighing.w1.ticketNo, "1110");
  assert.match(run(s, "u_mag", "weigh.first", { whId: "wh_zab", plate: "SZA 9999B", direction: "IN", reading: scale(30000, T(1), { ticketNo: "1110" }) }, T(1)).res.error, /już użyty/);
  assert.match(run(s, "u_mag", "weigh.first", { whId: "wh_zab", plate: "SZA 9999B", direction: "IN" }, T(1)).res.error, /Brak odczytu/);
  assert.match(run(s, "u_mag", "weigh.first", { whId: "wh_zab", plate: "SZA 9999B", direction: "IN", reading: scale(120000, T(1)) }, T(1)).res.error, /Nieprawidłowa masa/);
  assert.match(run(s, "u_mag", "weigh.first", { whId: "wh_zab", plate: "X1", direction: "IN", reading: scale(1000, T(1)) }, T(1)).res.error, /numer rejestracyjny/);
  assert.match(run(s, "u_mag", "weigh.first", { whId: "wh_zab", plate: "SZA 9999B", direction: "IN", reading: scale(0, T(1)) }, T(1)).res.error, /nie ma pojazdu/);
});

test("wpis ręczny: wymaga uprawnienia „weigh.manual” i powodu; oznaczony na kwicie", () => {
  let s = base();
  const man = { src: "manual", kg: "39 840", reason: "awaria miernika — kwit papierowy nr 5" };
  assert.equal(run(s, "u_mag", "weigh.first", { whId: "wh_zab", plate: "SZA 1234A", direction: "IN", reading: man }).res.code, "FORBIDDEN");
  assert.match(run(s, "u_kier", "weigh.first", { whId: "wh_zab", plate: "SZA 1234A", direction: "IN", reading: { src: "manual", kg: 39840, reason: "x" } }).res.error, /powód/);
  const a = must(s, "u_kier", "weigh.first", { whId: "wh_zab", plate: "SZA 1234A", direction: "IN", reading: man });
  assert.equal(a.res.weighing.w1.src, "manual"); assert.equal(a.res.weighing.w1.kg, 39840); assert.match(a.res.weighing.w1.reason, /awaria/);
  assert.ok(a.s.audit.some(x => x.entity === "weighing" && x.after && /awaria/.test(x.after.powod || "")));
});

test("tara z pamięci: ważenie jednorazowe zamyka kwit; konfiguracja tar i wag", () => {
  let s = base();
  assert.match(run(s, "u_mag", "weigh.first", { whId: "wh_zab", plate: "SZA 7K902", direction: "IN", useTare: true, reading: scale(40000) }).res.error, /Brak zapamiętanej tary/);
  assert.equal(run(s, "u_mag", "weigh.config", { tare: { plate: "SZA 7K902", kg: "14980" } }).res.code, "FORBIDDEN");
  s = must(s, "u_kier", "weigh.config", { tare: { plate: "SZA 7K902", kg: "14980" } }).s;
  const a = must(s, "u_mag", "weigh.first", { whId: "wh_zab", plate: "sza7k902", direction: "IN", useTare: true, reading: scale(40000) });
  assert.deepEqual([a.res.weighing.status, a.res.weighing.net, a.res.weighing.w2.src], ["CLOSED", 25020, "tare"]);
  s = must(s, "u_kier", "weigh.config", { scales: [{ id: "S1", name: "Waga Zabrze", whId: "wh_zab", division: "20", max: "60000" }, { id: "S2", name: "Waga Rokitnica", whId: "wh_rok", division: "10" }] }).s;
  assert.equal(W.scales(s).length, 2); assert.equal(W.scaleOf(s, "S2").division, 10);
  assert.match(run(s, "u_kier", "weigh.config", { scales: [{ id: "WAGA", name: "x" }] }).res.error, /S1, S2/);
});

test("anulowanie z powodem; powiązanie z dokumentem zakupu (PZ) i odłączenie; zmiana danych bez zmiany masy", () => {
  let s = base();
  const a = must(s, "u_mag", "weigh.first", { whId: "wh_zab", plate: "SZA 1111C", direction: "IN", reading: scale(39000, T(0)) }, T(0)); s = a.s;
  const id = a.res.weighing.id;
  assert.match(run(s, "u_mag", "weigh.link", { id, opId: "x" }).res.error, /zamkniętym/);
  s = must(s, "u_mag", "weigh.second", { id, reading: scale(15000, T(9)) }, T(9)).s;
  const pz = s.operations.find(o => o.type === "ZAKUP" && o.whId === "wh_zab" && o.status !== "CANCELLED");
  const sale = s.operations.find(o => o.type === "SPRZEDAZ" && o.whId === "wh_zab" && o.status !== "CANCELLED");
  if (sale) assert.match(run(s, "u_mag", "weigh.link", { id, opId: sale.id }).res.error, /zakupu \(PZ\)/);
  s = must(s, "u_mag", "weigh.link", { id, opId: pz.id }).s;
  assert.equal(R.byId(s.weighings, id).opNo, pz.no);
  assert.match(run(s, "u_mag", "weigh.cancel", { id, reason: "pomyłka operatora" }).res.error, /powiązany/);
  assert.match(run(s, "u_mag", "weigh.edit", { id, direction: "OUT" }).res.error, /kierunku/);
  s = must(s, "u_mag", "weigh.edit", { id, driver: "Jan Kowalski", notes: "zrębka mokra" }).s;
  assert.equal(R.byId(s.weighings, id).net, 24000);
  s = must(s, "u_mag", "weigh.link", { id, remove: true }).s;
  assert.match(run(s, "u_mag", "weigh.cancel", { id, reason: "x" }).res.error, /powód/);
  s = must(s, "u_mag", "weigh.cancel", { id, reason: "pomyłka operatora" }).s;
  assert.equal(R.byId(s.weighings, id).status, "CANCELLED");
  assert.equal(s.weighings.length, 1, "kwitów się nie usuwa");
});

test("uprawnienia i izolacja magazynów; projekcja stanu dla użytkownika", () => {
  let s = base();
  assert.equal(run(s, "u_view", "weigh.first", { whId: "wh_zab", plate: "SZA 1234A", direction: "IN", reading: scale(30000) }).res.code, "FORBIDDEN");
  const other = s.users.find(u => u.role === "magazynier" && u.whId !== "wh_zab");
  if (other) assert.equal(run(s, other.id, "weigh.first", { whId: "wh_zab", plate: "SZA 1234A", direction: "IN", reading: scale(30000) }).res.code, "FORBIDDEN");
  s = must(s, "u_mag", "weigh.first", { whId: "wh_zab", plate: "SZA 1234A", direction: "IN", reading: scale(30000) }).s;
  if (other) assert.equal(Service.project(s, R.byId(s.users, other.id)).weighings.length, 0);
  assert.equal(Service.project(s, R.byId(s.users, "u_mag")).weighings.length, 1);
  assert.ok(R.can(R.byId(s.users, "u_mag"), "weigh.run")); assert.ok(!R.can(R.byId(s.users, "u_mag"), "weigh.manual"));
});

test("dane przykładowe i migracja: kolekcja „weighings”, kwit zamknięty i pojazd na placu", () => {
  const s = R.Seed.build(TODAY);
  assert.equal(s.weighings.length, 2);
  assert.ok(s.weighings.every(w => w.demo));
  assert.equal(s.weighings.find(w => w.status === "CLOSED").net, 24620);
  const old = JSON.parse(JSON.stringify(s)); delete old.weighings; old.meta.weighPerms = false; old.rolePerms = { magazynier: ["report.view", "load.run"] };
  const m = R.migrate(old);
  assert.ok(Array.isArray(m.state.weighings));
  assert.ok(m.state.rolePerms.magazynier.includes("weigh.run"));
});
