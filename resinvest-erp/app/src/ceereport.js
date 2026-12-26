/* =========================================================================
   ResInvest ERP — warstwa R: raport grupy RiC (CEE delivery system) dla RiC PL
   Układ arkusza „DATA” (81 kolumn A–CC, sekcje PURCHASE / PRODUCTION / SALES)
   zgodny z wzorem grupy „CEE_delivery_system_excel_v3_1.xlsx”.
   * operacja magazynowa → wiersz przypadku biznesowego (numeracja wzoru:
     1–10 zakup / rębanie w lesie, 11–12 rębanie na magazynie, 13–16 MM,
     17–18 zakup centralny towaru, 19–20 sprzedaż towaru, 26–27 inwentaryzacja,
     28 sprzedaż materiału; 29–30 sprzedaż zrębki własnej z magazynu — poza wzorem),
   * ilości w tonach z dokumentów (waga z kwitów; bez wagi — przelicznik),
     ilości i jednostki rzeczywiste obok (MP / m³ / t), waluta PLN,
   * operacje anulowane pomijane; skorygowane — wartości po korekcie.
   Bez DOM — działa w przeglądarce, na serwerze i w testach.
   ========================================================================= */
(function (root) {
  "use strict";
  const RIW = root.RIW;
  const N_ = s => s;

  /** Kolumny arkusza DATA: litera, sekcja (P zakup, R produkcja, S sprzedaż), pole opcjonalne, nagłówek wzoru, nagłówek polski, szerokość. */
  const COLUMNS = [
    ["A", "", 0, "BUSINESS CASES", "Przypadek biznesowy", 47.9], ["B", "", 0, "Country (RIC entity)", "Kraj (spółka RIC)", 15.4],
    ["C", "P", 0, "Date", "Data", 15.3], ["D", "P", 0, "Supplier", "Dostawca", 24], ["E", "P", 0, "Center", "Centrum", 13.7], ["F", "P", 0, "Type", "Rodzaj", 19],
    ["G", "P", 0, "Commodity", "Towar", 20.3], ["H", "P", 0, "Purchase price (transaction amount)", "Cena zakupu (kwota transakcji) / t", 16], ["I", "P", 0, "Purchase price - currency", "Cena zakupu — waluta", 13],
    ["J", "P", 0, "Purchase price (local amount)", "Cena zakupu (kwota lokalna) / t", 13], ["K", "P", 0, "Volume (t)", "Ilość (t)", 12], ["L", "P", 0, "Volume of purchase", "Ilość zakupu", 13],
    ["M", "P", 0, "Unit of actual purchase", "Jednostka zakupu", 13.3], ["N", "P", 1, "Heating value (GJ/t)", "Wartość opałowa (GJ/t)", 15.4], ["O", "P", 0, "Total Costs (transaction amount)", "Koszt razem (kwota transakcji)", 14],
    ["P", "P", 0, "Total Costs (local amount)", "Koszt razem (kwota lokalna)", 14], ["Q", "P", 0, "Transportation (company)", "Transport (firma)", 27.7], ["R", "P", 0, "Transportation (costs) - transaction amount", "Transport — koszt (kwota transakcji)", 21],
    ["S", "P", 0, "Transportation (costs) - currency", "Transport — waluta", 13], ["T", "P", 0, "Transportation (costs) - local amount", "Transport — koszt (kwota lokalna)", 13], ["U", "P", 1, "Additional costs (transaction amount)", "Koszty dodatkowe (kwota transakcji)", 13],
    ["V", "P", 1, "Additional costs - currency", "Koszty dodatkowe — waluta", 13], ["W", "P", 1, "Additional costs (local amount)", "Koszty dodatkowe (kwota lokalna)", 13], ["X", "P", 1, "SPZ transportation", "Nr rej. pojazdu", 19],
    ["Y", "P", 1, "Distance (km)", "Odległość (km)", 13], ["Z", "P", 0, "Place of loading", "Miejsce załadunku", 22], ["AA", "P", 1, "Delivery note", "Dokument dostawy (kwit)", 16],
    ["AB", "P", 1, "Declaration", "Podstawa (KZR / deklaracja)", 15.6], ["AC", "P", 1, "Order number Commodity", "Nr zamówienia towaru", 13], ["AD", "P", 0, "Storage", "Magazyn", 30],
    ["AE", "P", 0, "Transaction Type", "Rodzaj transakcji", 22], ["AF", "P", 1, "Invoice number commodity", "Nr faktury (towar)", 15.7], ["AG", "P", 1, "Invoice number transportation", "Nr faktury (transport)", 15.6],
    ["AH", "P", 1, "Order number transportation", "Nr zlecenia transportu", 13], ["AI", "P", 1, "Collection point – scope of KZR", "Punkt odbioru — zakres KZR", 18],
    ["AJ", "R", 0, "Date of chipping", "Data rębania", 13], ["AK", "R", 0, "Center", "Centrum", 13], ["AL", "R", 0, "Volume of material used (t)", "Zużyty materiał (t)", 19.6],
    ["AM", "R", 0, "Commodity", "Materiał", 23.4], ["AN", "R", 0, "Storage of material", "Magazyn materiału", 25], ["AO", "R", 0, "Volume of woodchips produced (t)", "Wyprodukowana zrębka (t)", 22.6],
    ["AP", "R", 0, "Storage of Production", "Magazyn produkcji", 25.7], ["AQ", "R", 0, "Commodity", "Produkt", 13], ["AR", "R", 0, "Transaction Type", "Rodzaj transakcji", 20],
    ["AS", "R", 0, "Woodchipping external - company", "Rębanie zewnętrzne — firma", 22], ["AT", "R", 0, "Woodchiping (external costs) - transaction amount", "Rębanie zewnętrzne — koszt (kwota transakcji)", 26.7],
    ["AU", "R", 0, "Woodchiping (external costs) - currency", "Rębanie zewnętrzne — waluta", 23.1], ["AV", "R", 0, "Woodchiping (external costs) - local amount", "Rębanie zewnętrzne — koszt (kwota lokalna)", 22.1],
    ["AW", "R", 1, "Invoice number (chipping)", "Nr faktury (rębanie)", 26.7],
    ["AX", "S", 0, "Date of sales", "Data sprzedaży", 16.7], ["AY", "S", 0, "Storage", "Magazyn", 26], ["AZ", "S", 0, "Center", "Centrum", 12], ["BA", "S", 0, "Type", "Rodzaj", 17.4],
    ["BB", "S", 0, "Commodity", "Towar", 15.7], ["BC", "S", 0, "Customer", "Odbiorca", 24], ["BD", "S", 1, "Order number (commodity)", "Nr zamówienia (towar)", 13], ["BE", "S", 0, "Place of delivery", "Miejsce dostawy", 22],
    ["BF", "S", 0, "Volume sold in tonnes", "Sprzedano (t)", 22.7], ["BG", "S", 1, "Volume sold in GJ", "Sprzedano (GJ)", 18], ["BH", "S", 0, "Volume of actual sales", "Ilość sprzedaży", 13],
    ["BI", "S", 0, "Unit price of actual sales - transaction amount", "Cena jednostkowa (kwota transakcji)", 17.4], ["BJ", "S", 0, "Unit price of actual sales - currency", "Cena jednostkowa — waluta", 16.3],
    ["BK", "S", 0, "Unit price of actual sales - local amount", "Cena jednostkowa (kwota lokalna)", 15.4], ["BL", "S", 0, "Unit of sales", "Jednostka sprzedaży", 11.4], ["BM", "S", 0, "Total Revenues - transaction amount", "Przychód razem (kwota transakcji)", 15],
    ["BN", "S", 0, "Total Revenues - local amount", "Przychód razem (kwota lokalna)", 13], ["BO", "S", 1, "Additional Revenues - transaction amount", "Przychody dodatkowe (kwota transakcji)", 17.6],
    ["BP", "S", 1, "Additional Revenues - currency", "Przychody dodatkowe — waluta", 15], ["BQ", "S", 1, "Additional Revenues - local amount", "Przychody dodatkowe (kwota lokalna)", 13], ["BR", "S", 1, "Heating value", "Wartość opałowa (GJ/t)", 16.4],
    ["BS", "S", 1, "Humidity", "Wilgotność", 15.6], ["BT", "S", 0, "Transportation - company", "Transport (firma)", 22], ["BU", "S", 0, "Transportation costs - transaction amount", "Transport — koszt (kwota transakcji)", 16.7],
    ["BV", "S", 0, "Transportation costs - currency", "Transport — waluta", 15.1], ["BW", "S", 0, "Transportation costs - local amount", "Transport — koszt (kwota lokalna)", 14.4], ["BX", "S", 1, "Additional costs", "Koszty dodatkowe", 13],
    ["BY", "S", 1, "SPZ transportation", "Nr rej. pojazdu", 13], ["BZ", "S", 1, "Invoice number", "Nr faktury", 15.7], ["CA", "S", 1, "Invoice number Transportation", "Nr faktury (transport)", 16.3],
    ["CB", "S", 1, "Order number (transportation)", "Nr zlecenia transportu", 13], ["CC", "S", 0, "Transaction Type", "Rodzaj transakcji", 22.1]
  ].map(([c, sec, opt, en, pl, w]) => ({ c, sec, opt: !!opt, en, pl, w }));
  const SECTIONS = { P: "PURCHASE", R: "PRODUCTION", S: "SALES" };

  /**
   * Przypadki biznesowe (numeracja wzoru grupy). en — opis wzoru (arkusz DATA), pl — opis w programie.
   * {wh} = magazyn z centrum, {from}/{to} = magazyny MM.
   */
  const CASES = {
    1: { en: "Purchase of material for stock, own transportation", pl: N_("Zakup materiału na magazyn, transport własny") },
    2: { en: "Purchase of material for stock, external transportation", pl: N_("Zakup materiału na magazyn, transport zewnętrzny") },
    3: { en: "Purchase of material in the forest and chipping with our own chipper, delivered to stock as an own-produced product, own transportation", pl: N_("Zakup materiału w lesie, rębanie rębakiem własnym, zrębka na magazyn, transport własny") },
    4: { en: "Purchase of material in the forest and chipping with an external chipper, delivered to stock as an own-produced product, own transportation", pl: N_("Zakup materiału w lesie, rębanie rębakiem zewnętrznym, zrębka na magazyn, transport własny") },
    5: { en: "Purchase of material in the forest and chipping with our own chipper, delivered to stock as an own-produced product, external transportation", pl: N_("Zakup materiału w lesie, rębanie rębakiem własnym, zrębka na magazyn, transport zewnętrzny") },
    6: { en: "Purchase of material in the forest and chipping with an external chipper, delivered to stock as an own-produced product, external transportation", pl: N_("Zakup materiału w lesie, rębanie rębakiem zewnętrznym, zrębka na magazyn, transport zewnętrzny") },
    7: { en: "Material chipped in the forest with our own chipper, delivered directly to the customer, external transportation", pl: N_("Rębanie w lesie rębakiem własnym, dostawa bezpośrednio do odbiorcy, transport zewnętrzny") },
    8: { en: "Material chipped in the forest with our own chipper, delivered directly to the customer, own transportation", pl: N_("Rębanie w lesie rębakiem własnym, dostawa bezpośrednio do odbiorcy, transport własny") },
    9: { en: "Material chipped in the forest with an external chipper, delivered directly to the customer, external transportation", pl: N_("Rębanie w lesie rębakiem zewnętrznym, dostawa bezpośrednio do odbiorcy, transport zewnętrzny") },
    10: { en: "Material chipped in the forest with an external chipper, delivered directly to the customer, own transportation", pl: N_("Rębanie w lesie rębakiem zewnętrznym, dostawa bezpośrednio do odbiorcy, transport własny") },
    11: { en: "Chipping of material held in stock using our own chipper, and storage of the wood chips", pl: N_("Rębanie materiału z magazynu rębakiem własnym, zrębka na magazyn") },
    12: { en: "Chipping of material held in stock using an external chipper, and storage of the wood chips", pl: N_("Rębanie materiału z magazynu rębakiem zewnętrznym, zrębka na magazyn") },
    13: { en: "Transfer of wood chips (own-produced product) between warehouses, own transportation", pl: N_("Przesunięcie zrębki własnej produkcji między magazynami, transport własny") },
    14: { en: "Transfer of wood chips (own-produced product) between warehouses, external transportation", pl: N_("Przesunięcie zrębki własnej produkcji między magazynami, transport zewnętrzny") },
    15: { en: "Transfer of wood chips (trading goods) between warehouses, own transportation", pl: N_("Przesunięcie zrębki (towar handlowy) między magazynami, transport własny") },
    16: { en: "Transfer of wood chips (trading goods) between warehouses, external transportation", pl: N_("Przesunięcie zrębki (towar handlowy) między magazynami, transport zewnętrzny") },
    17: { en: "Purchased goods delivered to a warehouse in Poland, external transportation", pl: N_("Zakup towaru dostarczonego do magazynu w Polsce, transport zewnętrzny") },
    18: { en: "Purchased goods delivered to a warehouse in Poland, own transportation", pl: N_("Zakup towaru dostarczonego do magazynu w Polsce, transport własny") },
    19: { en: "Sale of goods from a warehouse in Poland, external transportation", pl: N_("Sprzedaż towaru z magazynu w Polsce, transport zewnętrzny") },
    20: { en: "Sale of goods from a warehouse in Poland, own transportation", pl: N_("Sprzedaż towaru z magazynu w Polsce, transport własny") },
    26: { en: "According to the inventory report, the quantity in the warehouse increases", pl: N_("Inwentaryzacja: nadwyżka w magazynie") },
    27: { en: "According to the inventory report, there is a shortage in the warehouse", pl: N_("Inwentaryzacja: niedobór w magazynie") },
    28: { en: "Sale of material from a warehouse to a customer", pl: N_("Sprzedaż materiału z magazynu do odbiorcy") },
    // spoza wzoru grupy (wzór nie ma osobnego przykładu): sprzedaż zrębki własnej produkcji z magazynu
    29: { en: "Sale of own-produced wood chips from a warehouse, external transportation", pl: N_("Sprzedaż zrębki własnej produkcji z magazynu, transport zewnętrzny") },
    30: { en: "Sale of own-produced wood chips from a warehouse, own transportation", pl: N_("Sprzedaż zrębki własnej produkcji z magazynu, transport własny") }
  };

  const DEFAULT_CENTERS = { ZAB: "5002", BRA: "5001", ROK: "5004", TRZ: "5003" };
  const CENTRAL = "5000";
  const COMMODITIES = ["Woodchips", "Material - roundwood", "Material - Logging residues", "Material - brushwood", "Sawdust", "Chaff", "Agropellets", "Sunflowerpellets", "Husks"];

  const num = v => { const n = Number(v); return Number.isFinite(n) ? n : null; };
  const r2 = v => v === null || v === undefined ? null : Math.round(v * 100) / 100;
  const r3 = v => v === null || v === undefined ? null : Math.round(v * 1000) / 1000;
  const strip = s => String(s || "").replace(/^RiC\s+/i, "");

  function centerOf(state, whId) {
    const w = RIW.byId(state.warehouses, whId);
    if (!w) return "";
    return String(w.center || DEFAULT_CENTERS[w.code] || "");
  }
  function storage(state, whId) {
    const w = RIW.byId(state.warehouses, whId);
    if (!w) return "";
    const c = centerOf(state, whId);
    return `Warehouse ${strip(w.name)}${c ? ` (${c})` : ""}`;
  }
  /** Towar wzoru grupy: pole produktu „cee” albo rozpoznanie po kategorii i nazwie. */
  function commodity(p) {
    if (!p) return "";
    if (p.cee && COMMODITIES.includes(p.cee)) return p.cee;
    const n = String(p.name || "").toLowerCase();
    if (p.cat === "zrebka") return "Woodchips";
    if (p.cat === "drewno") return /pozosta|gałęz|galez|zrębow|zrebow/.test(n) ? "Material - Logging residues" : /chrust|krzew/.test(n) ? "Material - brushwood" : "Material - roundwood";
    if (/słonecz|slonecz|sunflower/.test(n)) return "Sunflowerpellets";
    if (/agropel|słom|slom|pellet|pelet/.test(n)) return "Agropellets";
    if (/trocin|sawdust/.test(n)) return "Sawdust";
    if (/plew|chaff/.test(n)) return "Chaff";
    return "Husks";
  }
  /** Rodzaj wzoru: materiał i zrębka własnej produkcji = Production; zrębka towar i produkty tonowe = Goods. */
  function typeOf(p) {
    if (!p) return "";
    if (p.cat === "drewno") return "Production";
    if (p.cat === "zrebka") return /towar|handl/i.test(p.name || "") || p.id === "pr_zr_tow" ? "Goods" : "Production";
    return "Goods";
  }
  const isMaterial = p => !!p && p.cat === "drewno";
  /** Masa w tonach: waga z dokumentu; bez wagi — przelicznik produktu (orientacyjnie). */
  function tons(state, productId, qty, weightT) {
    const w = num(weightT);
    if (w !== null && w > 0) return r3(w);
    const p = RIW.byId(state.products, productId), q = num(qty);
    if (!p || q === null) return null;
    try { return r3(RIW.Units.orient(q, p, state.config).t); } catch (e) { return null; }
  }
  /** Transport operacji: rodzaj (own / external), firma, koszt, numery rejestracyjne, km. */
  function transportOf(op) {
    const T = op.transport || { mode: "none" };
    const runs = Array.isArray(T.runs) ? T.runs : [];
    const regs = [...new Set(runs.map(r => r.reg).filter(Boolean))].join(", ") || T.reg || "";
    const km = runs.length ? runs.reduce((a, r) => a + (num(r.km) || 0), 0) : (num(T.km) || null);
    const kwity = Array.isArray(T.kwity) && T.kwity.length ? T.kwity.join(", ") : [...new Set(runs.map(r => r.kwit).filter(Boolean))].join(", ");
    const cost = r2(num(T.cost) || 0);
    if (T.mode === "own") return { kind: "own", company: "Own transportation", cost, regs, km, kwity };
    if (T.mode === "external") return { kind: "external", company: T.company || (T.companies && T.companies.map(c => c.company).join(", ")) || "", cost, regs, km, kwity };
    if (T.mode === "mixed") return { kind: "external", company: ["Own transportation"].concat((T.companies || []).map(c => c.company)).filter(Boolean).join(" + ") || T.company || "", cost, regs, km, kwity };
    if (T.mode === "train") return { kind: "external", company: T.carrier || "Rail", cost, regs: T.trainNo || "", km, kwity };
    return { kind: "none", company: "", cost: 0, regs: "", km: null, kwity };
  }
  const extrasCost = op => r2((op.extras || []).reduce((a, x) => a + (num(x.cost) || 0), 0));
  const docOf = (op, type) => (op.documents || []).find(d => d.type === type) || null;

  /** Wiersz: obiekt kolumna → wartość. Pomocnicze wypełnienia sekcji. */
  function purchaseCells(state, op, o) {
    const P = op.purchase, p = RIW.byId(state.products, P.productId), tr = o.tr, w = tons(state, P.productId, P.stockQty || P.qty, P.weightT);
    const cost = r2(num(P.cost) || 0), cfg = state.config;
    const central = !isMaterial(p) && p && p.cat === "agro";
    const cells = {
      C: { date: op.date }, D: P.supplierName || "", E: central ? CENTRAL : centerOf(state, op.whId), F: typeOf(p), G: commodity(p),
      H: w ? r2(cost / w) : null, I: o.cur, J: w ? r2(cost / w) : null, K: w, L: num(P.qty), M: P.unit === "m3" ? "m³" : P.unit,
      N: cfg && cfg.t_gj ? cfg.t_gj : null, O: cost, P: cost,
      Q: o.direct ? "No transportation to warehouse" : (tr.kind === "none" ? "No transportation to warehouse" : tr.company), R: o.direct ? 0 : tr.cost, S: o.cur, T: o.direct ? 0 : tr.cost,
      U: extrasCost(op) || null, V: extrasCost(op) ? o.cur : "", W: extrasCost(op) || null, X: o.direct ? "" : tr.regs, Y: o.direct ? null : tr.km,
      Z: [P.lesnictwo, op.production && op.production.ndl ? `Nadl. ${op.production.ndl}` : ""].filter(Boolean).join(", ") || (RIW.byId(state.partners, P.supplierId) || {}).city || "",
      AA: tr.kwity || (op.production && op.production.kwit) || "", AB: P.basis === "KZR" ? "KZR" : P.basis === "DEKL" ? "Declaration" : "",
      AC: op.extDoc || "", AD: o.direct ? `${storage(state, op.whId)} (immediately chipped and sold)` : storage(state, op.whId),
      AE: isMaterial(p) ? "Material purchase" : "Goods purchase",
      AI: P.basis === "KZR" ? [P.supplierName, P.lesnictwo].filter(Boolean).join(" — ") : ""
    };
    return cells;
  }
  function productionCells(state, op, o) {
    const X = op.production, raw = RIW.byId(state.products, X.rawProductId), out = RIW.byId(state.products, X.outProductId);
    const rw = docOf(op, "RW"), pw = docOf(op, "PW");
    const used = tons(state, X.rawProductId, X.consumeQty, rw && rw.weightT), made = tons(state, X.outProductId, X.outQty, pw && pw.weightT);
    const external = X.chipperOwner === "external", cost = external ? r2(num(X.chippingCost) || 0) : 0;
    const where = o.direct ? `${storage(state, op.whId)} (immediately chipped and sold)` : storage(state, op.whId);
    return {
      AJ: { date: op.date }, AK: centerOf(state, op.whId), AL: used === null ? null : -used, AM: commodity(raw), AN: where,
      AO: made, AP: where, AQ: commodity(out) || "Woodchips", AR: external ? "External chipping" : "Own chipping",
      AS: external ? (X.chipperCompany || X.chipperName || "") : "", AT: cost, AU: o.cur, AV: cost
    };
  }
  function saleCells(state, op, o) {
    const S = op.sale, p = RIW.byId(state.products, S.productId || (op.production && op.production.outProductId)), tr = o.tr;
    const pw = docOf(op, "PW"), wz = docOf(op, "WZ");
    const qty = num(S.qty), w = tons(state, p && p.id, S.stockQty || qty, S.weightT != null ? S.weightT : (wz && wz.weightT) || (pw && pw.weightT));
    const rev = r2(num(S.revenue) || 0), cfg = state.config, gj = w && cfg && cfg.t_gj ? r2(w * cfg.t_gj) : null;
    const direct = !!S.direct;
    const kind = isMaterial(p) ? "Material sold" : typeOf(p) === "Goods" ? "Goods sold" : "Production sold";
    return {
      AX: { date: op.date }, AY: direct ? `${storage(state, op.whId)} (immediately chipped and sold)` : storage(state, op.whId), AZ: centerOf(state, op.whId),
      BA: typeOf(p), BB: commodity(p), BC: S.buyerName || "", BD: op.extDoc || "", BE: op.place || (op.transport && op.transport.place) || "",
      BF: w, BG: gj, BH: qty, BI: num(S.price), BJ: o.cur, BK: num(S.price), BL: S.priceUnit === "m3" || S.unit === "m3" ? "m³" : (S.priceUnit || S.unit || ""),
      BM: rev, BN: rev, BR: cfg && cfg.t_gj ? cfg.t_gj : null,
      BT: tr.kind === "none" ? "No transportation" : tr.kind === "own" ? "Own Transportation" : tr.company, BU: tr.kind === "own" ? null : tr.cost, BV: tr.kind === "own" ? "" : o.cur, BW: tr.kind === "own" ? null : tr.cost,
      BX: o.extrasOnSale ? (extrasCost(op) || null) : null, BY: tr.regs, CC: kind
    };
  }
  function mmCells(state, op, o) {
    const M = op.mm, p = RIW.byId(state.products, M.productId), tr = o.tr;
    const rc = M.receipt || null, w = tons(state, M.productId, rc ? rc.stockQty || rc.qty : M.stockQty || M.qty, rc && rc.weightT != null ? rc.weightT : M.weightT);
    const from = RIW.byId(state.warehouses, M.fromWhId || op.whId) || {};
    return {
      C: { date: rc && rc.date ? rc.date : op.date }, D: "RIC PL", E: centerOf(state, M.toWhId || op.toWhId), F: typeOf(p), G: commodity(p),
      H: null, I: o.cur, J: null, K: w, L: num(rc ? rc.qty : M.qty), M: M.unit === "m3" ? "m³" : M.unit, O: null, P: null,
      Z: strip(from.name) || "", AD: storage(state, M.toWhId || op.toWhId), AE: "Transport between Warehouses",
      AX: { date: op.date }, AY: storage(state, M.fromWhId || op.whId), AZ: centerOf(state, M.fromWhId || op.whId), BA: typeOf(p), BB: commodity(p), BC: "RIC PL",
      BE: strip((RIW.byId(state.warehouses, M.toWhId || op.toWhId) || {}).name), BF: tons(state, M.productId, M.stockQty || M.qty, M.weightT), BH: num(M.qty), BL: M.unit === "m3" ? "m³" : M.unit,
      BT: tr.kind === "own" ? "Own Transportation" : tr.kind === "none" ? "No transportation" : tr.company, BU: tr.kind === "external" ? tr.cost : null, BV: tr.kind === "external" ? o.cur : "", BW: tr.kind === "external" ? tr.cost : null,
      BX: extrasCost(op) || null, BY: tr.regs, CC: "Transport between Warehouses"
    };
  }

  /** Przypadek biznesowy operacji (numer wzoru). */
  function caseOf(state, op) {
    const tr = transportOf(op), ext = tr.kind === "external";
    if (op.type === "MM" && op.mm) {
      const p = RIW.byId(state.products, op.mm.productId);
      return typeOf(p) === "Goods" ? (ext ? 16 : 15) : (ext ? 14 : 13);
    }
    const X = op.production, S = op.sale, P = op.purchase;
    const extChip = X && X.chipperOwner === "external";
    if (S && S.direct && X) return extChip ? (ext ? 9 : 10) : (ext ? 7 : 8);
    if (P && X) return extChip ? (ext ? 6 : 4) : (ext ? 5 : 3);
    if (X && op.type === "PRODUKCJA") return extChip ? 12 : 11;
    if (P) {
      const p = RIW.byId(state.products, P.productId);
      return isMaterial(p) ? (ext ? 2 : 1) : (ext ? 17 : 18);
    }
    if (S) {
      const p = RIW.byId(state.products, S.productId);
      if (isMaterial(p)) return 28;
      return typeOf(p) === "Goods" ? (ext ? 19 : 20) : (ext ? 29 : 30);
    }
    return 0;
  }

  /**
   * Wiersze raportu. opts: { from, to, whIds?: [], entity?: "RIC PL" }.
   * Wynik: [{ caseNo, opId, opNo, whId, date, cells: { A..CC } }] posortowane wg daty i numeru.
   */
  function rows(state, opts) {
    const o0 = opts || {}, from = o0.from || "0000-01-01", to = o0.to || "9999-12-31";
    const whs = o0.whIds && o0.whIds.length ? new Set(o0.whIds) : null;
    const entity = o0.entity || "RIC PL", cur = "PLN";
    const out = [];
    const inWh = op => !whs || whs.has(op.whId) || (op.type === "MM" && whs.has(op.toWhId));
    for (const op of state.operations || []) {
      if (op.status === "CANCELLED" || op.status === "DRAFT" || op.status === "PENDING" || op.status === "REJECTED") continue;
      if (op.date < from || op.date > to || !inWh(op)) continue;
      const n = caseOf(state, op);
      if (!n) continue;
      const tr = transportOf(op), direct = !!(op.sale && op.sale.direct);
      const o = { cur, tr, direct, extrasOnSale: !op.purchase };
      let cells = {};
      if (op.type === "MM" && op.mm) cells = mmCells(state, op, o);
      else {
        if (op.purchase) Object.assign(cells, purchaseCells(state, op, o));
        if (op.production) Object.assign(cells, productionCells(state, op, o));
        if (op.sale) Object.assign(cells, saleCells(state, op, o));
      }
      cells.A = `${n}. ${CASES[n].en} — ${op.no}`;
      cells.B = entity;
      out.push({ caseNo: n, opId: op.id, opNo: op.no, whId: op.whId, toWhId: op.toWhId || null, date: op.date, status: op.status, cells });
    }
    // inwentaryzacja: nadwyżki i niedobory z księgi (przypadki 26 / 27)
    for (const l of state.ledger || []) {
      if (l.kind !== "INW" || l.date < from || l.date > to || (whs && !whs.has(l.whId))) continue;
      const p = RIW.byId(state.products, l.productId), w = tons(state, l.productId, Math.abs(l.qty), null), n = l.qty >= 0 ? 26 : 27;
      out.push({ caseNo: n, opId: null, opNo: l.docNo, whId: l.whId, toWhId: null, date: l.date, status: "POSTED",
        cells: { A: `${n}. ${CASES[n].en} — ${l.docNo}`, B: entity, AJ: { date: l.date }, AK: centerOf(state, l.whId), AO: w === null ? null : (l.qty >= 0 ? w : -w), AP: storage(state, l.whId), AQ: commodity(p), AR: "Stock-taking" } });
    }
    out.sort((a, b) => a.date < b.date ? -1 : a.date > b.date ? 1 : String(a.opNo).localeCompare(String(b.opNo)));
    return out;
  }

  /** Podsumowanie: liczba wierszy i tony wg przypadku, zakup / produkcja / sprzedaż razem. */
  function summary(list) {
    const byCase = {};
    let buyT = 0, buyCost = 0, prodT = 0, saleT = 0, revenue = 0, trCost = 0;
    for (const r of list) {
      const c = r.cells, b = byCase[r.caseNo] || (byCase[r.caseNo] = { caseNo: r.caseNo, count: 0, t: 0 });
      b.count += 1; b.t = r3(b.t + (num(c.K) || num(c.AO) || num(c.BF) || 0));
      if (c.AE && c.AE !== "Transport between Warehouses") { buyT += num(c.K) || 0; buyCost += num(c.O) || 0; trCost += num(c.R) || 0; }
      if (c.AO) prodT += num(c.AO) || 0;
      if (c.CC && c.CC !== "Transport between Warehouses") { saleT += num(c.BF) || 0; revenue += num(c.BM) || 0; }
      if (c.BU) trCost += num(c.BU) || 0;
    }
    return { rows: list.length, byCase: Object.values(byCase).sort((a, b) => a.caseNo - b.caseNo), buyT: r3(buyT), buyCost: r2(buyCost), prodT: r3(prodT), saleT: r3(saleT), revenue: r2(revenue), transportCost: r2(trCost) };
  }

  /**
   * Arkusze XLSX (model dla Office.xlsx): „DATA” — układ wzoru grupy (etykiety sekcji, „OPTIONAL FIELD”,
   * nagłówki w kolorach sekcji, kolumna A i nagłówek zablokowane) oraz „Podsumowanie”.
   */
  function sheets(state, list, opts) {
    const o = opts || {};
    const preSec = COLUMNS.map((col, i) => {
      const first = i === 0 || COLUMNS[i - 1].sec !== col.sec;
      return first && SECTIONS[col.sec] ? { v: SECTIONS[col.sec], s: 9 } : "";
    });
    const preOpt = COLUMNS.map(col => col.opt ? { v: "OPTIONAL FIELD", s: 7 } : "");
    const hs = COLUMNS.map(col => col.sec === "P" ? 3 : col.sec === "R" ? 4 : col.sec === "S" ? 5 : 6);
    const data = {
      name: "DATA", pre: [preSec.map((v, i) => i === 0 ? { v: o.title || "RIC PL — CEE delivery system", s: 9 } : v), preOpt],
      columns: COLUMNS.map(c => c.en), headStyles: hs, headHeight: 45, freezeCols: 1, widths: COLUMNS.map(c => c.w),
      rows: list.map(r => COLUMNS.map(c => { const v = r.cells[c.c]; return v === undefined ? null : v; }))
    };
    const plRows = list.map(r => COLUMNS.map(c => {
      if (c.c === "A") return `${r.caseNo}. ${o.casePl ? o.casePl(r.caseNo) : CASES[r.caseNo].pl} — ${r.opNo}`;
      const v = r.cells[c.c]; return v === undefined ? null : v;
    }));
    const pl = { name: "DANE (PL)", pre: [preSec.map((v, i) => i === 0 ? { v: o.titlePl || "RIC PL — raport grupy", s: 9 } : v)], columns: COLUMNS.map(c => c.pl), headStyles: hs, headHeight: 45, freezeCols: 1, widths: COLUMNS.map(c => c.w), rows: plRows };
    const sm = summary(list);
    const sum = {
      name: o.summaryName || "Podsumowanie", title: o.title || "RIC PL — CEE delivery system", subtitle: o.subtitle || "",
      columns: o.summaryCols || ["Case", "Description", "Rows", "Volume (t)"], widths: [8, 90, 10, 14],
      rows: sm.byCase.map(b => [b.caseNo, o.casePl ? o.casePl(b.caseNo) : CASES[b.caseNo].en, b.count, b.t])
    };
    return [data, pl, sum];
  }

  RIW.CeeReport = { COLUMNS, SECTIONS, CASES, CENTERS: DEFAULT_CENTERS, CENTRAL, COMMODITIES, rows, summary, sheets, caseOf, commodity, typeOf, centerOf, storage, tons };
})(typeof globalThis !== "undefined" ? globalThis : this);
