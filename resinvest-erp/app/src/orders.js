/* =========================================================================
   ResInvest ERP 3.17 — warstwa Z: zamówienia zakupu i zlecenia usług (dokumenty na papierze firmowym)

   Kolekcja stanu (zapis wierszami w bazie serwera — SQLite / PostgreSQL):
     state.orders   zamówienia (ZAM) i zlecenia (ZLC): kontrahent z kartoteki (albo nowy — dopisywany do kartoteki
                    w tej samej zmianie danych), pozycje z cenami i VAT, terminy, warunki, statusy, historia wersji,
                    powiązania z dokumentami zakupu ERP (realizacja).
   Konfiguracja: state.config.letterhead  — dane papieru firmowego (nagłówek, logo, stopka, osoba podpisująca),
                 state.config.orderTemplates — szablony dodane przez firmę (obok szablonów wbudowanych).

   Zasady:
     * zamówienie nie zmienia stanu magazynu — ruch powstaje dopiero z dokumentu zakupu (PZ) w ERP; zamówienie
       pokazuje tylko, ile z niego już zrealizowano (powiązane dokumenty),
     * numeracja według rodzaju i miesiąca (ZAM/001/12/2026, ZLC/001/12/2026), bez luk po anulowaniu,
     * po wysłaniu do kontrahenta zmiana treści wymaga podania powodu i tworzy nową wersję dokumentu,
     * usuwa się wyłącznie szkic; wystawiony dokument się anuluje (z powodem) — historia zostaje,
     * każda zmiana ma wpis w dzienniku audytu.
   Teksty dokumentów są po polsku (dokumenty handlowe firmy) — funkcja P() nie przechodzi przez słowniki tłumaczeń.
   Moduł działa w przeglądarce i w Node (serwer, testy).
   ========================================================================= */
