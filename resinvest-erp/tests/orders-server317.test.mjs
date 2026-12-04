/* Zamówienia i zlecenia na serwerze (Store, baza SQLite):  node --test tests/orders-server317.test.mjs
   zapis kolekcji orders wierszami, papier firmowy w konfiguracji, nowy kontrahent dopisany w tej samej transakcji,
   odtworzenie po ponownym otwarciu bazy, spójny dziennik, widok użytkownika innego magazynu. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { Store, R, ROWS, Service } from "../server/core.mjs";

const cfgOf = dir => ({ dataDir: dir, backupDir: join(dir, "backups"), backup: { hour: 2, keepDays: 30 }, todayOverride: "2026-12-04" });
const ok = (r, what) => { assert.equal(r.ok, true, `${what}: ${r.error || JSON.stringify(r.errors || r)}`); return r; };
const count = dir => { const db = new DatabaseSync(join(dir, "resinvest.sqlite"), { readOnly: true }); try { return db.prepare("SELECT COUNT(*) AS n FROM rows WHERE coll = 'orders'").get().n; } finally { db.close(); } };

test("serwer: zamówienia w wierszach bazy, papier firmowy, nowy kontrahent w jednej transakcji, stan po ponownym otwarciu", () => {
  const dir = mkdtempSync(join(tmpdir(), "riw-orders-"));
  try {
    assert.ok(ROWS.includes("orders"));
    let s = new Store(cfgOf(dir));
    ok(s.setup({ name: "Administrator Testowy", email: "magazyn@resinvest.group", password: "Biomasa2026", sample: true }), "setup");
    const ex = (uid, cmd, args) => s.execute(uid, cmd, Object.assign({ source: "Zamówienia i zlecenia" }, args), "pl");
    assert.equal(count(dir), s.state.orders.length); assert.ok(s.state.orders.length >= 2);
    ok(ex("u_admin", "letterhead.save", { company: "RESINVEST Sp. z o.o.", city: "Zabrze", nip: "6340000002" }), "papier firmowy");
    const p0 = s.state.partners.length;
    const o = ok(ex("u_kier", "order.save", { kind: "ZLC", templateId: "tpl_zlc_transport", whId: "wh_zab", partnerId: "", party: { name: "Przewozy Serwer", nip: "6341111117" }, saveParty: true,
      lines: [{ name: "Transport", qty: "3", unit: "kurs", price: "450", vat: "23" }] }), "zlecenie").order;
    assert.equal(s.state.partners.length, p0 + 1);
    ok(ex("u_kier", "order.status", { id: o.id, status: "ISSUED" }), "wystawienie");
    const pz = s.state.operations.find(x => x.type === "ZAKUP" && x.whId === "wh_zab");
    const z = ok(ex("u_kier", "order.from", { from: { kind: "op", id: pz.id } }), "z dokumentu zakupu").order;
    assert.equal(z.sourceRef.id, pz.id);
    assert.ok(Object.isFrozen(R.byId(s.state.orders, o.id)), "rekordy serwera zamrożone");
    assert.equal(Service.project(s.state, R.byId(s.state.users, "u_kbra")).orders.filter(x => x.whId === "wh_zab").length, 0);
    const snap = JSON.stringify(s.state.orders), lh = JSON.stringify(s.state.config.letterhead);
    s.close();
    s = new Store(cfgOf(dir));
    assert.equal(JSON.stringify(s.state.orders), snap);
    assert.equal(JSON.stringify(s.state.config.letterhead), lh);
    assert.ok(s.state.partners.some(p => p.name === "Przewozy Serwer"));
    assert.equal(s.integrity.ok, true);
    s.close();
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
