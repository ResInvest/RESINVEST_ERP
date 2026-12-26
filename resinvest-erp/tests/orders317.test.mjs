/* Testy modułu „Zamówienia i zlecenia” (silnik):  node --test tests/orders317.test.mjs
   numeracja według rodzaju i miesiąca, pozycje i VAT, kwota słownie, nowy kontrahent dopisany do kartoteki w tej samej
   zmianie danych, szablony (wbudowane i własne), statusy i wersje po wysłaniu, anulowanie / usuwanie szkicu,
   realizacja z dokumentów zakupu, szkic z dokumentu zakupu / planu / kopii, papier firmowy (logo, walidacja),
   uprawnienia, izolacja magazynów, dziennik audytu. */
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
const O = R.Orders;

const TODAY = "2026-12-04";
const ctxOf = (s, uid) => ({ user: R.byId(s.users, uid), today: TODAY, now: TODAY + "T08:00:00.000Z" });
function run(s, uid, cmd, args) { const r = Service.run(s, cmd, args, ctxOf(s, uid)); return { s: r.state || s, res: r.res }; }
const must = (s, uid, cmd, args) => { const r = run(s, uid, cmd, args); assert.equal(r.res.ok, true, `${cmd}: ${r.res.error} ${JSON.stringify(r.res.errors || "")}`); return r; };
const base = () => R.Seed.build(TODAY);
const order = (over = {}) => Object.assign({ kind: "ZAM", templateId: "tpl_zam_drewno", whId: "wh_zab", partnerId: "pa_lander", lines: [{ name: "Drewno opałowe", productId: "pr_drewno", qty: "100", unit: "m3", price: "230,50", vat: "8" }] }, over);

test("kwota słownie i sumy VAT według stawek", () => {
  assert.equal(O.amountWords(1234.56), "tysiąc dwieście trzydzieści cztery złote 56/100");
  assert.equal(O.amountWords(1), "jeden złoty 00/100");
  assert.equal(O.amountWords(2000000.05), "dwa miliony złotych 05/100");
  assert.equal(O.amountWords(15), "piętnaście złotych 00/100");
  assert.equal(O.amountWords(22), "dwadzieścia dwa złote 00/100");
  const t = O.totals({ lines: [{ qty: 10, price: 100, vat: "23" }, { qty: 3, price: 33.33, vat: "8" }, { qty: 1, price: 50, vat: "zw" }] });
  assert.equal(t.net, 1149.99); assert.equal(t.vat, 238); assert.equal(t.gross, 1387.99);
  assert.deepEqual(t.rates.map(r => r.label).sort(), ["23%", "8%", "zw."]);
});

