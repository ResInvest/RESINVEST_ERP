/* Testy 1.0.0:  node --test tests/cee100.test.mjs
   bogata baza demonstracyjna (4 magazyny RiC, 3 miesiące, skany PZ/WZ), raport grupy RiC PL (układ wzoru CEE,
   81 kolumn, przypadki, filtr magazynów, arkusze XLSX), zachowanie historii audytowej przy imporcie i przywróceniu danych. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readFileSync, readdirSync } from "node:fs";

const require = createRequire(import.meta.url);
globalThis.RIW_CONFIG = JSON.parse(readFileSync(new URL("../config/app.config.json", import.meta.url), "utf8"));
require("../app/src/i18n.js");
for (const f of readdirSync(new URL("../app/src/", import.meta.url)).filter(f => /^i18n\.d\d+\.js$/.test(f)).sort()) require("../app/src/" + f);
const R = require("../app/src/engine.js");
for (const f of ["planner.js", "trade.js", "fleetrep.js", "notify.js", "yardplan.js", "eudr.js", "orders.js", "weigh.js"]) require("../app/src/" + f);
const Service = require("../app/src/service.js");
require("../app/src/seed.js");
require("../app/src/seed-rich.js");
require("../app/src/ceereport.js");
const Office = require("../app/src/office.js");
const C = R.CeeReport;

const TODAY = "2026-12-16";
const rich = R.Seed.buildRich(TODAY);
const live = s => s.operations.filter(o => o.status !== "CANCELLED" && o.status !== "DRAFT");

test("bogata baza: cztery magazyny RiC, spójny stan, okres 3 miesięcy", () => {
  assert.deepEqual(rich.warehouses.map(w => w.name).sort(), ["RiC Brąszewice", "RiC Rokitki", "RiC Trzcianka", "RiC Zabrze"]);
  assert.deepEqual(R.validateStateShape(rich), []);
  const ops = live(rich);
  assert.ok(ops.length >= 300, `operacji: ${ops.length}`);
  const dates = ops.map(o => o.date).sort();
  assert.ok(dates[dates.length - 1] <= TODAY);
  assert.ok(R.Dates.diffDays ? R.Dates.diffDays(dates[0], TODAY) <= 92 : dates[0] >= "2026-09-15", `najstarsza: ${dates[0]}`);
  for (const w of rich.warehouses) {
    const mine = ops.filter(o => o.whId === w.id);
    assert.ok(mine.some(o => o.type === "ZAKUP"), `${w.name}: zakup`);
    assert.ok(mine.some(o => o.type === "SPRZEDAZ"), `${w.name}: sprzedaż`);
  }
  assert.ok(ops.some(o => o.type === "MM"), "przesunięcia MM");
  assert.ok(ops.some(o => o.production), "produkcja zrębki");
  assert.ok(rich.operations.some(o => o.status === "CANCELLED"), "anulowania");
  assert.ok(rich.operations.some(o => (o.corrections || []).length), "korekty");
});

test("bogata baza: stany magazynowe nigdy ujemne", () => {
  for (const w of rich.warehouses) for (const p of rich.products) {
    const b = R.Stock.balance(rich, w.id, p.id);
    assert.ok(b >= -0.001, `${w.name} / ${p.name}: ${b}`);
  }
});

test("bogata baza: skany PZ / WZ dołączone do dokumentów, deterministyczna", () => {
  const scans = rich.operations.flatMap(o => (o.scans || []).map(s => Object.assign({ type: o.type }, s)));
  assert.ok(scans.length >= 200, `skanów: ${scans.length}`);
  assert.ok(scans.some(s => s.kind === "PZ") && scans.some(s => s.kind === "WZ"));
  assert.ok(scans.every(s => s.gen === true), "skany demonstracyjne oznaczone");
  const again = R.Seed.buildRich(TODAY);
  assert.equal(again.operations.length, rich.operations.length);
  assert.equal(again.operations[0].no, rich.operations[0].no);
});

test("Seed.sample: bogata baza tylko gdy włączona w konfiguracji", () => {
  const prev = globalThis.RIW_CONFIG.sampleRich;
  try {
    globalThis.RIW_CONFIG.sampleRich = false;
    assert.equal(R.Seed.sample(TODAY).warehouses.length, R.Seed.build(TODAY).warehouses.length);
    globalThis.RIW_CONFIG.sampleRich = true;
    assert.ok(R.Seed.sample(TODAY).warehouses.some(w => w.id === "wh_trz"));
  } finally { globalThis.RIW_CONFIG.sampleRich = prev; }
});

test("raport RiC PL: wiersze w układzie wzoru (81 kolumn, sekcje, przypadki)", () => {
  assert.equal(C.COLUMNS.length, 81);
  assert.equal(C.COLUMNS[0].c, "A");
  assert.equal(C.COLUMNS[80].c, "CC");
  const list = C.rows(rich, { from: "2026-09-01", to: TODAY });
  assert.ok(list.length >= 300, `wierszy: ${list.length}`);
  const cancelled = new Set(rich.operations.filter(o => o.status === "CANCELLED").map(o => o.id));
  for (const r of list) {
    assert.ok(C.CASES[r.caseNo], `przypadek ${r.caseNo}`);
    assert.equal(r.cells.B, "RIC PL");
    assert.ok(String(r.cells.A).startsWith(r.caseNo + ". "));
    assert.ok(!cancelled.has(r.opId), "anulowane pominięte");
    for (const k of Object.keys(r.cells)) assert.ok(C.COLUMNS.some(c => c.c === k), `kolumna ${k}`);
  }
  const cases = new Set(list.map(r => r.caseNo));
  // zakup materiału, skup leśny + zrębkowanie (własne / obce), sprzedaż bezpośrednia, zrębkowanie ze stanu, MM, towar, sprzedaż materiału
  for (const n of [1, 2, 3, 4, 5, 6, 9, 11, 12, 13, 14, 17, 18, 19, 20, 28]) assert.ok(cases.has(n), `przypadek ${n}`);
  const s = C.summary(list);
  assert.equal(s.rows, list.length);
  assert.ok(s.buyT > 0 && s.saleT > 0 && s.revenue > 0);
  assert.equal(s.byCase.reduce((a, b) => a + b.count, 0), list.length);
});

test("raport RiC PL: filtr magazynu i centra kosztów", () => {
  const all = C.rows(rich, { from: "2026-09-01", to: TODAY });
  const trz = C.rows(rich, { from: "2026-09-01", to: TODAY, whIds: ["wh_trz"] });
  assert.ok(trz.length > 0 && trz.length < all.length);
  assert.ok(trz.every(r => r.whId === "wh_trz" || r.toWhId === "wh_trz"));
  assert.equal(C.centerOf(rich, "wh_zab"), "5002");
  assert.equal(C.centerOf(rich, "wh_bra"), "5001");
  assert.equal(C.centerOf(rich, "wh_rok"), "5004");
  assert.equal(C.centerOf(rich, "wh_trz"), "5003");
});

test("raport RiC PL: arkusze XLSX (DATA, DANE (PL), Podsumowanie)", () => {
  const list = C.rows(rich, { from: "2026-11-01", to: "2026-11-30" });
  const sh = C.sheets(rich, list, {});
  assert.deepEqual(sh.map(x => x.name), ["DATA", "DANE (PL)", "Podsumowanie"]);
  assert.equal(sh[0].columns.length, 81);
  assert.equal(sh[0].rows.length, list.length);
  assert.equal(sh[0].freezeCols, 1);
  const bytes = Office.xlsx(sh, { title: "CEE" });
  const buf = Buffer.from(bytes);
  assert.equal(buf.slice(0, 2).toString("latin1"), "PK");
  assert.ok(buf.includes(Buffer.from("xl/worksheets/sheet1.xml")));
});

test("import kopii i przywrócenie danych zachowują wcześniejszą historię audytową", () => {
  let s = R.Seed.build("2026-09-23");
  const admin = s.users.find(u => u.role === "admin");
  const ctx = { user: admin, today: "2026-09-23", now: "2026-09-23T10:00:00.000Z" };
  const ids = s.audit.map(a => a.id);
  assert.ok(ids.length > 0);
  const backup = R.clone(s); backup.audit = [];
  let r = Service.run(s, "data.import", { state: backup }, ctx);
  assert.equal(r.res.ok, true, r.res.error);
  s = r.state || s;
  for (const id of ids) assert.ok(s.audit.some(a => a.id === id), `wpis ${id} zachowany`);
  assert.ok(s.audit.some(a => a.event === "import"));
  r = Service.run(s, "data.reset", {}, ctx);
  assert.equal(r.res.ok, true, r.res.error);
  s = r.state || s;
  for (const id of ids) assert.ok(s.audit.some(a => a.id === id), `wpis ${id} zachowany po przywróceniu`);
  assert.ok(s.audit.some(a => a.event === "reset"));
});
