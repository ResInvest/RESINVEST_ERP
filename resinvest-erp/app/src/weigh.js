/* =========================================================================
   ResInvest ERP 3.18 — warstwa W: wagi i kwity wagowe (waga najazdowa, miernik RHEWA 82c, kamery)

   Kolekcja stanu (zapis wierszami w bazie serwera — SQLite / PostgreSQL):
     state.weighings  kwity wagowe: pojazd (numer rejestracyjny — także odczytany przez kamerę), kierunek (przyjęcie /
                      wydanie), pierwsze i drugie ważenie (albo tara z pamięci), brutto / tara / netto, zdjęcia z kamer,
                      powiązanie z dokumentem ERP (PZ / WZ), historia.
   Konfiguracja: state.config.weigh — wagi (nazwa, magazyn, działka legalizacyjna), tary pojazdów (pamięć tary).

   Zasady:
     * masa z wagi przychodzi wyłącznie z serwera (łącznik miernika), musi być w ruhelage (stabilna) i świeża — przeglądarka
       nie może podać „masy z wagi”; ręczny wpis masy wymaga uprawnienia „weigh.manual” i powodu (oznaczony na kwicie),
     * kwit nie zmienia stanu magazynu — masa trafia do dokumentu PZ / WZ (tonaż rzeczywisty) przy jego wystawieniu,
     * jeden otwarty kwit na pojazd i wagę; kwitów nie usuwa się — anuluje się je z powodem,
     * każda zmiana ma wpis w dzienniku audytu.
   Odczyt danych miernika: parseReading() — format kwitu (Druckbeleg) miernika RHEWA 82c („Nr.”, data, „Brutto / Tara /
   Netto”, jednostka g / kg / t), formaty jednowierszowe (np. „ST,GS,+  12340 kg”) i wyrażenie regularne z konfiguracji
   (dla bloku poleceń ustawionego przez serwis RHEWA). Moduł działa w przeglądarce i w Node (serwer, łącznik, testy).
   ========================================================================= */