test("nowe zamówienie: numer ZAM/001/12/2026, treść z szablonu, sumy, dziennik; drugi rodzaj ma osobną numerację", () => {
  let s = base();
  const a = must(s, "u_kier", "order.save", order()); s = a.s;
  const o = a.res.order;
  assert.match(o.no, /^ZAM\/\d{3}\/12\/2026$/);
  assert.equal(o.status, "DRAFT"); assert.equal(o.title, "Zamówienie dostawy drewna"); assert.ok(o.conditions.length > 20);
  assert.equal(o.lines[0].price, 230.5); assert.equal(o.net, 23050); assert.equal(o.gross, 24894);
  const n1 = Number(o.no.split("/")[1]);
  const b = must(s, "u_kier", "order.save", order()); s = b.s;
  assert.equal(Number(b.res.order.no.split("/")[1]), n1 + 1);
  const z = must(s, "u_kier", "order.save", order({ kind: "ZLC", templateId: "tpl_zlc_transport", lines: [{ name: "Transport", qty: "2", unit: "kurs", price: "400", vat: "23" }] }));
  assert.match(z.res.order.no, /^ZLC\//);
  assert.ok(z.s.audit.some(x => x.entity === "order" && x.entityId === o.id));
  // walidacja
  const bad = run(s, "u_kier", "order.save", order({ partnerId: "", lines: [{ name: "", qty: "" }] }));
  assert.equal(bad.res.ok, false); assert.ok(bad.res.errors.lines && bad.res.errors.partnerId);
  assert.equal(run(s, "u_kier", "order.save", order({ lines: [{ name: "X", qty: "-1" }] })).res.ok, false);
});

test("nowy kontrahent: zapisany w dokumencie albo dopisany do kartoteki (bez duplikatów)", () => {
  let s = base();
  const p0 = s.partners.length;
  const a = must(s, "u_kier", "order.save", order({ partnerId: "", party: { name: "Transport Testowy sp. z o.o.", nip: "6340000002", email: "biuro@example.com" } }));
  assert.equal(a.s.partners.length, p0); assert.equal(a.res.order.party.name, "Transport Testowy sp. z o.o.");
  const b = must(a.s, "u_kier", "order.save", order({ partnerId: "", party: { name: "Nowy Dostawca", nip: "6341111117" }, saveParty: true }));
  assert.equal(b.s.partners.length, p0 + 1);
  const np = b.s.partners.find(p => p.name === "Nowy Dostawca");
  assert.equal(b.res.order.partnerId, np.id); assert.equal(np.role, "supplier");
  assert.equal(run(b.s, "u_kier", "order.save", order({ partnerId: "", party: { name: "nowy dostawca" }, saveParty: true })).res.ok, false, "duplikat");
  assert.equal(run(s, "u_kier", "order.save", order({ partnerId: "", party: { name: "X", nip: "123" } })).res.ok, false, "NIP");
});

test("statusy: wystawienie, wysłanie, zmiana po wysłaniu wymaga powodu (nowa wersja), anulowanie, usunięcie tylko szkicu", () => {
  let s = base();
  const a = must(s, "u_kier", "order.save", order()); s = a.s; const id = a.res.order.id;
  assert.equal(run(s, "u_kier", "order.status", { id, status: "CONFIRMED" }).res.ok, false, "przejście niedozwolone");
  s = must(s, "u_kier", "order.status", { id, status: "ISSUED" }).s;
  assert.equal(run(s, "u_kier", "order.status", { id, status: "DELETE" }).res.ok, false, "wystawionego się nie usuwa");
  s = must(s, "u_kier", "order.status", { id, status: "SENT", to: "biuro@lander.pl" }).s;
  assert.equal(run(s, "u_kier", "order.save", { id, notes: "zmiana" }).res.ok, false, "bez powodu");
  const v = must(s, "u_kier", "order.save", { id, notes: "zmiana", reason: "korekta ceny po rozmowie" }); s = v.s;
  assert.equal(v.res.order.version, 2);
  assert.equal(run(s, "u_kier", "order.status", { id, status: "CANCELLED" }).res.ok, false, "powód anulowania");
  s = must(s, "u_kier", "order.status", { id, status: "CANCELLED", reason: "rezygnacja dostawcy" }).s;
  assert.equal(run(s, "u_kier", "order.save", { id, notes: "x", reason: "xxxxxx" }).res.ok, false, "anulowanego się nie zmienia");
  const d = must(s, "u_kier", "order.save", order()); s = d.s;
  const n = s.orders.length;
  s = must(s, "u_kier", "order.status", { id: d.res.order.id, status: "DELETE" }).s;
  assert.equal(s.orders.length, n - 1);
  assert.ok(s.audit.some(x => x.entity === "order" && /usunięcie szkicu/.test(x.action)));
});

test("realizacja: powiązanie z dokumentem zakupu, procent i status, brak podwójnego powiązania", () => {
  let s = base();
  const pz = s.operations.find(o => o.type === "ZAKUP" && o.whId === "wh_zab" && o.input.purchase.productId === "pr_drewno");
  const q = O.opQty(s, pz).qty;
  const a = must(s, "u_kier", "order.save", order({ lines: [{ name: "Drewno", productId: "pr_drewno", qty: String(q * 2), unit: "m3", price: "200", vat: "8" }] })); s = a.s;
  const id = a.res.order.id;
  assert.equal(run(s, "u_kier", "order.link", { id, opId: pz.id }).res.ok, false, "szkic");
  s = must(s, "u_kier", "order.status", { id, status: "ISSUED" }).s;
  const l = must(s, "u_kier", "order.link", { id, opId: pz.id }); s = l.s;
  assert.equal(l.res.realization.pct, 50); assert.equal(l.res.order.status, "PARTIAL");
  assert.equal(run(s, "u_kier", "order.link", { id, opId: pz.id }).res.ok, false);
  const b = must(s, "u_kier", "order.save", order()); s = must(b.s, "u_kier", "order.status", { id: b.res.order.id, status: "ISSUED" }).s;
  assert.equal(run(s, "u_kier", "order.link", { id: b.res.order.id, opId: pz.id }).res.ok, false, "dokument już w innym zamówieniu");
  s = must(s, "u_kier", "order.link", { id, opId: pz.id, remove: true }).s;
  assert.equal(R.byId(s.orders, id).status, "CONFIRMED");
});

test("szkic z dokumentu zakupu, z planu dnia i kopia — bez ponownego wpisywania", () => {
  let s = base();
  const pz = s.operations.find(o => o.type === "ZAKUP" && o.whId === "wh_zab");
  const a = must(s, "u_kier", "order.from", { from: { kind: "op", id: pz.id } }); s = a.s;
  assert.equal(a.res.order.partnerId, pz.input.purchase.supplierId); assert.match(a.res.order.reference, new RegExp(pz.no.replace(/\//g, "\\/")));
  assert.equal(a.res.order.lines[0].qty, O.opQty(s, pz).qty);
  const pl = s.plans.find(p => p.whId === "wh_zab");
  const b = run(s, "u_kier", "order.from", { from: { kind: "plan", id: pl.id } });
  assert.equal(b.res.ok, true); assert.equal(b.res.needsPartner, true); assert.equal(b.res.draft.lines[0].qty, pl.planMP);
  const c = must(s, "u_kier", "order.from", { from: { kind: "plan", id: pl.id }, partnerId: "pa_agro" });
  assert.equal(c.res.order.deliveryFrom, pl.date);
  const d = must(c.s, "u_kier", "order.from", { from: { kind: "copy", id: a.res.order.id } });
  assert.notEqual(d.res.order.no, a.res.order.no); assert.equal(d.res.order.status, "DRAFT"); assert.deepEqual(d.res.order.lines, a.res.order.lines);
});

test("szablony: wbudowane, własne (dodaj / zmień / usuń), bez duplikatów nazw", () => {
  let s = base();
  assert.equal(O.templates(s).filter(t => t.builtin).length, 5);
  const a = must(s, "u_kier", "order.template", { kind: "ZLC", name: "Zlecenie załadunku wagonów", title: "Zlecenie załadunku", intro: "Zlecamy załadunek.", conditions: "1. BHP.", payDays: "7", lines: [{ name: "Załadunek wagonu", unit: "szt.", vat: "23" }] }); s = a.s;
  const tid = a.res.template.id;
  assert.equal(O.templates(s).length, 6);
  const o = must(s, "u_kier", "order.save", order({ kind: "ZLC", templateId: tid, lines: [{ name: "Załadunek wagonu", qty: "20", unit: "szt.", price: "150", vat: "23" }] }));
  assert.equal(o.res.order.title, "Zlecenie załadunku"); assert.equal(o.res.order.payDays, 7);
  assert.equal(run(s, "u_kier", "order.template", { kind: "ZAM", name: "zlecenie załadunku wagonów" }).res.ok, false);
  assert.equal(run(s, "u_kier", "order.template", { id: "tpl_zam_drewno", kind: "ZAM", name: "X" }).res.ok, false, "wbudowany");
  s = must(s, "u_kier", "order.template", { id: tid, remove: true }).s;
  assert.equal(O.templates(s).length, 5);
});

test("papier firmowy: dane, logo (typ i rozmiar), tylko administrator", () => {
  let s = base();
  const logo = "data:image/png;base64," + Buffer.from("PNG").toString("base64");
  assert.equal(run(s, "u_kier", "letterhead.save", { company: "X" }).res.code, "FORBIDDEN");
  const a = must(s, "u_admin", "letterhead.save", { company: "ResInvest Sp. z o.o.", address: "ul. Testowa 1", city: "Zabrze", nip: "6340000002", account: "PL61 1090 1014 0000 0712 1981 2874", email: "biuro@resinvest.group", color: "#1f6f43", logo });
  assert.equal(a.res.letterhead.logo, logo);
  assert.equal(run(s, "u_admin", "letterhead.save", { logo: "data:text/html;base64,PHNjcmlwdD4=" }).res.ok, false);
  assert.equal(run(s, "u_admin", "letterhead.save", { logo: "data:image/png;base64," + "A".repeat(700000) }).res.ok, false);
  assert.equal(run(s, "u_admin", "letterhead.save", { color: "red" }).res.ok, false);
  const au = a.s.audit.slice(-1)[0];
  assert.equal(au.after.logo, "(logo)", "logo nie trafia w całości do dziennika");
  // nowe zamówienie przejmuje osobę podpisującą i miejscowość z papieru firmowego
  s = must(a.s, "u_admin", "letterhead.save", { signer: "Jan Kowalski", signerTitle: "Prezes Zarządu" }).s;
  const o = must(s, "u_kier", "order.save", order()).res.order;
  assert.equal(o.signer, "Jan Kowalski"); assert.equal(o.place, "Zabrze");
});

test("uprawnienia i izolacja magazynów", () => {
  const s = base();
  assert.equal(run(s, "u_view", "order.save", order()).res.code, "FORBIDDEN");
  assert.equal(run(s, "u_mag", "order.save", order()).res.code, "FORBIDDEN", "magazynier domyślnie bez wystawiania");
  assert.equal(run(s, "u_kbra", "order.save", order()).res.ok, false, "kierownik innego magazynu");
  assert.ok(R.can(R.byId(s.users, "u_kier"), "orders.edit"));
  const v = Service.project(s, R.byId(s.users, "u_kbra"));
  assert.equal(v.orders.filter(o => o.whId === "wh_zab").length, 0);
  assert.ok(s.orders.length >= 2 && s.orders.every(o => o.demo));
});

test("układy wydruku i pola wzorów firmy; papier firmowy domyślny z konfiguracji", () => {
  let s = base();
  const a = must(s, "u_kier", "order.save", order({ templateId: "tpl_zam_zrebka", validTo: "2026-12-31", tolerance: "+/-10%", lines: [{ name: "Zrębka drzewna", qty: "500", unit: "MP", price: "85", vat: "8" }] }));
  const o = a.res.order;
  assert.equal(o.layout, "zamowienie"); assert.equal(o.subject, "Zrębka drzewna"); assert.match(o.measure, /Pomiar na podstawie dokumentacji/); assert.equal(o.tolerance, "+/-10%");
  assert.equal(O.unitLabel("MP"), "mp"); assert.equal(O.layoutOf({ kind: "ZLC" }), "zlecenie");
  const z = must(s, "u_kier", "order.save", order({ kind: "ZLC", templateId: "tpl_zlc_transport", shortDesc: "Przewóz PKS", cargo: "PKS", routeFrom: "Zabrze", routeTo: "Chorzów", loadingTerms: "Listopad 2026", partyContact: "+48 500 000 000", lines: [{ name: "Zabrze - Chorzów", qty: "1", unit: "fracht", price: "900", vat: "23" }] })).res.order;
  assert.equal(z.layout, "zlecenie"); assert.equal(z.payBasis, "wystawienia"); assert.equal(z.cargo, "PKS");
  assert.equal(run(s, "u_kier", "order.save", order({ layout: "zly" })).res.ok, false);
  const L = O.letterhead(s);
  assert.equal(L.company, "ResInvest Commodities PL S.A."); assert.equal(L.nip, "2060002073"); assert.match(L.court, /Sąd Rejonowy Katowice/);
  const b = must(s, "u_admin", "letterhead.save", { company: "Firma X", banner: "data:image/jpeg;base64,/9j/AAAA" }).s;
  assert.equal(O.letterhead(b).company, "Firma X"); assert.equal(O.letterhead(b).corrAddress, L.corrAddress, "pozostałe dane z wartości domyślnych");
  assert.equal(run(s, "u_admin", "letterhead.save", { banner: "data:image/svg+xml;base64,PHN2Zz4=" }).res.ok, false);
  assert.equal(b.audit.slice(-1)[0].after.banner, "(nagłówek)");
});
