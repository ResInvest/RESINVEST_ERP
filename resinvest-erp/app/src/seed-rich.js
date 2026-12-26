/* =========================================================================
   ResInvest ERP — warstwa S (cd.): bogate dane demonstracyjne
   buildRich(today) — trzy miesiące pracy czterech magazynów RiC PL
   (Zabrze, Brąszewice, Rokitki, Trzcianka): zakupy, rębanie własne i usługowe,
   sprzedaż z magazynu i bezpośrednia, przesunięcia MM, zakup centralny agropeletu,
   operacje dodatkowe, korekty, anulowania, plany, skany PZ / WZ.
   Każda operacja przechodzi przez silnik (commitOperation) — stany, numeracja,
   księga i dziennik audytu są spójne z regułami programu. Generator jest
   deterministyczny (stałe ziarno), więc ta sama data daje te same dane.
   Używane tylko w wersji demonstracyjnej (RIW_CONFIG.sampleRich).
   ========================================================================= */
(function (root) {
  "use strict";
  const RIW = root.RIW;
  const N_ = s => s;

  /** Kody centrów kosztów RiC PL (raport CEE) — 5000 = centrala (zakup centralny). */
  const CENTERS = { wh_zab: "5002", wh_bra: "5001", wh_rok: "5004", wh_trz: "5003" };

  /** Deterministyczny generator liczb pseudolosowych (mulberry32). */
  function prng(seed) {
    let a = seed >>> 0;
    const next = () => { a = (a + 0x6D2B79F5) >>> 0; let x = a; x = Math.imul(x ^ (x >>> 15), x | 1); x ^= x + Math.imul(x ^ (x >>> 7), x | 61); return ((x ^ (x >>> 14)) >>> 0) / 4294967296; };
    return {
      next,
      chance: p => next() < p,
      int: (lo, hi) => lo + Math.floor(next() * (hi - lo + 1)),
      pick: arr => arr[Math.floor(next() * arr.length)],
      step: (lo, hi, st) => lo + st * Math.floor(next() * (Math.floor((hi - lo) / st) + 1))
    };
  }
  const dec = (v, n) => String(Math.round(v * Math.pow(10, n || 1)) / Math.pow(10, n || 1)).replace(".", ",");

  /** Kartoteki uzupełnione o RiC Trzcianka, regionalnych dostawców i odbiorców oraz towary handlowe. */
  function extend(s) {
    s.warehouses.push({ id: "wh_trz", code: "TRZ", name: "RiC Trzcianka", address: "ul. Leśna 4, 64-980 Trzcianka", active: true });
    for (const w of s.warehouses) w.center = CENTERS[w.id] || "";
    const U = (id, email, name, role, whId, more) => {
      const [firstName, ...rest] = name.split(" ");
      return Object.assign({ id, login: email, email, name, firstName, lastName: rest.join(" "), role, whId, warehouseIds: [whId], status: "ACTIVE", active: true, lang: "", theme: "", notifyAllowed: [], notify: { events: [], email: true } }, more || {});
    };
    s.users.push(
      U("u_ktrz", "katarzyna.dabrowska@resinvest.group", "Katarzyna Dąbrowska", "kierownik", "wh_trz"),
      U("u_trz", "marcin.szymanski@resinvest.group", "Marcin Szymański", "magazynier", "wh_trz")
    );
    // kierownik Zabrza nadzoruje wszystkie magazyny w danych demonstracyjnych
    const kier = s.users.find(u => u.id === "u_kier"); if (kier) kier.warehouseIds = ["wh_zab", "wh_bra", "wh_rok", "wh_trz"];
    s.products.push(
      { id: "pr_pozost", code: "POZ-Z", name: "Pozostałości zrębowe (gałęziówka)", cat: "drewno", unit: "m3", active: true },
      { id: "pr_agropelet", code: "AGP", name: "Agropelet (pelet ze słomy)", cat: "agro", unit: "t", active: true },
      { id: "pr_slonecznik", code: "PSL", name: "Pelet z łuski słonecznika", cat: "agro", unit: "t", active: true }
    );
    s.partners.push(
      { id: "pa_ndl_zlo", name: "Nadleśnictwo Złoczew", role: "supplier", kind: "nadlesnictwo", lesnictwa: ["Brąszewice", "Kamionka", "Uników"], city: "Złoczew", active: true },
      { id: "pa_ndl_trz", name: "Nadleśnictwo Trzcianka", role: "supplier", kind: "nadlesnictwo", lesnictwa: ["Siedlisko", "Smolarnia", "Biała"], city: "Trzcianka", active: true },
      { id: "pa_ndl_kru", name: "Nadleśnictwo Krucz", role: "supplier", kind: "nadlesnictwo", lesnictwa: ["Wieleń", "Kamiennik"], city: "Krucz", active: true },
      { id: "pa_ndl_cho", name: "Nadleśnictwo Chocianów", role: "supplier", kind: "nadlesnictwo", lesnictwa: ["Rokitki", "Trzebnice", "Brunów"], city: "Chocianów", active: true },
      { id: "pa_lasopol", name: "Lasopol Usługi Leśne", role: "supplier", kind: "firma", city: "Sieradz", active: true },
      { id: "pa_agrohandel", name: "AgroPellet Handel sp. z o.o.", role: "supplier", kind: "firma", city: "Kutno", active: true },
      { id: "pa_ciep_sier", name: "Ciepłownia Sieradz", role: "buyer", city: "Sieradz", active: true },
      { id: "pa_ec_poz", name: "EC Poznań — biomasa", role: "buyer", city: "Poznań", active: true },
      { id: "pa_ciep_pila", name: "Ciepłownia Piła", role: "buyer", city: "Piła", active: true },
      { id: "pa_ec_leg", name: "EC Legnica", role: "buyer", city: "Legnica", active: true },
      { id: "pa_ciep_zg", name: "Ciepłownia Zielona Góra", role: "buyer", city: "Zielona Góra", active: true },
      { id: "pa_agro_odb", name: "Agroterm Lubin", role: "buyer", city: "Lubin", active: true }
    );
    s.carriers.push("Trans-Wielkopolska", "Lubtrans");
    const F = s.fleet;
    F.drivers.push(
      { id: "dr_szulc", name: "Grzegorz Szulc", phone: "600 222 333", whId: "wh_trz" },
      { id: "dr_baran", name: "Dariusz Baran", phone: "600 444 555", whId: "wh_bra" }
    );
    F.vehicles.push(
      { id: "ve_iveco", name: "Iveco S-Way — ruchoma podłoga", reg: "PCT 51K20", type: "ruchoma_podloga", status: "aktywny", driverId: "dr_szulc", whId: "wh_trz", body: "ruchoma_podloga", compartments: [{ name: "Naczepa", l: 13.6, w: 2.48, h: 2.9 }], capacityMP: 97.81 },
      { id: "ve_renault", name: "Renault T 480 — ruchoma podłoga", reg: "ESI 4M118", type: "ruchoma_podloga", status: "aktywny", driverId: "dr_baran", whId: "wh_bra", body: "ruchoma_podloga", compartments: [{ name: "Naczepa", l: 13.4, w: 2.45, h: 2.8 }], capacityMP: 91.92 },
      { id: "ve_ext_tw1", owner: "external", company: "Trans-Wielkopolska", name: "Scania — ruchoma podłoga", reg: "PCT 7H331", type: "ruchoma_podloga", status: "aktywny", driverId: "", driverName: "Jacek Bury", whId: "", body: "ruchoma_podloga", compartments: [{ name: "Naczepa", l: 13.4, w: 2.45, h: 2.8 }], capacityMP: 91.92 },
      { id: "ve_ext_lub1", owner: "external", company: "Lubtrans", name: "Volvo — ruchoma podłoga", reg: "DPL 30C77", type: "ruchoma_podloga", status: "aktywny", driverId: "", driverName: "Edward Sowa", whId: "", body: "ruchoma_podloga", compartments: [{ name: "Naczepa", l: 13.6, w: 2.48, h: 2.9 }], capacityMP: 97.81 }
    );
    F.operators.push({ id: "op_wrona", name: "Sebastian Wrona", phone: "601 777 888", whId: "wh_trz" });
    F.chippers.push({ id: "ch_musmax", name: "Musmax WT 10", owner: "own", status: "aktywny", operatorId: "op_wrona", whId: "wh_trz" });
  }

  /** Profil magazynu: dostawcy, odbiorcy, flota, przewoźnicy, typowe odległości. */
  const PROFILE = {
    wh_zab: { uid: "u_mag", kid: "u_kier", ndl: [["pa_ndl_rr", "Rudy Raciborskie"], ["pa_ndl_ryb", "Rybnik"]], firms: ["pa_lander", "pa_drwal", "pa_tartak"],
      buyers: ["pa_ec_zab", "pa_ec_kat", "pa_ciep_ryb", "pa_elektrownia"], own: ["ve_scania", "ve_volvo"], ext: [["ESI Logistics", "ESI 18734"], ["DAP Trans", "SZA 7K901"]], chipper: "ch_jenz", km: [18, 60] },
    wh_bra: { uid: "u_bra", kid: "u_kbra", ndl: [["pa_ndl_zlo", "Złoczew"]], firms: ["pa_lasopol", "pa_drwal"],
      buyers: ["pa_ciep_sier", "pa_ec_poz", "pa_ciep_ryb"], own: ["ve_renault"], ext: [["Transport Kowalski", "SPY 92FR"], ["DAP Trans", "SZA 7K902"]], chipper: "ch_biber", km: [15, 70] },
    wh_rok: { uid: "u_rok", kid: "u_krok", ndl: [["pa_ndl_cho", "Chocianów"]], firms: ["pa_lander"],
      buyers: ["pa_ec_leg", "pa_ciep_zg", "pa_agro_odb"], own: ["ve_daf"], ext: [["Lubtrans", "DPL 30C77"]], chipper: "ch_albach", km: [12, 55] },
    wh_trz: { uid: "u_trz", kid: "u_ktrz", ndl: [["pa_ndl_trz", "Trzcianka"], ["pa_ndl_kru", "Krucz"]], firms: ["pa_lasopol"],
      buyers: ["pa_ciep_pila", "pa_ec_poz"], own: ["ve_iveco"], ext: [["Trans-Wielkopolska", "PCT 7H331"]], chipper: "ch_musmax", km: [10, 50] }
  };
  const WH_IDS = ["wh_zab", "wh_bra", "wh_rok", "wh_trz"];

  function buildRich(today) {
    const S = RIW.Seed;
    const s = S.base();
    extend(s);
    const rnd = prng(20261001);
    const D = RIW.Dates;
    const start = D.addDays(today, -91);
    const user = id => s.users.find(u => u.id === id);
    let minute = 0;
    const ctx = (uid, date, over) => {
      minute = (minute + 17) % 540;
      const hh = String(6 + Math.floor(minute / 60)).padStart(2, "0"), mm = String(minute % 60).padStart(2, "0");
      return { user: Object.assign({}, user(uid), over || {}), today: date, now: `${date}T${hh}:${mm}:00.000Z`, source: N_("Dane przykładowe") };
    };
    const admin = (date, whId) => ctx("u_admin", date, { whId, warehouseIds: WH_IDS });

    // bilans otwarcia na początek okresu (ilości w jednostce magazynowej produktu)
    const BO = {
      wh_zab: [["pr_drewno", 420], ["pr_zr_lesna", 1800], ["pr_zr_inw", 150], ["pr_zr_tow", 320], ["pr_pks", 180], ["pr_pozost", 120]],
      wh_bra: [["pr_drewno", 360], ["pr_zr_lesna", 700], ["pr_pozost", 90]],
      wh_rok: [["pr_drewno", 260], ["pr_zr_lesna", 500], ["pr_agropelet", 120]],
      wh_trz: [["pr_drewno", 480], ["pr_zr_lesna", 700], ["pr_pozost", 160]]
    };
    for (const whId of WH_IDS) RIW.openingBalance(s, whId, start, BO[whId].filter(([p, q]) => q > 0 && RIW.byId(s.products, p)).map(([productId, qty]) => ({ productId, qty })), admin(start, whId));

    const log = [];   // operacje — do korekt i anulowań
    const recent = D.addDays(today, -21);   // powiadomienia tylko z ostatnich trzech tygodni (rozmiar bazy w przeglądarce)
    const commit = (uid, date, over, c0) => {
      const c = c0 || ctx(uid, date);
      const r = RIW.commitOperation(s, S.draftOf(date, over), c);
      if (!r.ok) return null;
      if (RIW.Notify && date >= recent) RIW.Notify.forOperation(s, r.op, "create", c);
      log.push(r.op);
      return r.op;
    };
    const stock = (whId, productId) => (RIW.Stock.byProduct(s, whId).get(productId) || 0);
    const kwNo = (() => { let n = 300; return date => `KW ${String(++n).padStart(4, "0")}/${date.slice(5, 7)}/${date.slice(0, 4)}`; })();
    // kwity wywozowe (rębanie w lesie): m³ z kwitów dzielone dokładnie na kursy — suma = drewno zużyte w produkcji
    const kwity = (n, m3, date) => { const per = Math.floor(m3 / n); return Array.from({ length: n }, (_, i) => ({ kwit: kwNo(date), kwitM3: String(i === n - 1 ? m3 - per * (n - 1) : per) })); };
    // ilość operacji dzielona na kursy bez zaokrągleń (ostatni kurs bierze resztę)
    const split = (total, n, i) => { const per = Math.floor(total / n); return i === n - 1 ? total - per * (n - 1) : per; };
    const ownRuns = (P, n, total, tPerUnit, kmLo, kmHi, kw) => {
      const km = String(rnd.int(kmLo, kmHi));
      return Array.from({ length: n }, (_, i) => { const q = split(total, n, i); return Object.assign({ vehicleId: P.own[i % P.own.length], driverId: "", km, rate: "5", qty: String(q), weightT: dec(q * tPerUnit * (0.95 + rnd.next() * 0.1)) }, kw ? kw[i] : {}); });
    };
    const extRuns = (P, n, total, tPerUnit, kmLo, kmHi, kw) => {
      const [company, reg] = rnd.pick(P.ext), km = String(rnd.int(kmLo, kmHi)), rate = rnd.pick(["5,50", "6", "6,20", "5,80"]);
      return { company, runCount: String(n), runs: Array.from({ length: n }, (_, i) => { const q = split(total, n, i); return Object.assign({ reg, driver: "", km, rate, freight: "", qty: String(q), weightT: dec(q * tPerUnit * (0.95 + rnd.next() * 0.1)) }, kw ? kw[i] : {}); }) };
    };

    // ---------------- dzień po dniu ----------------
    for (let date = D.addDays(start, 1); date <= today; date = D.addDays(date, 1)) {
      const wd = (new Date(date + "T00:00:00Z").getUTCDay() + 6) % 7;
      if (wd === 6) continue;                       // niedziela — bez pracy
      const saturday = wd === 5;
      for (const whId of WH_IDS) {
        const P = PROFILE[whId], wh = RIW.byId(s.warehouses, whId);
        if (saturday && !rnd.chance(0.25)) continue;
        // 1) zakup drewna z nadleśnictwa z rębaniem w lesie i wywozem zrębki na magazyn (PZ + RW + PW)
        if (rnd.chance(saturday ? 0.15 : 0.32)) {
          const [supplierId, ndl] = rnd.pick(P.ndl), sup = RIW.byId(s.partners, supplierId);
          const m3 = rnd.step(30, 80, 5), runs = Math.max(1, Math.round(m3 * 4 / 90)), each = m3 * 4, kw = kwity(runs, m3, date);
          const external = rnd.chance(0.3);
          const prodOver = { enabled: true, type: "lesna", ndl, lesnictwo: rnd.pick(sup.lesnictwa), kwit: kwNo(date), chipperId: external ? "ch_ext_drwal" : P.chipper };
          if (external) prodOver.chipRate = rnd.pick(["9", "10", "11"]);
          const tr = rnd.chance(0.65)
            ? { mode: "own", place: wh.name, own: { runCount: String(runs), runs: ownRuns(P, runs, each, 0.33, P.km[0], P.km[1], kw) } }
            : { mode: "external", place: wh.name, external: extRuns(P, runs, each, 0.33, P.km[0], P.km[1], kw) };
          commit(P.uid, date, {
            purchase: { supplierKind: "nadlesnictwo", supplierId, lesnictwo: prodOver.lesnictwo, basis: rnd.chance(0.6) ? "KZR" : "DEKL", productId: rnd.chance(0.85) ? "pr_drewno" : "pr_pozost", qty: String(m3), unit: "m3", price: String(rnd.int(205, 245)) },
            production: prodOver, transport: tr,
            extras: rnd.chance(0.12) ? [{ typeId: "xt_holowanie", vehicleId: P.own[0], cost: String(rnd.step(250, 600, 50)), desc: "Holowanie rębaka na składnicę" }] : undefined
          });
        }
        // 2) zakup drewna od firmy na stan magazynu (PZ)
        if (rnd.chance(saturday ? 0.08 : 0.16)) {
          const supplierId = rnd.pick(P.firms), m3 = rnd.step(15, 45, 5);
          commit(P.uid, date, {
            purchase: { supplierId, basis: rnd.chance(0.5) ? "KZR" : "DEKL", productId: "pr_drewno", qty: String(m3), unit: "m3", price: String(rnd.int(215, 250)) },
            transport: rnd.chance(0.5) ? { mode: "external", place: wh.name, external: { company: rnd.pick(P.ext)[0], reg: rnd.pick(P.ext)[1], km: String(rnd.int(20, 90)), includedInPrice: true } }
              : { mode: "own", place: wh.name, own: { vehicleId: P.own[0], km: String(rnd.int(P.km[0], P.km[1])), rate: "5", qty: String(m3), weightT: dec(m3 * 0.95) } }
          });
        }
        // 3) rębanie na placu: drewno ze stanu → zrębka na stan (RW + PW), rębak własny albo usługa
        if (!saturday && rnd.chance(0.38)) {
          const have = stock(whId, "pr_drewno");
          if (have >= 60) {
            const m3 = Math.min(have - 40, rnd.step(15, 50, 5)), external = rnd.chance(0.25);
            commit(P.uid, date, {
              type: "PRODUKCJA",
              production: { rawProductId: "pr_drewno", outProductId: "pr_zr_lesna", outQty: String(m3 * 4), chipperId: external ? "ch_ext_drwal" : P.chipper, chipRate: external ? rnd.pick(["9", "10", "11"]) : "0" },
              extras: rnd.chance(0.3) ? [{ typeId: "xt_ladowarka", qty: dec(rnd.int(5, 30) / 10), desc: "Załadunek rębaka" }] : undefined,
              notes: `Rębanie na placu — pryzma P${rnd.int(1, 6)}`
            });
          }
        }
        // 4) sprzedaż zrębki z magazynu (WZ) z transportem własnym albo zewnętrznym
        const sales = saturday ? (rnd.chance(0.2) ? 1 : 0) : (rnd.chance(0.45) ? 1 : 0) + (rnd.chance(0.08) ? 1 : 0);
        for (let k = 0; k < sales; k++) {
          const have = stock(whId, "pr_zr_lesna");
          if (have < 120) break;
          const runs = rnd.int(2, 4), each = rnd.step(80, 92, 2), qty = Math.min(runs * each, Math.floor(have - 20));
          const buyerId = rnd.pick(P.buyers), buyer = RIW.byId(s.partners, buyerId), wT = qty * (0.31 + rnd.next() * 0.06);
          const tr = rnd.chance(0.55)
            ? { mode: "external", place: buyer.name, external: extRuns(P, runs, qty, wT / qty, 20, 120) }
            : { mode: "own", place: buyer.name, own: { runCount: String(runs), runs: ownRuns(P, runs, qty, wT / qty, 20, 120, null) } };
          commit(P.uid, date, {
            type: "SPRZEDAZ",
            sale: { productId: "pr_zr_lesna", qty: String(qty), unit: "MP", buyerId, price: String(rnd.int(82, 98)), weightMode: "manual", weightManual: dec(wT) },
            transport: tr
          });
        }
        // 5) produkcja w lesie i sprzedaż bezpośrednia (bez zmiany stanu)
        if (!saturday && rnd.chance(0.06)) {
          const [, ndl] = rnd.pick(P.ndl), sup = RIW.byId(s.partners, P.ndl[0][0]), mp = rnd.step(180, 480, 60), buyerId = rnd.pick(P.buyers), nr = Math.ceil(mp / 90);
          commit(P.kid, date, {
            type: "SPRZEDAZ",
            production: { type: "lesna", ndl, lesnictwo: rnd.pick(sup.lesnictwa), kwit: kwNo(date), rawProductId: "pr_drewno", outProductId: "pr_zr_lesna", outQty: String(mp), chipperId: "ch_ext_drwal", chipRate: "10" },
            sale: { direct: true, buyerId, qtyMP: String(mp), price: String(rnd.int(84, 95)), priceUnit: "MP" },
            transport: { mode: "external", place: RIW.byId(s.partners, buyerId).name, external: extRuns(P, nr, mp, 0.34, 25, 90, kwity(nr, mp / 4, date)) }
          });
        }
        // 6) sprzedaż materiału (drewna) z magazynu — przypadek 28 raportu RiC PL
        if (!saturday && rnd.chance(0.04)) {
          const have = stock(whId, "pr_drewno");
          if (have > 40) {
            const m3 = rnd.step(10, 25, 5);
            commit(P.uid, date, {
              type: "SPRZEDAZ",
              sale: { productId: "pr_drewno", qty: String(m3), unit: "m3", buyerId: "pa_tartak", price: String(rnd.int(250, 280)), weightMode: "manual", weightManual: dec(m3 * 0.93) },
              transport: { mode: "external", place: "Tartak Beskid s.c.", external: { company: rnd.pick(P.ext)[0], reg: rnd.pick(P.ext)[1], km: String(rnd.int(40, 160)), freight: String(rnd.step(600, 1400, 50)) } }
            });
          }
        }
      }
      // 7) zakup centralny agropeletu / peletu ze słonecznika do RiC Rokitki (centrum 5000) — raz w tygodniu
      if (wd === 1 || (wd === 3 && rnd.chance(0.4))) {
        const pid = rnd.chance(0.7) ? "pr_agropelet" : "pr_slonecznik", t = rnd.step(24, 72, 24);
        commit("u_kier", date, {
          purchase: { supplierId: "pa_agrohandel", basis: "DEKL", productId: pid, qty: String(t), unit: "t", price: String(pid === "pr_agropelet" ? rnd.int(520, 580) : rnd.int(610, 660)) },
          transport: rnd.chance(0.7) ? { mode: "external", place: "RiC Rokitki", external: { company: "Lubtrans", runCount: String(t / 24), runs: Array.from({ length: t / 24 }, () => ({ reg: "DPL 30C77", driver: "Edward Sowa", km: "240", rate: "6,50", freight: "", qty: "24", weightT: "24" })) } }
            : { mode: "own", place: "RiC Rokitki", own: { runCount: String(t / 24), runs: Array.from({ length: t / 24 }, () => ({ vehicleId: "ve_daf", driverId: "", km: "240", rate: "5", qty: "24", weightT: "24" })) } },
          notes: "Zakup centralny — centrala RiC PL (5000)"
        }, ctx("u_kier", date, { whId: "wh_rok" }));
      }
      // 8) sprzedaż towaru (agropelet / pelet) z RiC Rokitki
      if (wd < 5 && rnd.chance(0.35)) {
        for (const pid of ["pr_agropelet", "pr_slonecznik"]) {
          const have = stock("wh_rok", pid);
          if (have < 24) continue;
          const t = Math.min(have, rnd.step(12, 24, 12)), buyerId = rnd.pick(["pa_agro_odb", "pa_ec_leg", "pa_ciep_zg"]), buyerName = RIW.byId(s.partners, buyerId).name;
          commit("u_rok", date, {
            type: "SPRZEDAZ",
            sale: { productId: pid, qty: String(t), unit: "t", buyerId, price: String(pid === "pr_agropelet" ? rnd.int(640, 700) : rnd.int(720, 780)) },
            transport: rnd.chance(0.5) ? { mode: "own", place: buyerName, own: { vehicleId: "ve_daf", km: String(rnd.int(30, 90)), rate: "5", qty: String(t), weightT: String(t) } }
              : { mode: "external", place: buyerName, external: { company: "Lubtrans", reg: "DPL 30C77", km: String(rnd.int(30, 90)), freight: String(rnd.step(400, 900, 50)) } }
          });
          break;
        }
      }
      // 9) przesunięcia międzymagazynowe (MM, dwuetapowe): zrębka własna i towar handlowy
      if (wd < 5 && rnd.chance(0.16)) {
        const routes = [["wh_zab", "wh_bra", 140], ["wh_trz", "wh_rok", 190], ["wh_bra", "wh_zab", 140], ["wh_zab", "wh_rok", 230]];
        const [from, to, km] = rnd.pick(routes);
        const pid = from === "wh_zab" && rnd.chance(0.35) ? "pr_zr_tow" : "pr_zr_lesna", have = stock(from, pid);
        if (have > 100) {
          const qty = Math.min(Math.floor(have - 20), rnd.step(80, 180, 10)), wT = qty * 0.33;
          const own = rnd.chance(0.5), P = PROFILE[from];
          const op = commit(PROFILE[from].kid, date, {
            type: "MM", mm: { fromWhId: from, productId: pid, qty: String(qty), unit: "MP", toWhId: to, weightMode: "manual", weightManual: dec(wT) },
            transport: own ? { mode: "own", place: RIW.byId(s.warehouses, to).name, own: { vehicleId: P.own[0], km: String(km), rate: "5", qty: String(qty), weightT: dec(wT) } }
              : { mode: "external", place: RIW.byId(s.warehouses, to).name, external: { company: rnd.pick(P.ext)[0], reg: rnd.pick(P.ext)[1], km: String(km), freight: String(Math.round(km * 6.2)) } }
          });
          // przyjęcie w magazynie docelowym tego samego albo następnego dnia (ostatnie MM zostaje „w drodze”)
          if (op && RIW.mmState(op) === "W_DRODZE" && date < today) {
            const rd = rnd.chance(0.5) ? date : D.addDays(date, 1), rq = rnd.chance(0.85) ? qty : qty - rnd.int(2, 6);
            const rc = ctx(PROFILE[to].uid, rd);
            const rr = RIW.receiveTransfer(s, op.id, Object.assign({ qty: String(rq), unit: "MP", date: rd, weightMode: "manual", weightManual: dec(rq * 0.33), note: `Kwit wagowy ${RIW.byId(s.warehouses, to).code} ${rd.slice(5).replace("-", "")}/1` }, rq !== qty ? { reason: "LOSS", note: "Ubytek na trasie — zrębka zawilgocona" } : {}), rc);
            if (rr.ok && RIW.Notify && rd >= recent) RIW.Notify.forOperation(s, rr.op, "mm-received", rc);
          }
        }
      }
    }

    // ---------------- korekty i anulowania (przez silnik, z powodem) ----------------
    const live = log.filter(o => { const cur = RIW.byId(s.operations, o.id); return cur && cur.status === "POSTED"; });
    const sales = live.filter(o => o.type === "SPRZEDAZ" && o.sale && !o.sale.direct && o.sale.unit === "MP");
    for (let i = 0; i < 6 && sales.length; i++) {
      const op = sales.splice(rnd.int(0, sales.length - 1), 1)[0], cur = RIW.byId(s.operations, op.id), cd = RIW.clone(cur.input);
      const q = Number(String(cd.sale.qty).replace(",", ".")), nq = Math.max(10, q - rnd.step(4, 12, 2));
      cd.sale.qty = String(nq); cd.sale.weightManual = dec(nq * 0.34);
      if (cd.transport && cd.transport.external && Array.isArray(cd.transport.external.runs)) { const r0 = cd.transport.external.runs; const per = Math.floor(nq / r0.length); r0.forEach((r, k) => { r.qty = String(k === r0.length - 1 ? nq - per * (r0.length - 1) : per); }); }
      if (cd.transport && cd.transport.own && Array.isArray(cd.transport.own.runs)) { const r0 = cd.transport.own.runs; const per = Math.floor(nq / r0.length); r0.forEach((r, k) => { r.qty = String(k === r0.length - 1 ? nq - per * (r0.length - 1) : per); }); }
      const cdate = D.addDays(op.date, 1) <= today ? D.addDays(op.date, 1) : op.date;
      const c = admin(cdate, op.whId);
      const r = RIW.correctOperation(s, op.id, cd, "ilość wg kwitu wagowego odbiorcy", c);
      if (r.ok && RIW.Notify) RIW.Notify.forOperation(s, r.op, "correction", c, { no: r.no, correction: r.correction });
    }
    // anulowanie: wydania z błędnym odbiorcą (zwrot na stan) i podwójnie wprowadzony zakup peletu
    const cancels = live.filter(o => o.type === "SPRZEDAZ" && o.sale && !o.sale.direct && RIW.byId(s.operations, o.id).status === "POSTED");
    for (let i = 0; i < 3 && cancels.length; i++) {
      const op = cancels.splice(rnd.int(0, cancels.length - 1), 1)[0], c = admin(op.date, op.whId), reason = "błędny odbiorca — dokument wystawiony ponownie";
      const r = RIW.cancelOperation(s, op.id, c, reason);
      if (r.ok && RIW.Notify && op.date >= recent) RIW.Notify.forOperation(s, r.op, "cancel", c, { reason });
    }
    const pel = live.filter(o => o.type === "ZAKUP" && o.purchase.productId === "pr_slonecznik").pop();
    if (pel && stock("wh_rok", "pr_slonecznik") >= pel.purchase.qty) {
      const c = admin(pel.date, "wh_rok"), reason = "pomyłka operatora — dostawa wprowadzona podwójnie";
      const r = RIW.cancelOperation(s, pel.id, c, reason);
      if (r.ok && RIW.Notify && pel.date >= recent) RIW.Notify.forOperation(s, r.op, "cancel", c, { reason });
    }

    // ---------------- skany PZ / WZ (metadane; obraz dokumentu generuje program) ----------------
    let scanNo = 0;
    for (const op0 of s.operations) {
      const op = op0;
      if (op.status === "CANCELLED") continue;
      const kinds = [];
      if (op.purchase) kinds.push("PZ");
      if (op.sale && !op.sale.direct) kinds.push("WZ");
      if (op.type === "MM") kinds.push("MM");
      if (op.production && op.production.kwit && scanNo % 3 === 0) kinds.push("KWIT");
      for (const kind of kinds) {
        if (rnd.chance(0.12)) continue;            // część dokumentów nie ma jeszcze skanu
        const id = "sc_demo" + String(++scanNo).padStart(5, "0");
        const file = `${RIW.scanFolder(op.date)}/${RIW.scanFileName(op, kind, id, "png")}`;
        const c = admin(op.date, op.whId);
        const r = RIW.Scans.attach(s, { opId: op.id, scan: { id, kind, type: "image/png", file, name: `${kind} ${op.no}.png`, size: 180000 + rnd.int(0, 90000) } }, c);
        if (r.ok && r.scan) { const cur = RIW.byId(s.operations, op.id); const sc = cur.scans.find(x => x.id === id); if (sc) sc.gen = true; }
      }
    }

    // ---------------- plany, plac, moduły ----------------
    s.plans = plans(s, start, today, rnd);
    S.sampleYard(s, today);
    if (RIW.Eudr) RIW.Eudr.sample(s, today);
    if (RIW.Orders) RIW.Orders.sample(s, today);
    if (RIW.Weigh) RIW.Weigh.sample(s, today);
    const readBefore = D.addDays(today, -5);
    for (const n of s.notices) if (n.ts.slice(0, 10) < readBefore) { n.read = true; n.readAt = n.ts; }
    s.meta.createdAt = new Date().toISOString();
    s.meta.lastMonthCheck = D.ym(today);
    s.meta.sample = true;
    s.meta.sampleRich = true;
    return s;
  }

  /** Plany zakupów [MP] — każdy magazyn, dni robocze całego okresu i dwa tygodnie naprzód. */
  function plans(s, start, today, rnd) {
    const out = [], ts = start + "T07:30:00.000Z";
    const by = { wh_zab: ["Anna Górska", "u_kier"], wh_bra: ["Tomasz Zając", "u_kbra"], wh_rok: ["Michał Lewandowski", "u_krok"], wh_trz: ["Katarzyna Dąbrowska", "u_ktrz"] };
    const base = { wh_zab: 120, wh_bra: 80, wh_rok: 60, wh_trz: 80 };
    const end = RIW.Dates.addDays(today, 14);
    for (let d = start; d <= end; d = RIW.Dates.addDays(d, 1)) {
      const wd = (new Date(d + "T00:00:00Z").getUTCDay() + 6) % 7;
      if (wd >= 5) continue;
      for (const whId of WH_IDS) {
        const [name, uid] = by[whId];
        out.push({ id: `pl_${whId}_${d}`, whId, date: d, planMP: base[whId] + 20 * rnd.int(-1, 2), note: "", version: 1, createdAt: ts, createdBy: name, updatedAt: ts, updatedBy: name, updatedById: uid });
      }
    }
    return out;
  }

  /** Dane przykładowe zgodnie z konfiguracją: bogate (wersja demonstracyjna) albo wzorcowe (szkolenie, testy). */
  function sample(today) {
    // sessionStorage „riw.sample” = „base” (jak „riw.today”: tylko dla testów w przeglądarce) — podstawowe dane przykładowe
    let base = false;
    try { base = typeof sessionStorage !== "undefined" && sessionStorage.getItem("riw.sample") === "base"; } catch (e) { /* brak dostępu */ }
    return (root.RIW_CONFIG && root.RIW_CONFIG.sampleRich === true && !base) ? buildRich(today) : RIW.Seed.build(today);
  }

  Object.assign(RIW.Seed, { buildRich, sample, CENTERS });
})(typeof globalThis !== "undefined" ? globalThis : this);