(function (root) {
  "use strict";
  const R = root.RIW || (typeof require === "function" ? require("./engine.js") : null);
  const { byId, can, canAccessWh, Dates, NumParse, uid } = R;
  const t = (s, p) => R.I18N.t(s, p);
  const N_ = s => s;
  const str = (v, max) => String(v == null ? "" : v).trim().replace(/\s+/g, " ").slice(0, max || 200);
  const nowOf = ctx => (ctx && ctx.now) || new Date().toISOString();
  const todayOf = ctx => (ctx && ctx.today) || Dates.localToday();
  const col = state => Array.isArray(state.weighings) ? state.weighings : (state.weighings = []);
  const put = (state, rec) => { const a = col(state), i = a.findIndex(x => x.id === rec.id); if (i >= 0) a[i] = rec; else a.push(rec); return rec; };
  const bad = (error, extra) => Object.assign({ ok: false, error }, extra || {});
  const deny = msg => ({ ok: false, code: "FORBIDDEN", error: msg || t("Nie masz uprawnień do wykonania tej operacji.") });

  const DIRS = { IN: N_("Przyjęcie (wjazd z ładunkiem)"), OUT: N_("Wydanie (wjazd pusty, wyjazd z ładunkiem)") };
  const STATUS = { OPEN: N_("Na wadze / na placu — czeka na drugie ważenie"), CLOSED: N_("Zamknięty"), CANCELLED: N_("Anulowany") };
  const SOURCES = { scale: N_("waga"), manual: N_("wpis ręczny"), tare: N_("tara z pamięci"), sim: N_("symulator") };
  const MAX_KG = 100000, MAX_AGE_MS = 15000, MIN_NET_KG = 20, MIN_VEHICLE_KG = 500;
  /** Numer rejestracyjny do porównań: wielkie litery, bez spacji i myślników. */
  const plateKey = v => String(v || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  const plateShow = v => str(v, 20).toUpperCase();

  /* ------------------------------------------------------------------ */
  /* Odczyt danych z miernika                                            */
  /* ------------------------------------------------------------------ */
  const UNIT_KG = { g: 0.001, kg: 1, t: 1000 };
  const num = s => { const v = Number(String(s).replace(/\s/g, "").replace(",", ".")); return Number.isFinite(v) ? v : null; };
  const toKg = (v, unit) => { const k = UNIT_KG[String(unit || "kg").toLowerCase()]; return v === null || !k ? null : Math.round(v * k * 1000) / 1000; };
  /**
   * Odczyt telegramu / kwitu miernika. Zwraca { kg, gross, tare, net, unit, stable, ticketNo, date, time, kind } albo null.
   * opts: { format: "auto" | "ticket" | "line" | "regex", regex: "…(?<value>…)…(?<unit>…)…" }
   */
  function parseReading(text, opts) {
    const o = opts || {}, raw = String(text || "").replace(/\u0002|\u0003/g, "\n");
    if (!raw.trim()) return null;
    if (o.format === "regex" && o.regex) {
      let re; try { re = new RegExp(o.regex, "m"); } catch (e) { return null; }
      const m = re.exec(raw); if (!m || !m.groups) return null;
      const g = m.groups, v = num(g.value || g.kg || g.weight), unit = (g.unit || "kg").toLowerCase();
      const kg = g.kg ? num(g.kg) : toKg(v, unit);
      if (kg === null) return null;
      const st = g.stable !== undefined ? /^(st|s|1|ok|stable|r)$/i.test(g.stable.trim()) : true;
      return { kg, net: kg, unit, stable: st, ticketNo: g.no || "", kind: "regex" };
    }
    // kwit (Druckbeleg) miernika RHEWA: „Nr. 1110 15.03.2018 14:18”, „Brutto 500 g”, „Tara 100 g”, „E Netto 400 g”
    if (o.format !== "line") {
      const F = { gross: /^(?:[EC]\s+)?(?:Brutto|Gross|Bruto|B)\b[\s:]*([-+]?\s*[\d\s.,]+)\s*(t|kg|g)\b/im, tare: /^(?:[EC]\s+)?(?:Tara|Tare|PT|T)\b[\s:]*([-+]?\s*[\d\s.,]+)\s*(t|kg|g)\b/im, net: /^(?:[EC]\s+)?(?:Netto|Net|N)\b[\s:]*([-+]?\s*[\d\s.,]+)\s*(t|kg|g)\b/im };
      const val = k => { const m = F[k].exec(raw); return m ? toKg(num(m[1]), m[2]) : null; };
      const unitOf = () => { const m = /(?:Brutto|Gross|Netto|Net)\b[\s:]*[-+]?\s*[\d\s.,]+\s*(t|kg|g)\b/i.exec(raw); return m ? m[1].toLowerCase() : "kg"; };
      const gross = val("gross"), tare = val("tare"), net = val("net");
      if (gross !== null || net !== null) {
        const head = /(?:Nr\.?|No\.?)\s*(\d+)\s+(\d{2}\.\d{2}\.\d{4})?\s*(\d{2}:\d{2})?/i.exec(raw);
        const alibi = /(?:Alibi|Lfd\.?\s*Nr\.?|Eichspeicher)[\s:.]*(\d+)/i.exec(raw);
        const kg = gross !== null ? gross : net;
        return { kg, gross: gross !== null ? gross : (net !== null && tare !== null ? net + tare : kg), tare, net: net !== null ? net : (gross !== null && tare !== null ? gross - tare : null),
          unit: unitOf(), stable: true, ticketNo: head ? head[1] : "", date: head && head[2] ? head[2].split(".").reverse().join("-") : "", time: head && head[3] || "", alibi: alibi ? alibi[1] : "", kind: "ticket" };
      }
      if (o.format === "ticket") return null;
    }
    // jednowierszowy: „ST,GS,+  12340 kg”, „US,NT,  12.34 t”, „W: 12340kg”, „  12340 kg M”
    const lines = raw.split(/[\r\n]+/).map(x => x.trim()).filter(Boolean);
    for (let i = lines.length - 1; i >= 0; i--) {
      const L = lines[i], m = /([-+]?\s*\d[\d\s]*(?:[.,]\d+)?)\s*(t|kg|g)\b/i.exec(L);
      if (!m) continue;
      const kg = toKg(num(m[1]), m[2]);
      if (kg === null) continue;
      const unstable = /\b(US|M|MOTION|UNSTABLE|D)\b/i.test(L) || /\?/.test(L);
      const stable = !unstable && (/\b(ST|S|STABLE|R)\b/i.test(L) || !/\b(US|ST)\b/i.test(L));
      return { kg, net: kg, unit: m[2].toLowerCase(), stable, ticketNo: "", kind: "line" };
    }
    return null;
  }

  /* ------------------------------------------------------------------ */
  /* Konfiguracja, tary, obliczenia                                     */
  /* ------------------------------------------------------------------ */
  const cfgOf = state => (state.config && state.config.weigh) || {};
  /** Wagi: z konfiguracji albo domyślna „Waga 1” w magazynie użytkownika. */
  function scales(state) {
    const list = (cfgOf(state).scales || []).filter(s => s && s.id);
    return list.length ? list : [{ id: "S1", name: t("Waga najazdowa 1"), whId: (state.warehouses && state.warehouses[0] && state.warehouses[0].id) || "", division: 20, max: 60000 }];
  }
  const scaleOf = (state, id) => scales(state).find(s => s.id === id) || null;
  const tareOf = (state, plate) => (cfgOf(state).tares || {})[plateKey(plate)] || null;
  /** Brutto / tara / netto z dwóch ważeń (brutto = większa masa). */
  function compute(w) {
    if (!w.w1 || !w.w2) return { gross: null, tare: null, net: null, swapped: false };
    const a = Number(w.w1.kg), b = Number(w.w2.kg), gross = Math.max(a, b), tare = Math.min(a, b);
    const expectGrossFirst = w.direction === "IN";
    const swapped = expectGrossFirst ? a < b : a > b;
    return { gross, tare, net: Math.round((gross - tare) * 1000) / 1000, swapped };
  }
  function nextNo(state, date) {
    const [y, m] = String(date).slice(0, 7).split("-"), re = new RegExp(`^KW/(\\d+)/${m}/${y}$`);
    let max = 0;
    for (const x of col(state)) { const r = re.exec(x.no || ""); if (r) max = Math.max(max, Number(r[1])); }
    return `KW/${String(max + 1).padStart(4, "0")}/${m}/${y}`;
  }
  function log(state, ctx, w, action, before, after) {
    const a = R.audit(state, ctx, { entity: "weighing", entityId: w.id, opNo: w.no, event: "weighing", action, before: before || null, after: after || null, source: (ctx && ctx.source) || N_("Waga") });
    a.whId = w.whId || null;
    return a;
  }

  /**
   * Ważenie z odczytu: { kg, stable, at, src: "scale" | "sim", ticketNo, alibi, device } — serwer dołącza odczyt miernika;
   * albo wpis ręczny: { kg, src: "manual", reason }. Zwraca { ok, w } albo błąd.
   */
  function weightFrom(state, a, ctx, user, scale) {
    const r = a.reading || {};
    const src = r.src === "manual" ? "manual" : r.src === "sim" ? "sim" : r.src === "scale" ? "scale" : "";
    if (!src) return bad(t("Brak odczytu wagi — połącz miernik albo wpisz masę ręcznie"));
    const v = typeof r.kg === "number" ? r.kg : NumParse.parse(r.kg).value;
    if (!Number.isFinite(v) || v < 0 || v > MAX_KG) return bad(t("Nieprawidłowa masa (0–100 000 kg)"));
    if (v < MIN_VEHICLE_KG) return bad(t("Na wadze nie ma pojazdu (masa poniżej {n} kg)", { n: MIN_VEHICLE_KG }));
    const w = { kg: Math.round(v), at: nowOf(ctx), by: user.name, src };
    if (src === "manual") {
      if (!can(user, "weigh.manual")) return deny(t("Ręczny wpis masy wymaga uprawnienia „Waga — wpis ręczny”"));
      if (String(r.reason || "").trim().length < 5) return bad(t("Podaj powód ręcznego wpisu masy (co najmniej 5 znaków)"));
      w.reason = str(r.reason, 300);
    } else {
      if (!r.stable) return bad(t("Waga nie jest w spoczynku (masa niestabilna) — poczekaj na ustabilizowanie"));
      const age = Date.parse(nowOf(ctx)) - Date.parse(r.at || ""), maxAge = Math.min(Number(r.maxAgeMs) > 0 ? Number(r.maxAgeMs) : MAX_AGE_MS, 600000);
      if (!(age >= -5000 && age <= maxAge)) return bad(t("Odczyt wagi jest nieaktualny — sprawdź połączenie z miernikiem"));
      w.readAt = r.at; w.ticketNo = str(r.ticketNo, 20); w.alibi = str(r.alibi, 20); w.device = str(r.device, 60);
      // ten sam wydruk miernika (numer kwitu / pamięci legalizacyjnej) nie może posłużyć do dwóch ważeń
      const ref = w.alibi || w.ticketNo;
      if (ref && col(state).some(x => x.status !== "CANCELLED" && [x.w1, x.w2].some(y => y && y.src !== "manual" && (y.alibi || y.ticketNo) === ref && y.device === w.device && String(y.readAt || "").slice(0, 10) === String(r.at).slice(0, 10))))
        return bad(t("Odczyt miernika nr {n} został już użyty w innym ważeniu — wykonaj nowy wydruk na mierniku", { n: ref }));
      const d = scale && Number(scale.division) > 0 ? Number(scale.division) : 0;
      if (d && Math.abs(w.kg / d - Math.round(w.kg / d)) > 1e-6) w.offDivision = true;
    }
    if (Array.isArray(a.images)) w.images = a.images.filter(i => i && /^[\p{L}\p{N} ._/-]{3,240}$/u.test(String(i.key || "")) && !String(i.key).includes("..")).slice(0, 4).map(i => ({ cam: str(i.cam, 20), key: String(i.key), at: str(i.at, 40) }));
    if (a.plateRead && a.plateRead.plate) w.plateRead = { plate: plateShow(a.plateRead.plate), confidence: Number(a.plateRead.confidence) || null, at: str(a.plateRead.at, 40) };
    return { ok: true, w };
  }

  /* ------------------------------------------------------------------ */
  /* Komendy                                                             */
  /* ------------------------------------------------------------------ */
  /** Pierwsze ważenie (otwiera kwit) albo ważenie jednorazowe z tarą z pamięci (zamyka od razu). */
  function first(state, a, ctx) {
    const user = ctx && ctx.user;
    if (!can(user, "weigh.run")) return deny();
    const scale = scaleOf(state, a.scaleId || "S1");
    if (!scale) return bad(t("Nie znaleziono wagi"));
    const whId = a.whId || scale.whId;
    if (!byId(state.warehouses, whId)) return bad(t("Wybierz magazyn"));
    if (!canAccessWh(user, whId)) return deny(t("Brak dostępu do magazynu {w}", { w: (byId(state.warehouses, whId) || {}).name || whId }));
    const plate = plateShow(a.plate);
    if (plateKey(plate).length < 4) return bad(t("Podaj numer rejestracyjny pojazdu"));
    if (!DIRS[a.direction]) return bad(t("Wybierz kierunek: przyjęcie albo wydanie"));
    if (col(state).some(x => x.status === "OPEN" && x.scaleId === scale.id && plateKey(x.plate) === plateKey(plate))) return bad(t("Pojazd {p} ma już otwarty kwit — wykonaj drugie ważenie", { p: plate }));
    if (a.partnerId && !byId(state.partners || [], a.partnerId)) return bad(t("Wybierz kontrahenta"));
    if (a.productId && !byId(state.products, a.productId)) return bad(t("Wybierz produkt"));
    const wf = weightFrom(state, a, ctx, user, scale);
    if (!wf.ok) return wf;
    const ts = nowOf(ctx);
    const rec = { id: uid("wg"), no: nextNo(state, todayOf(ctx)), date: todayOf(ctx), scaleId: scale.id, whId, direction: a.direction, status: "OPEN", plate, plateKey: plateKey(plate),
      trailer: plateShow(a.trailer), driver: str(a.driver, 120), carrier: str(a.carrier, 160), partnerId: a.partnerId || "", partnerName: a.partnerId ? "" : str(a.partnerName, 200),
      productId: a.productId || "", notes: str(a.notes, 1000), orderId: str(a.orderId, 60), w1: wf.w, w2: null, gross: null, tare: null, net: null, opId: "", opNo: "",
      createdAt: ts, createdBy: user.name, createdById: user.id, history: [{ at: ts, by: user.name, action: t("pierwsze ważenie: {kg} kg ({s})", { kg: wf.w.kg, s: t(SOURCES[wf.w.src]) }) }] };
    // ważenie jednorazowe: tara z pamięci pojazdu
    if (a.useTare) {
      const tr = tareOf(state, plate);
      if (!tr) return bad(t("Brak zapamiętanej tary pojazdu {p}", { p: plate }));
      rec.w2 = { kg: Math.round(tr.kg), at: ts, by: user.name, src: "tare", tareAt: tr.at };
      Object.assign(rec, compute(rec), { status: "CLOSED", closedAt: ts });
      delete rec.swapped;
      if (rec.net < MIN_NET_KG) return bad(t("Masa netto poniżej {n} kg — sprawdź ważenie i tarę", { n: MIN_NET_KG }));
      rec.history.push({ at: ts, by: user.name, action: t("tara z pamięci: {kg} kg — kwit zamknięty", { kg: rec.w2.kg }) });
    }
    put(state, rec); state.rev += 1;
    log(state, ctx, rec, rec.status === "CLOSED" ? N_("Kwit wagowy — ważenie z tarą z pamięci") : N_("Kwit wagowy — pierwsze ważenie"), null,
      { pojazd: plate, kierunek: t(DIRS[rec.direction]), masa_kg: rec.w1.kg, zrodlo: t(SOURCES[rec.w1.src]), powod: rec.w1.reason, netto_kg: rec.net === null ? undefined : rec.net });
    return { ok: true, weighing: rec };
  }
  /** Drugie ważenie — zamyka kwit, wylicza brutto / tarę / netto; opcjonalnie zapamiętuje tarę pojazdu. */
  function second(state, a, ctx) {
    const user = ctx && ctx.user;
    if (!can(user, "weigh.run")) return deny();
    const old = byId(col(state), a.id);
    if (!old) return bad(t("Nie znaleziono kwitu wagowego"));
    if (!canAccessWh(user, old.whId)) return deny();
    if (old.status !== "OPEN") return bad(t("Kwit nie czeka na drugie ważenie"));
    const wf = weightFrom(state, a, ctx, user, scaleOf(state, old.scaleId));
    if (!wf.ok) return wf;
    const ts = nowOf(ctx), rec = Object.assign({}, old, { w2: wf.w });
    const c = compute(rec);
    if (c.net < MIN_NET_KG) return bad(t("Masa netto poniżej {n} kg — sprawdź, czy pojazd został rozładowany / załadowany", { n: MIN_NET_KG }));
    if (c.swapped && !a.confirmSwap) return bad(t("Drugie ważenie nie pasuje do kierunku ({d}) — potwierdź albo zmień kierunek", { d: t(DIRS[old.direction]) }), { code: "SWAP" });
    Object.assign(rec, { gross: c.gross, tare: c.tare, net: c.net, status: "CLOSED", closedAt: ts, swapped: c.swapped || undefined });
    for (const k of ["partnerId", "productId", "notes", "driver", "carrier", "trailer"]) if (a[k] !== undefined) rec[k] = k === "trailer" ? plateShow(a[k]) : str(a[k], k === "notes" ? 1000 : 200);
    if (rec.partnerId && !byId(state.partners || [], rec.partnerId)) return bad(t("Wybierz kontrahenta"));
    if (rec.productId && !byId(state.products, rec.productId)) return bad(t("Wybierz produkt"));
    rec.history = (old.history || []).concat({ at: ts, by: user.name, action: t("drugie ważenie: {kg} kg ({s}); netto {n} kg", { kg: wf.w.kg, s: t(SOURCES[wf.w.src]), n: c.net }) });
    put(state, rec);
    if (a.saveTare) {
      const tares = Object.assign({}, cfgOf(state).tares || {});
      tares[rec.plateKey] = { kg: c.tare, at: ts, by: user.name, plate: rec.plate };
      state.config = Object.assign({}, state.config, { weigh: Object.assign({}, cfgOf(state), { tares }) });
    }
    state.rev += 1;
    log(state, ctx, rec, N_("Kwit wagowy — drugie ważenie (zamknięcie)"), { status: "OPEN" }, { brutto_kg: c.gross, tara_kg: c.tare, netto_kg: c.net, zrodlo: t(SOURCES[wf.w.src]), powod: wf.w.reason, zapamietana_tara: a.saveTare ? c.tare : undefined, odwrocony_kierunek: c.swapped || undefined });
    return { ok: true, weighing: rec };
  }
  /** Zmiana danych opisowych (pojazd, kontrahent, towar, uwagi) — masy się nie zmienia. */
  function edit(state, a, ctx) {
    const user = ctx && ctx.user;
    if (!can(user, "weigh.run")) return deny();
    const old = byId(col(state), a.id);
    if (!old) return bad(t("Nie znaleziono kwitu wagowego"));
    if (!canAccessWh(user, old.whId)) return deny();
    if (old.status === "CANCELLED") return bad(t("Kwit jest anulowany"));
    if (old.opId && a.direction && a.direction !== old.direction) return bad(t("Kwit jest powiązany z dokumentem — kierunku nie można zmienić"));
    const rec = Object.assign({}, old);
    if (a.plate !== undefined) { const p = plateShow(a.plate); if (plateKey(p).length < 4) return bad(t("Podaj numer rejestracyjny pojazdu")); rec.plate = p; rec.plateKey = plateKey(p); }
    if (a.direction !== undefined) { if (!DIRS[a.direction]) return bad(t("Wybierz kierunek: przyjęcie albo wydanie")); rec.direction = a.direction; }
    for (const k of ["driver", "carrier", "notes", "partnerName"]) if (a[k] !== undefined) rec[k] = str(a[k], k === "notes" ? 1000 : 200);
    if (a.trailer !== undefined) rec.trailer = plateShow(a.trailer);
    if (a.partnerId !== undefined) { if (a.partnerId && !byId(state.partners || [], a.partnerId)) return bad(t("Wybierz kontrahenta")); rec.partnerId = a.partnerId || ""; }
    if (a.productId !== undefined) { if (a.productId && !byId(state.products, a.productId)) return bad(t("Wybierz produkt")); rec.productId = a.productId || ""; }
    if (rec.w2) Object.assign(rec, (({ gross, tare, net }) => ({ gross, tare, net }))(compute(rec)));
    const ts = nowOf(ctx);
    rec.history = (old.history || []).concat({ at: ts, by: user.name, action: t("zmiana danych kwitu") });
    put(state, rec); state.rev += 1;
    log(state, ctx, rec, N_("Kwit wagowy — zmiana danych"), { pojazd: old.plate, kierunek: old.direction, kontrahent: old.partnerId || old.partnerName }, { pojazd: rec.plate, kierunek: rec.direction, kontrahent: rec.partnerId || rec.partnerName });
    return { ok: true, weighing: rec };
  }
  function cancel(state, a, ctx) {
    const user = ctx && ctx.user;
    if (!can(user, "weigh.run")) return deny();
    const old = byId(col(state), a.id);
    if (!old) return bad(t("Nie znaleziono kwitu wagowego"));
    if (!canAccessWh(user, old.whId)) return deny();
    if (old.status === "CANCELLED") return bad(t("Kwit jest już anulowany"));
    if (old.opId) return bad(t("Kwit jest powiązany z dokumentem {no} — najpierw odłącz dokument", { no: old.opNo }));
    if (String(a.reason || "").trim().length < 5) return bad(t("Podaj powód anulowania (co najmniej 5 znaków)"));
    const ts = nowOf(ctx), rec = Object.assign({}, old, { status: "CANCELLED", cancel: { at: ts, by: user.name, reason: str(a.reason, 300) } });
    rec.history = (old.history || []).concat({ at: ts, by: user.name, action: t("anulowanie: {r}", { r: rec.cancel.reason }) });
    put(state, rec); state.rev += 1;
    log(state, ctx, rec, N_("Kwit wagowy — anulowanie"), { status: old.status }, { status: "CANCELLED", powod: rec.cancel.reason });
    return { ok: true, weighing: rec };
  }
  /** Powiązanie z dokumentem ERP (po opId albo po idemKey operacji utworzonej z kwitu); remove — odłączenie. */
  function link(state, a, ctx) {
    const user = ctx && ctx.user;
    if (!can(user, "weigh.run")) return deny();
    const old = byId(col(state), a.id);
    if (!old) return bad(t("Nie znaleziono kwitu wagowego"));
    if (!canAccessWh(user, old.whId)) return deny();
    const ts = nowOf(ctx);
    if (a.remove) {
      if (!old.opId) return bad(t("Kwit nie jest powiązany z dokumentem"));
      const rec = Object.assign({}, old, { opId: "", opNo: "", history: (old.history || []).concat({ at: ts, by: user.name, action: t("odłączenie dokumentu {no}", { no: old.opNo }) }) });
      put(state, rec); state.rev += 1;
      log(state, ctx, rec, N_("Kwit wagowy — odłączenie dokumentu"), { dokument: old.opNo }, null);
      return { ok: true, weighing: rec };
    }
    if (old.status !== "CLOSED") return bad(t("Dokument wiąże się z zamkniętym kwitem (po obu ważeniach)"));
    const op = a.opId ? byId(state.operations || [], a.opId) : (state.operations || []).find(o => a.idemKey && o.idemKey === a.idemKey);
    if (!op) return bad(t("Nie znaleziono dokumentu"));
    if (op.status === "CANCELLED") return bad(t("Dokument jest anulowany"));
    const okType = old.direction === "IN" ? op.type === "ZAKUP" || op.type === "MM" : op.type === "SPRZEDAZ" || op.type === "MM" || (op.type === "ZAKUP" && op.input && op.input.sale && op.input.sale.enabled);
    if (!okType) return bad(old.direction === "IN" ? t("Do przyjęcia wiąże się dokument zakupu (PZ) albo MM") : t("Do wydania wiąże się dokument sprzedaży (WZ) albo MM"));
    const other = col(state).find(x => x.id !== old.id && x.status !== "CANCELLED" && x.opId === op.id);
    if (other && !a.allowShared) return bad(t("Dokument {no} jest już powiązany z kwitem {k}", { no: op.no, k: other.no }));
    const rec = Object.assign({}, old, { opId: op.id, opNo: op.no, history: (old.history || []).concat({ at: ts, by: user.name, action: t("powiązanie z dokumentem {no}", { no: op.no }) }) });
    put(state, rec); state.rev += 1;
    log(state, ctx, rec, N_("Kwit wagowy — powiązanie z dokumentem"), null, { dokument: op.no, netto_kg: rec.net });
    return { ok: true, weighing: rec };
  }
  /** Konfiguracja wag i tar (administrator / kierownik). */
  function saveConfig(state, a, ctx) {
    const user = ctx && ctx.user;
    if (!can(user, "weigh.manual")) return deny();
    const c = Object.assign({}, cfgOf(state)), before = { wagi: (c.scales || []).length, tary: Object.keys(c.tares || {}).length };
    if (a.scales !== undefined) {
      const list = [];
      for (const s of (Array.isArray(a.scales) ? a.scales : []).slice(0, 8)) {
        const id = str(s.id, 8).toUpperCase(), name = str(s.name, 80);
        if (!/^S\d{1,2}$/.test(id)) return bad(t("Identyfikator wagi: S1, S2…"));
        if (!name) return bad(t("Podaj nazwę wagi"));
        if (s.whId && !byId(state.warehouses, s.whId)) return bad(t("Wybierz magazyn"));
        const div = NumParse.parse(s.division), max = NumParse.parse(s.max);
        list.push({ id, name, whId: s.whId || "", division: div.ok && div.value > 0 && div.value <= 1000 ? div.value : 20, max: max.ok && max.value > 0 && max.value <= MAX_KG ? max.value : 60000 });
      }
      c.scales = list;
    }
    if (a.tare) {
      const tares = Object.assign({}, c.tares || {}), k = plateKey(a.tare.plate);
      if (k.length < 4) return bad(t("Podaj numer rejestracyjny pojazdu"));
      if (a.tare.remove) delete tares[k];
      else { const v = NumParse.parse(a.tare.kg); if (!v.ok || v.value <= 0 || v.value > MAX_KG) return bad(t("Nieprawidłowa masa (0–100 000 kg)")); tares[k] = { kg: Math.round(v.value), at: nowOf(ctx), by: user.name, plate: plateShow(a.tare.plate), manual: true }; }
      c.tares = tares;
    }
    state.config = Object.assign({}, state.config, { weigh: c }); state.rev += 1;
    R.audit(state, ctx, { entity: "settings", entityId: "weigh", opNo: t("Wagi"), event: "settings", action: N_("Wagi — zmiana konfiguracji"), before, after: { wagi: (c.scales || []).length, tary: Object.keys(c.tares || {}).length, pojazd: a.tare ? plateShow(a.tare.plate) : undefined }, source: N_("Waga") });
    return { ok: true, config: c };
  }

  /** Dane przykładowe (oznaczone). */
  function sample(state, today) {
    col(state);
    if (state.weighings.length) return;
    const ts = h => `${today}T${h}:00.000Z`, by = "Adrian Wojciechowski";
    const mk = (n, o) => Object.assign({ id: "wg_demo" + n, no: `KW/${String(n).padStart(4, "0")}/${today.slice(5, 7)}/${today.slice(0, 4)}`, date: today, scaleId: "S1", whId: "wh_zab", createdAt: ts("07:10"), createdBy: by, createdById: "u_mag", opId: "", opNo: "", trailer: "", driver: "", carrier: "", notes: "", demo: true }, o);
    state.weighings.push(
      mk(1, { direction: "IN", status: "CLOSED", plate: "SZA 7K901", plateKey: "SZA7K901", carrier: "DAP Trans", partnerId: "pa_lander", productId: "pr_zr_tow", w1: { kg: 39840, at: ts("07:12"), by, src: "sim" }, w2: { kg: 15220, at: ts("07:48"), by, src: "sim" }, gross: 39840, tare: 15220, net: 24620, closedAt: ts("07:48"), history: [{ at: ts("07:12"), by, action: "pierwsze ważenie: 39840 kg (symulator)" }, { at: ts("07:48"), by, action: "drugie ważenie: 15220 kg (symulator); netto 24620 kg" }] }),
      mk(2, { direction: "IN", status: "OPEN", plate: "ESI 18734", plateKey: "ESI18734", carrier: "ESI Logistics", partnerId: "pa_drwal", productId: "pr_drewno", w1: { kg: 41260, at: ts("08:05"), by, src: "sim" }, w2: null, gross: null, tare: null, net: null, history: [{ at: ts("08:05"), by, action: "pierwsze ważenie: 41260 kg (symulator)" }] })
    );
    state.config = Object.assign({}, state.config, { weigh: Object.assign({ scales: [{ id: "S1", name: "Waga najazdowa RiC Zabrze (RHEWA 82c-2)", whId: "wh_zab", division: 20, max: 60000 }], tares: { SZA7K902: { kg: 14980, at: ts("06:00"), by, plate: "SZA 7K902" } } }, cfgOf(state)) });
  }

  const Weigh = { DIRS, STATUS, SOURCES, MAX_KG, MAX_AGE_MS, MIN_NET_KG, MIN_VEHICLE_KG, plateKey, plateShow, parseReading, scales, scaleOf, tareOf, compute, nextNo, first, second, edit, cancel, link, saveConfig, sample };
  R.Weigh = Weigh;
  if (typeof module !== "undefined" && module.exports) module.exports = Weigh;
})(typeof globalThis !== "undefined" ? globalThis : this);