(function (root) {
  "use strict";
  const R = root.RIW || (typeof require === "function" ? require("./engine.js") : null);
  const { rq, EPS, byId, can, canAccessWh, Dates, NumParse, uid } = R;
  const P = (s, p) => p ? String(s).replace(/\{(\w+)\}/g, (m, k) => p[k] === undefined || p[k] === null ? m : String(p[k])) : s;
  const str = (v, max) => String(v == null ? "" : v).trim().replace(/\s+/g, " ").slice(0, max || 400);
  const txt = (v, max) => String(v == null ? "" : v).replace(/\r/g, "").trim().slice(0, max || 4000);
  const nowOf = ctx => (ctx && ctx.now) || new Date().toISOString();
  const todayOf = ctx => (ctx && ctx.today) || Dates.localToday();
  const col = state => Array.isArray(state.orders) ? state.orders : (state.orders = []);
  const put = (state, rec) => { const a = col(state), i = a.findIndex(x => x.id === rec.id); if (i >= 0) a[i] = rec; else a.push(rec); return rec; };
  const isDate = v => /^\d{4}-\d{2}-\d{2}$/.test(String(v || ""));
  const deny = msg => ({ ok: false, code: "FORBIDDEN", error: msg || "Nie masz uprawnień do wystawiania zamówień i zleceń." });
  const bad = (error, extra) => Object.assign({ ok: false, error }, extra || {});
  const r2 = v => Math.round((Number(v) || 0) * 100 + (v >= 0 ? 1e-9 : -1e-9)) / 100;

  /* ------------------------------------------------------------------ */
  /* Słowniki                                                            */
  /* ------------------------------------------------------------------ */
  const KINDS = { ZAM: "Zamówienie zakupu", ZLC: "Zlecenie usługi" };
  const TITLES = { ZAM: "ZAMÓWIENIE", ZLC: "ZLECENIE" };
  const STATUS = { DRAFT: "Szkic", ISSUED: "Wystawione", SENT: "Wysłane do kontrahenta", CONFIRMED: "Potwierdzone przez kontrahenta", PARTIAL: "W realizacji", DONE: "Zrealizowane", CANCELLED: "Anulowane" };
  /** Dozwolone przejścia statusów ręcznych (PARTIAL / DONE wynikają też z realizacji). */
  const FLOW = { DRAFT: ["ISSUED"], ISSUED: ["SENT", "CONFIRMED"], SENT: ["CONFIRMED", "ISSUED"], CONFIRMED: ["PARTIAL", "DONE"], PARTIAL: ["DONE", "CONFIRMED"], DONE: ["PARTIAL"] };
  const EDITABLE = ["DRAFT", "ISSUED", "SENT", "CONFIRMED", "PARTIAL"];
  const VAT = { "23": "23%", "8": "8%", "5": "5%", "0": "0%", zw: "zw.", np: "np." };
  const UNITS = ["m3", "MP", "t", "szt.", "km", "godz.", "kurs", "fracht", "usł.", "kpl."];
  /** Jednostka na dokumencie (jak w dokumentach firmy: mp, m³). */
  const unitLabel = u => ({ MP: "mp", m3: "m³" })[u] || u || "";
  /** Układ wydruku: zamówienie (tabela „pole — wartość”), zlecenie (ramki), tabela pozycji z VAT. */
  const LAYOUTS = { zamowienie: "Zamówienie — tabela „pole — wartość”", zlecenie: "Zlecenie — sekcje w ramkach", tabela: "Tabela pozycji z VAT" };
  const layoutOf = o => LAYOUTS[o.layout] ? o.layout : o.kind === "ZLC" ? "zlecenie" : "zamowienie";
  const PAY_BASIS = { wystawienia: "od daty wystawienia faktury", otrzymania: "od daty otrzymania faktury", dostawy: "od dnia dostawy", "": "" };
  const PAY_DOC = { przelew: "Przelew bankowy na wskazany nr konta", gotowka: "Gotówka", karta: "Karta płatnicza" };
  const PAY = { przelew: "Przelew", gotowka: "Gotówka", karta: "Karta" };
  /** Szablony wbudowane (firma dopisuje własne w konfiguracji — state.config.orderTemplates). */
  const NOTES_VAT = "Uzgodniona cena jest ceną netto i będzie powiększona o obowiązujący podatek VAT.\nSprzedający wystawi Zamawiającemu fakturę VAT.\nZamawiający oświadcza, że jest płatnikiem VAT zarejestrowanym w Urzędzie Skarbowym w Katowicach i posiada NIP: 2060002073.";
  const BUILTIN = [
    { id: "tpl_zam_zrebka", kind: "ZAM", layout: "zamowienie", name: "Zamówienie zrębki", title: "Zamówienie dostawy zrębki", subject: "Zrębka drzewna",
      measure: "Zrębka drzewna, pozostałość z przemysłu drzewnego/tartacznego.\nPomiar na podstawie dokumentacji z dostaw.", tolerance: "+/-10%",
      conditions: NOTES_VAT + "\nSprzedający zobowiązuje się do zachowania należytej staranności w zakresie uniknięcia zanieczyszczeń mineralnych w dostarczonej zrębce.\nKupujący zastrzega sobie prawo do odmowy przyjęcia towaru niespełniającego ustalonych wymagań.\nPłatność za dostawę nastąpi po podpisaniu przez odbiorcę dokumentu potwierdzającego zgodność dostawy z wymaganiami ofertowymi.\nSprzedający dostarczy zrębkę własnym transportem.\nSprzedający dostarczy dokumentację pochodzenia biomasy (POS bądź deklarację o prowadzeniu tartaku).",
      lines: [{ name: "Zrębka drzewna", unit: "MP", vat: "8", productId: "pr_zr_tow" }], payDays: 14 },
    { id: "tpl_zam_drewno", kind: "ZAM", layout: "zamowienie", name: "Zamówienie drewna / biomasy", title: "Zamówienie dostawy drewna", subject: "Drewno opałowe",
      measure: "Drewno opałowe; pomiar w m³ na podstawie dokumentu dostawy (WZ / kwit wywozowy) i odbioru w magazynie.", tolerance: "+/-10%",
      conditions: NOTES_VAT + "\nDostawa wraz z dokumentem dostawy (WZ / kwit wywozowy) i informacją o pochodzeniu drewna.\nKupujący zastrzega sobie prawo do odmowy przyjęcia towaru niespełniającego ustalonych wymagań.",
      lines: [{ name: "Drewno opałowe", unit: "m3", vat: "8", productId: "pr_drewno" }], payDays: 14 },
    { id: "tpl_zlc_transport", kind: "ZLC", layout: "zlecenie", name: "Zlecenie transportowe", title: "Zlecenie transportu",
      shortDesc: "Przewóz biomasy za pomocą auta typu wywrotka.", cargo: "Zrębka drzewna", payBasis: "wystawienia",
      conditions: "", lines: [{ name: "Zabrze - Chorzów", unit: "fracht", vat: "23" }], payDays: 14 },
    { id: "tpl_zlc_rebak", kind: "ZLC", layout: "zlecenie", name: "Zlecenie rąbania (zrębkowania)", title: "Zlecenie usługi rąbania",
      shortDesc: "Rąbanie drewna na zrębkę rębakiem wykonawcy.", payBasis: "wystawienia",
      conditions: "Rozliczenie według ilości mp zrębki potwierdzonej przez zleceniodawcę. Wykonawca zapewnia sprawny sprzęt i przestrzeganie przepisów BHP.",
      lines: [{ name: "Rąbanie drewna na zrębkę", unit: "MP", vat: "23" }], payDays: 14 },
    { id: "tpl_zlc_lesna", kind: "ZLC", layout: "zlecenie", name: "Zlecenie usługi leśnej", title: "Zlecenie usługi leśnej",
      shortDesc: "Pozyskanie / zrywka drewna w zakresie określonym poniżej.", payBasis: "wystawienia",
      conditions: "Prace zgodnie z zezwoleniem właściciela / zarządcy lasu. Odbiór prac protokołem.",
      lines: [{ name: "Usługa leśna", unit: "m3", vat: "8" }], payDays: 30 }
  ];
  function templates(state) {
    const own = ((state.config && state.config.orderTemplates) || []).filter(t => t && t.id);
    return BUILTIN.map(t => Object.assign({ builtin: true }, t)).concat(own.map(t => Object.assign({ builtin: false }, t)));
  }
  const templateOf = (state, id) => templates(state).find(t => t.id === id) || null;
  /** Papier firmowy: wartości domyślne z konfiguracji programu (config/app.config.json → letterhead) + zmiany administratora. */
  function letterhead(state) {
    const def = (root.RIW_CONFIG && root.RIW_CONFIG.letterhead) || {};
    return Object.assign({}, def, (state && state.config && state.config.letterhead) || {});
  }

  /* ------------------------------------------------------------------ */
  /* Kwota słownie (polski)                                              */
  /* ------------------------------------------------------------------ */
  const JED = ["", "jeden", "dwa", "trzy", "cztery", "pięć", "sześć", "siedem", "osiem", "dziewięć"];
  const NAST = ["dziesięć", "jedenaście", "dwanaście", "trzynaście", "czternaście", "piętnaście", "szesnaście", "siedemnaście", "osiemnaście", "dziewiętnaście"];
  const DZ = ["", "", "dwadzieścia", "trzydzieści", "czterdzieści", "pięćdziesiąt", "sześćdziesiąt", "siedemdziesiąt", "osiemdziesiąt", "dziewięćdziesiąt"];
  const SET = ["", "sto", "dwieście", "trzysta", "czterysta", "pięćset", "sześćset", "siedemset", "osiemset", "dziewięćset"];
  const GROUPS = [["", "", ""], ["tysiąc", "tysiące", "tysięcy"], ["milion", "miliony", "milionów"], ["miliard", "miliardy", "miliardów"]];
  const form = (n, f) => n === 1 ? f[0] : (n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 10 || n % 100 >= 20)) ? f[1] : f[2];
  function triple(n) {
    const s = Math.floor(n / 100), d = Math.floor(n % 100 / 10), j = n % 10, out = [SET[s]];
    if (d === 1) out.push(NAST[j]); else out.push(DZ[d], JED[j]);
    return out.filter(Boolean).join(" ");
  }
  function words(n) {
    n = Math.floor(Math.abs(n));
    if (n === 0) return "zero";
    const parts = [];
    for (let g = 0; n > 0 && g < GROUPS.length; g++) {
      const v = n % 1000; n = Math.floor(n / 1000);
      if (!v) continue;
      const w = g > 0 && v === 1 ? "" : triple(v);
      parts.unshift([w, g ? form(v, GROUPS[g]) : ""].filter(Boolean).join(" "));
    }
    return parts.join(" ");
  }
  /** „Słownie”: 1234,56 → „jeden tysiąc dwieście trzydzieści cztery złote 56/100”. */
  function amountWords(v, cur) {
    const zl = Math.floor(Math.abs(r2(v))), gr = Math.round((Math.abs(r2(v)) - zl) * 100);
    const name = !cur || cur === "zł" || cur === "PLN" ? form(zl, ["złoty", "złote", "złotych"]) : cur;
    return `${v < 0 ? "minus " : ""}${zl === 1 ? "jeden" : words(zl)} ${name} ${String(gr).padStart(2, "0")}/100`;
  }

  /* ------------------------------------------------------------------ */
  /* Obliczenia                                                          */
  /* ------------------------------------------------------------------ */
  /** Wartości pozycji i sumy (VAT liczony od sumy netto w każdej stawce — jak na fakturze). */
  function totals(o) {
    const lines = (o.lines || []).map(l => { const net = r2((Number(l.qty) || 0) * (Number(l.price) || 0)); return Object.assign({}, l, { net }); });
    const byRate = {};
    for (const l of lines) { const k = VAT[l.vat] ? l.vat : "23"; byRate[k] = r2((byRate[k] || 0) + l.net); }
    const rates = Object.entries(byRate).map(([k, net]) => { const p = /^\d+$/.test(k) ? Number(k) : 0; const vat = r2(net * p / 100); return { rate: k, label: VAT[k], net, vat, gross: r2(net + vat) }; });
    const net = r2(rates.reduce((s, x) => s + x.net, 0)), vat = r2(rates.reduce((s, x) => s + x.vat, 0));
    return { lines, rates, net, vat, gross: r2(net + vat) };
  }
  /** Ilość zakupu z dokumentu ERP w jednostce produktu. */
  function opQty(state, op) {
    const pu = (op.input && op.input.purchase) || {}, pr = byId(state.products, pu.productId), q = NumParse.parse(pu.qty);
    if (!q.ok) return { productId: pu.productId, qty: 0, unit: pr ? pr.unit : "" };
    let v = q.value;
    if (pr && pu.unit && pu.unit !== pr.unit && R.Units.toM3) { const m3 = R.Units.toM3(q.value, pu.unit, pr, state.config); const x = m3 != null && R.Units.fromM3 ? R.Units.fromM3(m3, pr.unit, pr, state.config) : null; if (x != null) v = x; }
    return { productId: pu.productId, qty: rq(v), unit: pr ? pr.unit : pu.unit || "" };
  }
  /** Realizacja: ilości z powiązanych dokumentów zakupu według produktu pozycji. */
  function realization(state, o) {
    const ops = (o.opIds || []).map(id => byId(state.operations || [], id)).filter(op => op && op.status !== "CANCELLED");
    const got = {};
    for (const op of ops) { const q = opQty(state, op); if (q.productId) got[q.productId] = rq((got[q.productId] || 0) + q.qty); }
    const lines = (o.lines || []).map(l => {
      if (!l.productId) return { name: l.name, ordered: Number(l.qty) || 0, done: null, pct: null };
      const done = got[l.productId] || 0, ordered = Number(l.qty) || 0;
      return { name: l.name, productId: l.productId, ordered, done, pct: ordered > EPS ? Math.round(done / ordered * 100) : null };
    });
    const tracked = lines.filter(l => l.pct !== null);
    const pct = tracked.length ? Math.round(tracked.reduce((s, l) => s + Math.min(100, l.pct), 0) / tracked.length) : null;
    return { ops, lines, pct };
  }
  const partnerOf = (state, o) => o.partnerId ? byId(state.partners || [], o.partnerId) : null;
  /** Dane kontrahenta do wydruku (kartoteka albo dane wpisane w dokumencie). */
  function party(state, o) {
    const p = partnerOf(state, o), x = o.party || {};
    return { name: (p && p.name) || x.name || "", address: (p && p.address) || x.address || "", city: (p && p.city) || x.city || "", nip: (p && p.nip) || x.nip || "", phone: (p && p.phone) || x.phone || "", email: (p && p.email) || x.email || "" };
  }
  function nextNo(state, kind, date) {
    const ym = String(date).slice(0, 7), [y, m] = ym.split("-"), re = new RegExp(`^${kind}/(\\d+)/${m}/${y}$`);
    let max = 0;
    for (const x of col(state)) { const r = re.exec(x.no || ""); if (r) max = Math.max(max, Number(r[1])); }
    return `${kind}/${String(max + 1).padStart(3, "0")}/${m}/${y}`;
  }

  /* ------------------------------------------------------------------ */
  /* Zapis                                                               */
  /* ------------------------------------------------------------------ */
  function log(state, ctx, o, action, before, after) {
    const a = R.audit(state, ctx, { entity: "order", entityId: o.id, opNo: o.no, event: "order", action, before: before || null, after: after || null, source: (ctx && ctx.source) || "Zamówienia i zlecenia" });
    a.whId = o.whId || null;
    return a;
  }
  function cleanLines(state, list, errs) {
    const out = [];
    (Array.isArray(list) ? list : []).forEach((l, i) => {
      const name = str(l.name, 200);
      if (!name && !l.qty && !l.price) return;
      if (!name) { errs[`line${i}`] = "Podaj nazwę pozycji"; return; }
      const q = NumParse.parse(l.qty), pr = l.price === "" || l.price == null ? { ok: true, value: 0 } : NumParse.parse(l.price);
      if (!q.ok || q.value <= 0 || q.value > 1e9) { errs[`line${i}`] = P("Pozycja {n}: podaj ilość", { n: i + 1 }); return; }
      if (!pr.ok || pr.value < 0 || pr.value > 1e9) { errs[`line${i}`] = P("Pozycja {n}: nieprawidłowa cena", { n: i + 1 }); return; }
      if (l.productId && !byId(state.products, l.productId)) { errs[`line${i}`] = P("Pozycja {n}: nie znaleziono produktu", { n: i + 1 }); return; }
      out.push({ name, productId: l.productId || "", qty: rq(q.value), unit: str(l.unit, 12) || "szt.", price: r2(pr.value), vat: VAT[l.vat] ? String(l.vat) : "23", note: str(l.note, 200) });
    });
    if (out.length > 60) errs.lines = "Najwyżej 60 pozycji";
    return out;
  }
  /** Zapis zamówienia / zlecenia (nowe albo zmiana). */
  function save(state, a, ctx) {
    const user = ctx && ctx.user;
    if (!can(user, "orders.edit")) return deny();
    const old = a.id ? byId(col(state), a.id) : null;
    if (a.id && !old) return bad("Nie znaleziono dokumentu");
    if (old && !EDITABLE.includes(old.status)) return bad(P("Dokumentu w statusie „{s}” nie można zmieniać", { s: STATUS[old.status] }));
    if (old && old.whId && !canAccessWh(user, old.whId)) return deny("Brak dostępu do magazynu dokumentu");
    const errs = {}, rec = Object.assign({}, old || {});
    if (!old) {
      if (!KINDS[a.kind]) errs.kind = "Wybierz rodzaj dokumentu";
      rec.kind = a.kind;
      const tp = a.templateId ? templateOf(state, a.templateId) : null;
      if (a.templateId && !tp) errs.templateId = "Nie znaleziono szablonu";
      rec.templateId = tp ? tp.id : "";
    }
    if (a.date !== undefined) { if (!isDate(a.date)) errs.date = "Podaj datę"; else rec.date = a.date; }
    if (!rec.date) rec.date = todayOf(ctx);
    if (a.whId !== undefined) {
      if (a.whId && !byId(state.warehouses, a.whId)) errs.whId = "Wybierz magazyn";
      else if (a.whId && !canAccessWh(user, a.whId)) errs.whId = "Brak dostępu do magazynu";
      else rec.whId = a.whId || "";
    }
    for (const [k, max] of [["title", 160], ["place", 160], ["deliveryPlace", 300], ["transport", 300], ["contact", 200], ["signer", 160], ["signerTitle", 160], ["reference", 160]]) if (a[k] !== undefined) rec[k] = str(a[k], max);
    for (const k of ["intro", "conditions", "notes", "measure", "shortDesc", "fullDesc"]) if (a[k] !== undefined) rec[k] = txt(a[k], 4000);
    for (const [k, max] of [["subject", 200], ["tolerance", 40], ["cargo", 300], ["routeFrom", 300], ["routeTo", 300], ["loadingTerms", 300], ["partyContact", 200]]) if (a[k] !== undefined) rec[k] = str(a[k], max);
    if (a.validTo !== undefined) { if (a.validTo && !isDate(a.validTo)) errs.validTo = "Podaj datę"; else rec.validTo = a.validTo || ""; }
    if (a.payBasis !== undefined) { if (PAY_BASIS[a.payBasis] === undefined) errs.payBasis = "Wybierz sposób liczenia terminu"; else rec.payBasis = a.payBasis; }
    if (a.layout !== undefined) { if (a.layout && !LAYOUTS[a.layout]) errs.layout = "Wybierz układ wydruku"; else rec.layout = a.layout || ""; }
    for (const k of ["deliveryFrom", "deliveryTo"]) if (a[k] !== undefined) { if (a[k] && !isDate(a[k])) errs[k] = "Podaj datę"; else rec[k] = a[k] || ""; }
    if (rec.deliveryFrom && rec.deliveryTo && rec.deliveryTo < rec.deliveryFrom) errs.deliveryTo = "Koniec terminu przed początkiem";
    if (a.payDays !== undefined) { const n = a.payDays === "" ? { ok: true, value: null } : NumParse.parse(a.payDays); if (!n.ok || (n.value !== null && (n.value < 0 || n.value > 365))) errs.payDays = "Termin płatności: 0–365 dni"; else rec.payDays = n.value === null ? null : Math.round(n.value); }
    if (a.payMethod !== undefined) { if (a.payMethod && !PAY[a.payMethod]) errs.payMethod = "Wybierz formę płatności"; else rec.payMethod = a.payMethod || "przelew"; }
    // kontrahent: z kartoteki albo nowy (opcjonalnie dopisany do kartoteki w tej samej zmianie danych)
    let newPartner = null;
    if (a.partnerId !== undefined || a.party !== undefined) {
      if (a.partnerId) { if (!byId(state.partners || [], a.partnerId)) errs.partnerId = "Wybierz kontrahenta"; else { rec.partnerId = a.partnerId; rec.party = null; } }
      else {
        const x = a.party || {}, pt = { name: str(x.name, 200), address: str(x.address, 300), city: str(x.city, 120), nip: str(x.nip, 20).replace(/[\s-]/g, ""), phone: str(x.phone, 40), email: str(x.email, 120) };
        if (!pt.name) errs.partnerId = "Wybierz kontrahenta z kartoteki albo wpisz nowego";
        else if (pt.nip && !(R.nipValid ? R.nipValid(pt.nip) : /^\d{10}$/.test(pt.nip))) errs.nip = "Niepoprawny NIP (10 cyfr z sumą kontrolną)";
        else if (pt.email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(pt.email)) errs.email = "Nieprawidłowy adres e-mail";
        else { rec.partnerId = ""; rec.party = pt; if (a.saveParty) newPartner = pt; }
      }
    }
    if (a.lines !== undefined) rec.lines = cleanLines(state, a.lines, errs);
    if (!rec.lines || !rec.lines.length) errs.lines = errs.lines || "Dodaj co najmniej jedną pozycję";
    if (!rec.partnerId && !(rec.party && rec.party.name)) errs.partnerId = errs.partnerId || "Wybierz kontrahenta";
    const sent = old && ["SENT", "CONFIRMED", "PARTIAL"].includes(old.status);
    if (sent && txt(a.reason).length < 5) errs.reason = "Dokument był wysłany kontrahentowi — podaj powód zmiany (nowa wersja)";
    if (Object.keys(errs).length) return bad("Popraw zaznaczone pola", { errors: errs });
    if (newPartner) {
      if (!can(user, "master.edit")) return deny("Dopisanie kontrahenta do kartoteki wymaga uprawnienia do edycji kartotek");
      const dup = (state.partners || []).find(p => (newPartner.nip && p.nip === newPartner.nip) || p.name.toLowerCase() === newPartner.name.toLowerCase());
      if (dup) return bad(P("Kontrahent „{n}” jest już w kartotece — wybierz go z listy", { n: dup.name }), { errors: { partnerId: "Kontrahent już istnieje" } });
      const r = R.Master.save(state, "partners", Object.assign({ role: rec.kind === "ZAM" ? "supplier" : "both", kind: "firma" }, newPartner), ctx);
      if (!r.ok) return r;
      rec.partnerId = r.rec.id; rec.party = null;
    }
    const ts = nowOf(ctx);
    const tp = templateOf(state, rec.templateId);
    if (!old) {
      rec.id = uid("or"); rec.no = nextNo(state, rec.kind, rec.date); rec.status = "DRAFT"; rec.version = 1; rec.opIds = []; rec.history = [];
      rec.createdAt = ts; rec.createdBy = user.name; rec.createdById = user.id;
      if (!rec.title) rec.title = tp ? tp.title : KINDS[rec.kind];
      if (rec.intro === undefined) rec.intro = tp ? tp.intro : "";
      if (rec.conditions === undefined) rec.conditions = tp ? tp.conditions : "";
      if (rec.payDays === undefined) rec.payDays = tp && tp.payDays != null ? tp.payDays : 14;
      for (const k of ["subject", "measure", "tolerance", "shortDesc", "cargo", "payBasis"]) if (rec[k] === undefined && tp && tp[k]) rec[k] = tp[k];
      if (!rec.layout) rec.layout = tp && tp.layout ? tp.layout : rec.kind === "ZLC" ? "zlecenie" : "zamowienie";
      if (rec.payBasis === undefined) rec.payBasis = rec.kind === "ZLC" ? "wystawienia" : "";
      if (!rec.payMethod) rec.payMethod = "przelew";
      const lh = letterhead(state);
      if (!rec.signer) rec.signer = lh.signer || user.name;
      if (!rec.signerTitle) rec.signerTitle = lh.signerTitle || "";
      if (!rec.contact) rec.contact = [user.name, user.email].filter(Boolean).join(", ");
      if (!rec.place) rec.place = lh.city || "";
      if (a.origin && typeof a.origin === "object") rec.sourceRef = { kind: str(a.origin.kind, 20), id: str(a.origin.id, 60), no: str(a.origin.no, 60) };
    }
    const before = old ? { status: old.status, wersja: old.version, kontrahent: party(state, old).name, wartosc_brutto: totals(old).gross } : null;
    if (sent) { rec.version = (old.version || 1) + 1; }
    const tot = totals(rec);
    rec.net = tot.net; rec.gross = tot.gross;
    rec.updatedAt = ts; rec.updatedBy = user.name;
    rec.history = (rec.history || []).concat({ at: ts, by: user.name, action: !old ? "utworzenie" : sent ? P("zmiana po wysłaniu (wersja {v}): {r}", { v: rec.version, r: txt(a.reason, 300) }) : "zmiana", status: rec.status });
    put(state, rec); state.rev += 1;
    log(state, ctx, rec, !old ? P("{k} — nowy dokument", { k: KINDS[rec.kind] }) : sent ? P("{k} — nowa wersja po wysłaniu", { k: KINDS[rec.kind] }) : P("{k} — zmiana", { k: KINDS[rec.kind] }),
      before, { status: rec.status, wersja: rec.version, kontrahent: party(state, rec).name, wartosc_brutto: tot.gross, pozycje: rec.lines.length, powod: sent ? txt(a.reason, 300) : undefined });
    return { ok: true, order: rec };
  }
  /** Zmiana statusu (wystawienie, wysłanie, potwierdzenie, realizacja) albo anulowanie / usunięcie szkicu. */
  function setStatus(state, a, ctx) {
    const user = ctx && ctx.user;
    if (!can(user, "orders.edit")) return deny();
    const o = byId(col(state), a.id);
    if (!o) return bad("Nie znaleziono dokumentu");
    if (o.whId && !canAccessWh(user, o.whId)) return deny("Brak dostępu do magazynu dokumentu");
    const ts = nowOf(ctx);
    if (a.status === "DELETE") {
      if (o.status !== "DRAFT") return bad("Usunąć można tylko szkic — wystawiony dokument się anuluje");
      const arr = col(state), i = arr.findIndex(x => x.id === o.id);
      arr.splice(i, 1); state.rev += 1;
      log(state, ctx, o, P("{k} — usunięcie szkicu", { k: KINDS[o.kind] }), { kontrahent: party(state, o).name, wartosc_brutto: o.gross }, null);
      return { ok: true };
    }
    if (a.status === "CANCELLED") {
      if (o.status === "CANCELLED") return bad("Dokument jest już anulowany");
      if (o.status === "DRAFT") return bad("Szkic się usuwa, nie anuluje");
      if (txt(a.reason).length < 5) return bad("Podaj powód anulowania");
    } else if (!(FLOW[o.status] || []).includes(a.status)) return bad(P("Niedozwolona zmiana statusu: {a} → {b}", { a: STATUS[o.status], b: STATUS[a.status] || a.status }));
    const rec = Object.assign({}, o, { status: a.status, updatedAt: ts, updatedBy: user.name });
    if (a.status === "ISSUED" && !o.issuedAt) { rec.issuedAt = ts; rec.issuedBy = user.name; }
    if (a.status === "SENT") { rec.sentAt = ts; rec.sentTo = str(a.to, 200); }
    if (a.status === "CONFIRMED") { rec.confirmedAt = ts; rec.confirmNote = str(a.note, 300); }
    if (a.status === "CANCELLED") rec.cancel = { at: ts, by: user.name, reason: txt(a.reason, 500) };
    rec.history = (o.history || []).concat({ at: ts, by: user.name, action: P("status: {s}{n}", { s: STATUS[a.status], n: a.reason || a.note || a.to ? " — " + str(a.reason || a.note || a.to, 300) : "" }), status: a.status });
    put(state, rec); state.rev += 1;
    log(state, ctx, rec, P("{k} — zmiana statusu", { k: KINDS[o.kind] }), { status: STATUS[o.status] }, { status: STATUS[a.status], uwagi: str(a.reason || a.note || a.to, 300) || undefined });
    return { ok: true, order: rec };
  }
  /** Powiązanie z dokumentem zakupu ERP (realizacja) albo jego zdjęcie. */
  function link(state, a, ctx) {
    const user = ctx && ctx.user;
    if (!can(user, "orders.edit")) return deny();
    const o = byId(col(state), a.id);
    if (!o) return bad("Nie znaleziono dokumentu");
    if (o.whId && !canAccessWh(user, o.whId)) return deny("Brak dostępu do magazynu dokumentu");
    if (["DRAFT", "CANCELLED"].includes(o.status)) return bad("Realizację zapisuje się dla dokumentu wystawionego");
    const op = byId(state.operations || [], a.opId);
    if (!op || op.type !== "ZAKUP") return bad("Wybierz dokument zakupu (PZ)");
    if (!canAccessWh(user, op.whId)) return deny("Brak dostępu do magazynu dokumentu zakupu");
    const has = (o.opIds || []).includes(op.id);
    if (a.remove ? !has : has) return bad(a.remove ? "Dokument nie jest powiązany" : P("Dokument {no} jest już powiązany", { no: op.no }));
    const other = col(state).find(x => x.id !== o.id && x.status !== "CANCELLED" && (x.opIds || []).includes(op.id));
    if (!a.remove && other) return bad(P("Dokument {no} jest już powiązany z {z}", { no: op.no, z: other.no }));
    const ts = nowOf(ctx), rec = Object.assign({}, o, { opIds: a.remove ? o.opIds.filter(x => x !== op.id) : (o.opIds || []).concat(op.id), updatedAt: ts, updatedBy: user.name });
    const rz = realization(state, rec);
    if (rz.pct !== null && ["CONFIRMED", "PARTIAL", "DONE", "ISSUED", "SENT"].includes(rec.status)) rec.status = rz.pct >= 100 ? "DONE" : rz.pct > 0 ? "PARTIAL" : rec.status === "DONE" || rec.status === "PARTIAL" ? "CONFIRMED" : rec.status;
    rec.history = (o.history || []).concat({ at: ts, by: user.name, action: P("{a} dokumentu {no}", { a: a.remove ? "odłączenie" : "realizacja —", no: op.no }), status: rec.status });
    put(state, rec); state.rev += 1;
    log(state, ctx, rec, a.remove ? "Zamówienie — odłączenie dokumentu zakupu" : "Zamówienie — realizacja (dokument zakupu)", { status: STATUS[o.status] }, { dokument: op.no, realizacja_proc: rz.pct, status: STATUS[rec.status] });
    return { ok: true, order: rec, realization: rz };
  }
  /** Szkic na podstawie dokumentu zakupu, planu dnia albo kopii innego zamówienia (bez ponownego wpisywania). */
  function draftFrom(state, a, ctx) {
    const user = ctx && ctx.user;
    if (!can(user, "orders.edit")) return deny();
    const S = a.from || {};
    let args = null;
    if (S.kind === "op") {
      const op = byId(state.operations || [], S.id);
      if (!op || op.type !== "ZAKUP") return bad("Wybierz dokument zakupu");
      if (!canAccessWh(user, op.whId)) return deny("Brak dostępu do magazynu dokumentu");
      const pu = op.input.purchase || {}, pr = byId(state.products, pu.productId), q = opQty(state, op), price = NumParse.parse(pu.price);
      args = { kind: "ZAM", templateId: "tpl_zam_drewno", whId: op.whId, partnerId: pu.supplierId || "", party: pu.supplierId ? undefined : { name: pu.supplierName || "" },
        lines: [{ name: pr ? pr.name : "Drewno", productId: pu.productId || "", qty: q.qty, unit: q.unit, price: price.ok ? price.value : 0, vat: "8" }],
        reference: P("na podstawie dokumentu {no} z {d}", { no: op.no, d: op.date }), origin: { kind: "op", id: op.id, no: op.no } };
    } else if (S.kind === "plan") {
      const pl = (state.plans || []).find(x => x.id === S.id);
      if (!pl) return bad("Nie znaleziono planu");
      if (!canAccessWh(user, pl.whId)) return deny("Brak dostępu do magazynu planu");
      const pr = byId(state.products, a.productId || "pr_zr_lesna") || byId(state.products, "pr_drewno");
      args = { kind: "ZAM", templateId: pr && pr.unit === "MP" ? "tpl_zam_zrebka" : "tpl_zam_drewno", whId: pl.whId, deliveryFrom: pl.date, deliveryTo: pl.date, partnerId: a.partnerId || "",
        lines: [{ name: pr ? pr.name : "Zrębka", productId: pr ? pr.id : "", qty: pl.planMP, unit: pr ? pr.unit : "MP", price: 0, vat: "8" }],
        notes: pl.note || "", reference: P("plan zakupów na {d}", { d: pl.date }), origin: { kind: "plan", id: pl.id, no: pl.date } };
      if (!args.partnerId) args.party = { name: "" };
    } else if (S.kind === "copy") {
      const o = byId(col(state), S.id);
      if (!o) return bad("Nie znaleziono dokumentu");
      if (o.whId && !canAccessWh(user, o.whId)) return deny("Brak dostępu do magazynu dokumentu");
      args = { kind: o.kind, templateId: o.templateId, whId: o.whId, partnerId: o.partnerId, party: o.party || undefined, lines: o.lines, title: o.title, intro: o.intro, conditions: o.conditions, notes: o.notes,
        deliveryPlace: o.deliveryPlace, transport: o.transport, payDays: o.payDays, payMethod: o.payMethod, layout: o.layout, subject: o.subject, measure: o.measure, tolerance: o.tolerance, validTo: o.validTo,
        shortDesc: o.shortDesc, fullDesc: o.fullDesc, cargo: o.cargo, routeFrom: o.routeFrom, routeTo: o.routeTo, loadingTerms: o.loadingTerms, partyContact: o.partyContact, payBasis: o.payBasis, origin: { kind: "copy", id: o.id, no: o.no } };
    } else return bad("Nieznane źródło");
    if (!args.partnerId && !(args.party && args.party.name)) return { ok: true, draft: args, needsPartner: true };
    return save(state, Object.assign(args, { date: todayOf(ctx) }), ctx);
  }

  /* ------------------------------------------------------------------ */
  /* Papier firmowy i szablony                                           */
  /* ------------------------------------------------------------------ */
  const LH_FIELDS = ["company", "address", "postcode", "city", "corrAddress", "court", "nip", "regon", "krs", "capital", "bank", "account", "phone", "email", "www", "footer", "signer", "signerTitle"];
  const LOGO_MAX = 400 * 1024, BANNER_MAX = 800 * 1024;
  function saveLetterhead(state, a, ctx) {
    const user = ctx && ctx.user;
    if (!can(user, "settings.edit")) return deny("Papier firmowy ustawia administrator");
    const errs = {}, before = (state.config && state.config.letterhead) || {}, lh = Object.assign({}, before);
    for (const k of LH_FIELDS) if (a[k] !== undefined) lh[k] = k === "footer" ? txt(a[k], 600) : str(a[k], 200);
    if (lh.nip && !(R.nipValid ? R.nipValid(lh.nip.replace(/[\s-]/g, "")) : /^\d{10}$/.test(lh.nip))) errs.nip = "Niepoprawny NIP (10 cyfr z sumą kontrolną)";
    if (lh.account && !/^[A-Z]{0,2}[\d ]{20,34}$/i.test(lh.account)) errs.account = "Numer rachunku: 26 cyfr (IBAN)";
    if (lh.email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(lh.email)) errs.email = "Nieprawidłowy adres e-mail";
    if (a.color !== undefined) { if (a.color && !/^#[0-9a-f]{6}$/i.test(a.color)) errs.color = "Kolor w formacie #RRGGBB"; else lh.color = a.color || "#1f6f43"; }
    if (a.banner !== undefined) {
      if (a.banner === "" || a.banner === null) lh.banner = "";
      else if (!/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(String(a.banner))) errs.banner = "Nagłówek: plik PNG, JPG albo WEBP";
      else if (String(a.banner).length * 0.75 > BANNER_MAX) errs.banner = P("Nagłówek jest za duży (najwięcej {n} kB)", { n: BANNER_MAX / 1024 });
      else lh.banner = String(a.banner);
    }
    if (a.logo !== undefined) {
      if (a.logo === "" || a.logo === null) lh.logo = "";
      else if (!/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(String(a.logo))) errs.logo = "Logo: plik PNG, JPG albo WEBP";
      else if (String(a.logo).length * 0.75 > LOGO_MAX) errs.logo = P("Logo jest za duże (najwięcej {n} kB)", { n: LOGO_MAX / 1024 });
      else lh.logo = String(a.logo);
    }
    if (Object.keys(errs).length) return bad("Popraw zaznaczone pola", { errors: errs });
    state.config = Object.assign({}, state.config, { letterhead: lh });
    state.rev += 1;
    const show = o => { const c = Object.assign({}, o); if (c.logo) c.logo = "(logo)"; if (c.banner) c.banner = "(nagłówek)"; return c; };
    R.audit(state, ctx, { entity: "settings", entityId: "letterhead", opNo: "Papier firmowy", event: "settings", action: "Papier firmowy — zmiana danych", before: show(before), after: show(lh), source: (ctx && ctx.source) || "Zamówienia i zlecenia" });
    return { ok: true, letterhead: lh };
  }
  function saveTemplate(state, a, ctx) {
    const user = ctx && ctx.user;
    if (!can(user, "orders.edit")) return deny();
    const list = ((state.config && state.config.orderTemplates) || []).slice();
    if (a.remove) {
      const i = list.findIndex(x => x.id === a.id);
      if (i < 0) return bad("Szablon wbudowany nie może być usunięty");
      const [old] = list.splice(i, 1);
      state.config = Object.assign({}, state.config, { orderTemplates: list }); state.rev += 1;
      R.audit(state, ctx, { entity: "order", entityId: old.id, opNo: old.name, event: "order", action: "Szablon zamówienia — usunięcie", before: { nazwa: old.name }, after: null, source: "Zamówienia i zlecenia" });
      return { ok: true };
    }
    const errs = {}, old = a.id ? list.find(x => x.id === a.id) : null;
    if (a.id && !old) return bad("Szablon wbudowany nie może być zmieniany — zapisz jego kopię jako nowy szablon");
    const t = Object.assign({}, old || {});
    if (!KINDS[a.kind]) errs.kind = "Wybierz rodzaj"; else t.kind = a.kind;
    t.name = str(a.name, 120); if (!t.name) errs.name = "Podaj nazwę szablonu";
    t.title = str(a.title, 160) || KINDS[t.kind];
    t.intro = txt(a.intro, 2000); t.conditions = txt(a.conditions, 4000);
    t.layout = LAYOUTS[a.layout] ? a.layout : t.kind === "ZLC" ? "zlecenie" : "zamowienie";
    for (const k of ["subject", "tolerance", "cargo"]) t[k] = str(a[k], 200);
    for (const k of ["measure", "shortDesc"]) t[k] = txt(a[k], 1000);
    t.payBasis = PAY_BASIS[a.payBasis] !== undefined ? a.payBasis : "";
    const n = a.payDays === "" || a.payDays == null ? { ok: true, value: 14 } : NumParse.parse(a.payDays);
    if (!n.ok || n.value < 0 || n.value > 365) errs.payDays = "Termin płatności: 0–365 dni"; else t.payDays = Math.round(n.value);
    t.lines = (Array.isArray(a.lines) ? a.lines : []).map(l => ({ name: str(l.name, 200), unit: str(l.unit, 12) || "szt.", vat: VAT[l.vat] ? String(l.vat) : "23", productId: l.productId && byId(state.products, l.productId) ? l.productId : "" })).filter(l => l.name).slice(0, 20);
    if (list.some(x => x.id !== t.id && x.name.toLowerCase() === t.name.toLowerCase()) || BUILTIN.some(x => x.name.toLowerCase() === t.name.toLowerCase())) errs.name = "Szablon o tej nazwie już istnieje";
    if (Object.keys(errs).length) return bad("Popraw zaznaczone pola", { errors: errs });
    if (!old) { t.id = uid("tpl"); t.createdBy = user.name; t.createdAt = nowOf(ctx); list.push(t); } else list[list.indexOf(old)] = t;
    if (list.length > 100) return bad("Najwyżej 100 szablonów");
    state.config = Object.assign({}, state.config, { orderTemplates: list }); state.rev += 1;
    R.audit(state, ctx, { entity: "order", entityId: t.id, opNo: t.name, event: "order", action: old ? "Szablon zamówienia — zmiana" : "Szablon zamówienia — nowy", before: old ? { nazwa: old.name } : null, after: { nazwa: t.name, rodzaj: KINDS[t.kind], pozycje: t.lines.length }, source: "Zamówienia i zlecenia" });
    return { ok: true, template: t };
  }

  /** Dane przykładowe (oznaczone). */
  function sample(state, today) {
    col(state);
    if (state.orders.length) return;
    const ts = today + "T08:00:00.000Z", by = "Anna Górska";
    const mk = (n, kind, over) => Object.assign({ id: "or_demo" + n, no: `${kind}/${String(n).padStart(3, "0")}/${today.slice(5, 7)}/${today.slice(0, 4)}`, kind, date: today, whId: "wh_zab", status: "ISSUED", version: 1, opIds: [], payDays: 14, payMethod: "przelew",
      signer: by, contact: by, place: "Katowice", createdAt: ts, createdBy: by, updatedAt: ts, updatedBy: by, history: [{ at: ts, by, action: "utworzenie", status: "ISSUED" }], demo: true, notes: "" }, over);
    const tz = BUILTIN[0], tl = BUILTIN[2];
    const z = mk(1, "ZAM", { templateId: tz.id, layout: "zamowienie", title: tz.title, subject: tz.subject, partnerId: "pa_tartak", measure: tz.measure, tolerance: tz.tolerance, conditions: tz.conditions,
      validTo: Dates.addDays(today, 25), deliveryPlace: "RiC Zabrze", contact: "Anna Górska, 600 000 000", lines: [{ name: "Zrębka drzewna", productId: "pr_zr_tow", qty: 500, unit: "MP", price: 85, vat: "8", note: "" }] });
    const l = mk(2, "ZLC", { templateId: tl.id, layout: "zlecenie", title: tl.title, partnerId: "pa_drwal", status: "SENT", sentAt: ts, shortDesc: "Przewóz zrębki drzewnej za pomocą auta typu wywrotka.", payBasis: "wystawienia", payDays: 14,
      fullDesc: "Transport zrębki drzewnej za pomocą auta typu wywrotka.", cargo: "Zrębka drzewna", routeFrom: "RiC Zabrze", routeTo: "Elektrociepłownia (odbiorca)", loadingTerms: "Grudzień 2026",
      contact: "Anna Górska, 600 000 000", partyContact: "+48 500 000 000", lines: [{ name: "Zabrze - Chorzów", productId: "", qty: 1, unit: "fracht", price: 900, vat: "23", note: "" }] });
    for (const o of [z, l]) { const t = totals(o); o.net = t.net; o.gross = t.gross; state.orders.push(o); }
  }

  const Orders = { KINDS, TITLES, STATUS, FLOW, EDITABLE, VAT, UNITS, PAY, PAY_DOC, PAY_BASIS, LAYOUTS, BUILTIN, unitLabel, layoutOf, letterhead, P, templates, templateOf, amountWords, words, totals, realization, party, opQty, nextNo,
    save, setStatus, link, draftFrom, saveLetterhead, saveTemplate, sample };
  R.Orders = Orders;
  if (typeof module !== "undefined" && module.exports) module.exports = Orders;
})(typeof globalThis !== "undefined" ? globalThis : this);
