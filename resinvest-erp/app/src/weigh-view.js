/* =========================================================================
   ResInvest ERP 3.18 — Waga i kwity wagowe (ekran)

   Stanowisko wagowe: masa na żywo z miernika (RHEWA 82c przez serwer: /api/scale/live), spoczynek / ruch / brak połączenia,
   podgląd dwóch kamer (numery rejestracyjne — z odczytanym numerem; ładunek na naczepie z góry), formularz pojazdu,
   pierwsze i drugie ważenie (zdjęcia z kamer zapisuje serwer w chwili ważenia), ważenie z tarą z pamięci, wpis ręczny
   z powodem (uprawnienie „weigh.manual”). Pojazdy na placu (otwarte kwity), rejestr kwitów z filtrami i eksportem,
   karta kwitu (ważenia, zdjęcia, historia), wydruk kwitu na papierze firmowym, dokument PZ / WZ z kwitu (formularz
   operacji z tonażem z wagi) i powiązanie kwitu z dokumentem.
   Tryb bez serwera: brak połączenia z miernikiem — symulator (szkolenie, oznaczony) albo wpis ręczny.
   Logika i walidacja w silniku (R.Weigh); masa z wagi przychodzi tylko z serwera.
   ========================================================================= */
(function (root) {
  "use strict";
  const UI = root.RIWUI;
  const { R, t, esc, $, $$, ic, Toast, Modal, Store, App, Views, ServerBackend, ssGet, ssSet } = UI;
  const W = R.Weigh, { Dates } = R;
  const SRC = "Waga";
  const PENDING = "riw.weigh.pending";
  const ST = () => Store.state;
  const T = () => App.tabs.weigh || (App.tabs.weigh = { q: "", status: "", dir: "", from: "", to: "", wh: "", sel: "", scaleId: "", sim: false, f: {} });
  const can = p => App.can(p);
  const server = () => Store.mode === "server";
  const fld = (id, label, inner, cls) => `<div class="field ${cls || ""}"><label for="${id}">${esc(label)}</label>${inner}</div>`;
  const val = v => v === null || v === undefined ? "" : v;
  const inp = (id, v, attrs) => `<input class="ctrl" id="${id}" value="${esc(val(v))}" ${attrs || ""}>`;
  const sel = (id, opts, v, attrs) => `<select class="ctrl" id="${id}" ${attrs || ""}>${opts.map(([k, l]) => `<option value="${esc(k)}" ${String(k) === String(val(v)) ? "selected" : ""}>${esc(l)}</option>`).join("")}</select>`;
  const gv = (m, id) => { const el = $("#" + id, m && m.el ? m.el : m); return el ? (el.type === "checkbox" ? el.checked : el.value) : undefined; };
  const kgf = v => v === null || v === undefined || v === "" ? "—" : String(Math.round(Number(v))).replace(/\B(?=(\d{3})+(?!\d))/g, " ");
  const tons = kg => (Math.round(Number(kg)) / 1000).toFixed(3).replace(".", ",");
  const dtpl = ts => ts ? `${Dates.pl(String(ts).slice(0, 10))} ${new Date(ts).toTimeString().slice(0, 5)}` : "";
  const tm = ts => ts ? new Date(ts).toTimeString().slice(0, 5) : "";
  const errText = res => [res.error, res.errors ? Object.values(res.errors).join("; ") : ""].filter(Boolean).join(" — ");
  const partnerName = w => w.partnerId ? ((R.byId(ST().partners || [], w.partnerId) || {}).name || "") : (w.partnerName || "");
  const productName = w => w.productId ? ((R.byId(ST().products || [], w.productId) || {}).name || "") : "";
  const srcLabel = x => x ? t(W.SOURCES[x.src] || x.src) : "";
  const dirShort = d => d === "IN" ? t("Przyjęcie") : t("Wydanie");
  const badge = w => `<span class="badge wg-st-${esc(w.status)}">${esc(w.status === "OPEN" ? t("Na placu") : w.status === "CLOSED" ? t("Zamknięty") : t("Anulowany"))}</span>`;
  const imgUrl = (w, i) => `/api/scale/image?id=${encodeURIComponent(w.id)}&key=${encodeURIComponent(i.key)}`;
  const scalesAll = () => W.scales(ST());
  const myScales = () => { const acc = App.myWarehouses().map(w => w.id); return scalesAll().filter(s => !s.whId || acc.includes(s.whId)); };
  const curScale = () => { const list = myScales(), f = T(); return list.find(s => s.id === f.scaleId) || list[0] || scalesAll()[0]; };

  /* ------------------------------------------------------------------ */
  /* Odczyt na żywo: serwer (miernik) albo symulator w przeglądarce     */
  /* ------------------------------------------------------------------ */
  const LIVE = { timer: null, camTimer: null, data: null, sim: null, busy: false };
  const SIM = {
    t0: Date.now(), phase: 0, target: 0, kg: 0, stableSince: 0,
    tick() {
      const PH = [9000, 5000, 26000, 5000], el = Date.now() - this.t0;
      if (el > PH[this.phase]) { this.phase = (this.phase + 1) % 4; this.t0 = Date.now(); if (this.phase === 1) this.target = Math.random() < 0.5 ? 38000 + Math.random() * 4000 : 14000 + Math.random() * 2500; }
      const e = Date.now() - this.t0, div = (curScale() && curScale().division) || 20;
      let kg = 0, stable = true;
      if (this.phase === 1) { kg = this.target * Math.min(1, e / PH[1]) + (Math.random() - 0.5) * 400; stable = false; }
      else if (this.phase === 2) { kg = this.target + (e < 2500 ? (Math.random() - 0.5) * 140 : 0); stable = e >= 2500; }
      else if (this.phase === 3) { kg = this.target * Math.max(0, 1 - e / PH[3]); stable = false; }
      this.kg = Math.max(0, Math.round(kg / div) * div);
      return { mode: "sim", connected: true, device: t("Symulator"), reading: { kg: this.kg, stable, at: new Date().toISOString(), src: "sim", device: t("Symulator"), fresh: true } };
    }
  };
  function stopLive() { clearInterval(LIVE.timer); clearInterval(LIVE.camTimer); LIVE.timer = LIVE.camTimer = null; }
  function startLive() {
    stopLive();
    const tick = async () => {
      if (!$("#wg-kg")) return stopLive();
      if (server()) {
        if (LIVE.busy) return;
        LIVE.busy = true;
        try { const r = await ServerBackend.api("GET", `/api/scale/live?scaleId=${encodeURIComponent((curScale() || {}).id || "S1")}`); if (r && r.ok) LIVE.data = r; else LIVE.data = null; }
        catch (e) { LIVE.data = null; }
        LIVE.busy = false;
      } else LIVE.data = T().sim ? { live: SIM.tick(), plate: null, cams: {} } : null;
      paintLive();
    };
    tick();
    LIVE.timer = setInterval(tick, server() ? 800 : 500);
    if (server()) LIVE.camTimer = setInterval(refreshCams, 1500);
  }
  function refreshCams() {
    if (!$("#wg-kg")) return stopLive();
    for (const cam of ["plate", "top"]) {
      const img = $(`#wg-cam-${cam}`);
      if (!img || img.dataset.loading === "1" || !(LIVE.data && LIVE.data.cams && LIVE.data.cams[cam])) continue;
      img.dataset.loading = "1";
      const n = new Image();
      n.onload = () => { img.src = n.src; img.dataset.loading = ""; img.classList.remove("wg-off"); };
      n.onerror = () => { img.dataset.loading = ""; img.classList.add("wg-off"); };
      n.src = `/api/scale/camera?cam=${cam}&t=${Date.now()}`;
    }
  }
  /** Stan wyświetlacza masy: tekst, klasa, opis. */
  function liveState() {
    const d = LIVE.data, l = d && d.live;
    if (!l) return { kg: null, cls: "off", label: server() ? t("Brak danych z serwera") : t("Tryb bez serwera — brak połączenia z miernikiem"), hint: server() ? "" : t("Włącz symulator (szkolenie) albo wpisz masę ręcznie.") };
    if (l.mode === "off") return { kg: null, cls: "off", label: t("Waga nie jest podłączona"), hint: t("Ustawienia połączenia z miernikiem: server.env (SCALE_MODE). Możliwy wpis ręczny.") };
    if (!l.connected) return { kg: l.reading ? l.reading.kg : null, cls: "err", label: t("Brak połączenia z miernikiem"), hint: l.error || "" };
    const r = l.reading;
    if (!r) return { kg: null, cls: "wait", label: t("Połączono — czekam na odczyt"), hint: l.format === "ticket" ? t("Naciśnij „Drukuj” na mierniku — program odczyta kwit miernika.") : "" };
    if (!r.fresh) return { kg: r.kg, cls: "err", label: t("Odczyt nieaktualny"), hint: l.format === "ticket" ? t("Naciśnij „Drukuj” na mierniku.") : t("Miernik nie przysyła danych.") };
    const sim = r.src === "sim";
    return { kg: r.kg, cls: sim ? (r.stable ? "sim" : "move") : r.stable ? "ok" : "move", label: (sim ? t("SYMULACJA") + " · " : "") + (r.stable ? t("Masa stabilna") : t("Waga w ruchu — poczekaj")), hint: [l.device, r.ticketNo ? t("wydruk nr {n}", { n: r.ticketNo }) : "", r.alibi ? t("pamięć legalizacyjna {n}", { n: r.alibi }) : ""].filter(Boolean).join(" · ") };
  }
  function paintLive() {
    const s = liveState(), box = $("#wg-display");
    if (!box) return;
    box.className = `wg-display wg-${s.cls}`;
    $("#wg-kg").textContent = s.kg === null ? "— — —" : kgf(s.kg);
    $("#wg-state").textContent = s.label;
    $("#wg-hint").textContent = s.hint || "";
    const p = LIVE.data && LIVE.data.plate, pb = $("#wg-plate-read");
    if (pb) {
      pb.innerHTML = p ? `${ic("eye", 13)} ${esc(t("Kamera: {p}", { p: p.plate }))}${p.confidence ? ` <small>(${Math.round(p.confidence)}%)</small>` : ""}` : esc(t("Kamera: brak odczytu numeru"));
      pb.dataset.plate = p ? p.plate : "";
      pb.classList.toggle("wg-has", !!p);
      const fi = $("#wg-plate");
      if (p && fi && !fi.value && !T().sel && !T().f.plateTouched) { fi.value = p.plate; T().f.plate = p.plate; matchOpen(); }
    }
    const fb = $("#wg-first"), sb = $("#wg-second"), ready = (s.cls === "ok" || s.cls === "sim") && s.kg >= W.MIN_VEHICLE_KG;
    if (fb) fb.disabled = !ready;
    if (sb) sb.disabled = !ready;
  }

  /* ------------------------------------------------------------------ */
  /* Ważenie                                                             */
  /* ------------------------------------------------------------------ */
  async function capture(op, args, manual) {
    if (!server()) {
      let reading;
      if (manual) reading = { src: "manual", kg: manual.kg, reason: manual.reason };
      else {
        const l = LIVE.data && LIVE.data.live;
        if (!l || !l.reading) return { ok: false, error: t("Tryb bez serwera: brak połączenia z miernikiem — włącz symulator albo wpisz masę ręcznie") };
        reading = Object.assign({}, l.reading);
      }
      return Store.exec(op === "first" ? "weigh.first" : "weigh.second", Object.assign({}, args, { reading }), SRC);
    }
    const have = ServerBackend.haveRev();
    let r, data;
    try { r = await fetch("/api/scale/capture", { method: "POST", headers: { "X-RIW": "1", "Content-Type": "application/json" }, credentials: "same-origin", body: JSON.stringify({ op, args, manual: manual || null, haveRev: have }) }); }
    catch (e) { return { ok: false, error: t("Brak połączenia z serwerem — nic nie zapisano.") }; }
    try { data = await r.json(); } catch (e) { data = { ok: false, error: t("Nieprawidłowa odpowiedź serwera") }; }
    if (data && data.ok && ServerBackend.applyPayload(data) === null) await ServerBackend.loadState(true);
    return (data && data.res) || { ok: false, error: (data && data.error) || t("Nie zapisano") };
  }
  function collect() {
    const f = T().f, sc = curScale();
    return { scaleId: sc ? sc.id : "S1", whId: f.whId || (sc && sc.whId) || App.user().whId, plate: f.plate || "", direction: f.dir || "IN", partnerId: f.partnerId || "", productId: f.productId || "",
      trailer: f.trailer || "", driver: f.driver || "", carrier: f.carrier || "", notes: f.notes || "" };
  }
  async function manualDialog(title) {
    return new Promise(resolve => {
      const m = Modal.open({ title, sub: t("Wpis ręczny jest oznaczony na kwicie i w dzienniku zmian."), body: `<div class="fgrid">
          ${fld("wm-kg", t("Masa [kg]"), inp("wm-kg", "", 'inputmode="numeric" autocomplete="off" placeholder="np. 39840"'))}
          ${fld("wm-why", t("Powód (np. awaria miernika, kwit papierowy nr …)"), inp("wm-why", "", 'autocomplete="off"'), "span2")}</div><div id="wm-msg" class="msg"></div>`,
        footer: `<button class="btn" type="button" data-close>${esc(t("Anuluj"))}</button><button class="btn primary" type="button" id="wm-ok">${esc(t("Zapisz ważenie"))}</button>`, onClose: () => resolve(null) });
      $("#wm-ok", m.el).onclick = () => {
        const kg = gv(m, "wm-kg"), reason = gv(m, "wm-why");
        if (!R.NumParse.parse(kg).ok) { $("#wm-msg", m.el).className = "msg err"; $("#wm-msg", m.el).textContent = t("Podaj masę w kilogramach"); return; }
        if (String(reason).trim().length < 5) { $("#wm-msg", m.el).className = "msg err"; $("#wm-msg", m.el).textContent = t("Podaj powód ręcznego wpisu masy (co najmniej 5 znaków)"); return; }
        resolve({ kg, reason }); m.close();
      };
      setTimeout(() => { const x = $("#wm-kg", m.el); if (x) x.focus(); }, 30);
    });
  }
  async function doWeigh(op, useManual) {
    const f = T().f;
    let manual = null;
    if (useManual) { manual = await manualDialog(op === "first" ? t("Pierwsze ważenie — wpis ręczny") : t("Drugie ważenie — wpis ręczny")); if (!manual) return; }
    let args;
    if (op === "first") { args = collect(); if (f.useTare) args.useTare = true; }
    else {
      const c = collect();
      args = { id: T().sel, saveTare: !!f.saveTare, partnerId: c.partnerId, productId: c.productId, driver: c.driver, carrier: c.carrier, trailer: c.trailer, notes: c.notes };
    }
    const btn = $(op === "first" ? "#wg-first" : "#wg-second"); if (btn) btn.disabled = true;
    let res = await capture(op, args, manual);
    if (!res.ok && res.code === "SWAP") {
      const q = await Modal.confirm({ title: t("Drugie ważenie nie pasuje do kierunku"), text: errText(res) + " " + t("Zapisać mimo to? (brutto = większa masa)"), ok: t("Zapisz") });
      if (!q.ok) { if (btn) btn.disabled = false; return; }
      res = await capture(op, Object.assign(args, { confirmSwap: true }), manual);
    }
    if (btn) btn.disabled = false;
    if (!res.ok) return Toast.err(t("Nie zapisano ważenia"), errText(res));
    const w = res.weighing;
    Toast.ok(w.status === "CLOSED" ? t("Kwit {no} zamknięty: netto {kg} kg", { no: w.no, kg: kgf(w.net) }) : t("Pierwsze ważenie zapisane: {no}, {kg} kg", { no: w.no, kg: kgf(w.w1.kg) }));
    const keep = { dir: f.dir, whId: f.whId };
    T().f = keep; T().sel = "";
    App.render();
    if (w.status === "CLOSED") setTimeout(() => kwitCard(w.id), 60);
  }
  /** Numer wpisany / odczytany pasuje do pojazdu na placu → tryb drugiego ważenia. */
  function matchOpen() {
    const f = T().f, k = W.plateKey(f.plate), sc = curScale();
    if (T().sel || k.length < 4) return;
    const o = (ST().weighings || []).find(w => w.status === "OPEN" && w.plateKey === k && (!sc || w.scaleId === sc.id));
    if (o) { selectOpen(o.id); Toast.info(t("Pojazd {p} jest na placu — drugie ważenie", { p: o.plate })); }
  }
  function selectOpen(id) {
    const w = R.byId(ST().weighings || [], id);
    if (!w) return;
    T().sel = w.id;
    T().f = Object.assign({}, T().f, { plate: w.plate, dir: w.direction, partnerId: w.partnerId, productId: w.productId, trailer: w.trailer, driver: w.driver, carrier: w.carrier, notes: w.notes, useTare: false, saveTare: false });
    App.render();
    setTimeout(() => { const b = $("#wg-second"); if (b) b.scrollIntoView({ block: "nearest", behavior: "smooth" }); }, 50);
  }

  /* ------------------------------------------------------------------ */
  /* Kwit wagowy — wydruk na papierze firmowym                          */
  /* ------------------------------------------------------------------ */
  function kwitHtml(w) {
    const S = ST(), L = UI.Orders.letterhead(), wh = R.byId(S.warehouses, w.whId), sc = W.scaleOf(S, w.scaleId);
    const p = w.partnerId ? R.byId(S.partners || [], w.partnerId) : null;
    const row = (k, v) => `<tr><th>${esc(k)}</th><td>${v}</td></tr>`;
    const wrow = (n, x) => x ? `<tr><td>${n}</td><td class="r"><b>${kgf(x.kg)}</b> kg</td><td>${esc(dtpl(x.at))}</td><td>${esc(srcLabel(x))}${x.ticketNo ? ` · wydruk miernika nr ${esc(x.ticketNo)}` : ""}${x.alibi ? ` · pamięć legalizacyjna ${esc(x.alibi)}` : ""}${x.reason ? `<br><small>powód: ${esc(x.reason)}</small>` : ""}</td><td>${esc(x.by || "")}</td></tr>` : `<tr><td>${n}</td><td class="r">—</td><td colspan="3" class="muted">oczekuje</td></tr>`;
    const imgs = [w.w1, w.w2].filter(Boolean).flatMap((x, i) => (x.images || []).map(im => ({ im, n: i + 1 })));
    const sim = [w.w1, w.w2].some(x => x && x.src === "sim") || w.demo;
    const body = `<div class="date-r">${esc(L.city || "")}${L.city ? ", " : ""}${esc(Dates.pl(w.date))}</div>
      <h1 class="ti">KWIT WAGOWY nr ${esc(w.no)}<small>${esc(w.direction === "IN" ? "przyjęcie — ważenie z ładunkiem na wjeździe, bez ładunku na wyjeździe" : "wydanie — ważenie bez ładunku na wjeździe, z ładunkiem na wyjeździe")}</small></h1>
      ${sim ? `<p class="demo">SYMULACJA / DANE PRZYKŁADOWE — dokument szkoleniowy, nie jest dowodem ważenia.</p>` : ""}
      ${w.status === "CANCELLED" ? `<p class="demo">KWIT ANULOWANY — ${esc(w.cancel ? w.cancel.reason : "")}</p>` : ""}
      <table class="kv">${row("Waga", esc([sc && sc.name, wh && wh.name].filter(Boolean).join(" — ")))}${row("Pojazd (nr rejestracyjny)", `<b>${esc(w.plate)}</b>${w.trailer ? ` · naczepa ${esc(w.trailer)}` : ""}`)}
        ${row("Kierowca / przewoźnik", esc([w.driver, w.carrier].filter(Boolean).join(" · ") || "—"))}${row(w.direction === "IN" ? "Dostawca" : "Odbiorca", esc(p ? [p.name, p.nip ? "NIP " + p.nip : ""].filter(Boolean).join(", ") : (w.partnerName || "—")))}
        ${row("Towar", esc(productName(w) || "—"))}${w.opNo ? row("Dokument magazynowy", esc(w.opNo)) : ""}${w.notes ? row("Uwagi", esc(w.notes)) : ""}</table>
      <table class="it"><thead><tr><th>Ważenie</th><th class="r">Masa</th><th>Data i godzina</th><th>Źródło</th><th>Ważący</th></tr></thead><tbody>${wrow("pierwsze", w.w1)}${wrow("drugie", w.w2)}</tbody></table>
      <table class="kv"><tr><th>Brutto</th><td class="r">${kgf(w.gross)} kg</td></tr><tr><th>Tara</th><td class="r">${kgf(w.tare)} kg</td></tr><tr><th>NETTO</th><td class="r"><b style="font-size:12pt">${kgf(w.net)} kg</b>${w.net !== null ? ` (${tons(w.net)} t)` : ""}</td></tr></table>
      ${imgs.length ? `<div style="display:flex;gap:3mm;flex-wrap:wrap;margin-top:4mm">${imgs.map(x => `<figure style="margin:0;width:${imgs.length > 2 ? "48%" : "48%"}"><img src="${esc(root.location.origin + imgUrl(w, x.im))}" style="width:100%;max-height:55mm;object-fit:cover;border:1px solid #999"><figcaption style="font-size:7.5pt;color:#555">${esc(x.im.cam === "top" ? "ładunek z góry" : "numer rejestracyjny")} — ważenie ${x.n}, ${esc(dtpl(x.im.at))}</figcaption></figure>`).join("")}</div>` : ""}
      <div class="sig2"><div><span></span>ważący (podpis)</div><div><span></span>kierowca (podpis)</div></div>`;
    return UI.Orders.page(L, body, `Kwit wagowy ${w.no}`, false);
  }

  /* ------------------------------------------------------------------ */
  /* Dokument PZ / WZ z kwitu                                            */
  /* ------------------------------------------------------------------ */
  function pending() { try { return JSON.parse(ssGet(PENDING) || "{}") || {}; } catch (e) { return {}; } }
  function docFromKwit(w) {
    const F = UI.Form;
    if (!F) return;
    if (w.whId !== App.user().whId) Toast.warn(t("Uwaga: magazyn"), t("Dokument zostanie wystawiony w aktywnym magazynie {a}; kwit jest z magazynu {b}.", { a: App.whName(App.user().whId), b: App.whName(w.whId) }));
    F.mode = "new"; F.op = null; F.review = null; F.corr = null;
    F.reset(w.direction === "IN" ? "zakup" : "wz");
    const d = F.draft, p = w.productId ? R.byId(ST().products, w.productId) : null;
    d.date = w.date;
    if (w.direction === "IN") {
      if (w.partnerId) d.purchase.supplierId = w.partnerId; else if (w.partnerName) d.purchase.supplierName = w.partnerName;
      if (p) { d.purchase.productId = p.id; d.purchase.unit = p.unit; }
      d.purchase.weightMode = "manual"; d.purchase.weightManual = tons(w.net);
    } else {
      d.sale.enabled = true;
      if (w.partnerId) d.sale.buyerId = w.partnerId; else if (w.partnerName) d.sale.buyerName = w.partnerName;
      if (p) { d.sale.productId = p.id; d.sale.unit = p.unit; }
      d.sale.weightMode = "manual"; d.sale.weightManual = tons(w.net);
    }
    if ("notes" in d) d.notes = [d.notes, `Kwit wagowy ${w.no}: ${w.plate}, netto ${kgf(w.net)} kg`].filter(Boolean).join("\n");
    F.persist();
    const pd = pending(); pd[d.idemKey] = w.id; ssSet(PENDING, JSON.stringify(pd));
    location.hash = "#/nowa";
  }
  /** Po zatwierdzeniu operacji utworzonej z kwitu — automatyczne powiązanie (przy powrocie na ekran wagi). */
  async function linkPending() {
    const pd = pending(), keys = Object.keys(pd);
    if (!keys.length || !can("weigh.run")) return;
    let changed = false;
    for (const k of keys) {
      const op = (ST().operations || []).find(o => o.idemKey === k), w = R.byId(ST().weighings || [], pd[k]);
      if (!w || w.opId) { delete pd[k]; changed = true; continue; }
      if (!op) continue;
      const res = await Store.exec("weigh.link", { id: w.id, opId: op.id }, SRC);
      delete pd[k]; changed = true;
      if (res.ok) Toast.ok(t("Kwit {k} powiązany z dokumentem {no}", { k: w.no, no: op.no }));
    }
    if (changed) ssSet(PENDING, JSON.stringify(pd));
  }

  /* ------------------------------------------------------------------ */
  /* Karta kwitu                                                         */
  /* ------------------------------------------------------------------ */
  function kwitCard(id) {
    const w = R.byId(ST().weighings || [], id);
    if (!w) return;
    const S = ST(), sc = W.scaleOf(S, w.scaleId), ed = can("weigh.run") && w.status !== "CANCELLED";
    const mkDoc = w.status === "CLOSED" && !w.opId && can(w.direction === "IN" ? "receipts.create" : "issues.create");
    const kv = (k, v) => `<tr><th>${esc(k)}</th><td>${v}</td></tr>`;
    const wline = (n, x) => x ? `<tr><td>${esc(n)}</td><td class="r"><b>${kgf(x.kg)}</b> kg</td><td>${esc(dtpl(x.at))}</td><td>${esc(srcLabel(x))}${x.ticketNo ? ` · ${esc(t("wydruk nr {n}", { n: x.ticketNo }))}` : ""}${x.reason ? `<br><small>${esc(x.reason)}</small>` : ""}${x.offDivision ? `<br><small class="neg">${esc(t("masa poza działką legalizacyjną"))}</small>` : ""}</td><td>${esc(x.by || "")}</td></tr>` : `<tr><td>${esc(n)}</td><td class="r">—</td><td colspan="3" class="muted">${esc(t("oczekuje"))}</td></tr>`;
    const imgs = [w.w1, w.w2].filter(Boolean).flatMap((x, i) => (x.images || []).map(im => ({ im, n: i + 1 })));
    const pr = [w.w1, w.w2].map(x => x && x.plateRead).find(Boolean);
    const mism = pr && W.plateKey(pr.plate) !== w.plateKey;
    const m = Modal.open({ title: t("Kwit wagowy {no}", { no: w.no }), sub: `${dirShort(w.direction)} · ${Dates.pl(w.date)} · ${App.whName(w.whId) || ""}`, xwide: true, id: "wg-card",
      body: `<div class="wg-card">
        <div class="wg-net"><div><small>${esc(t("Brutto"))}</small><b>${kgf(w.gross)}</b></div><div><small>${esc(t("Tara"))}</small><b>${kgf(w.tare)}</b></div><div class="wg-netv"><small>${esc(t("Netto [kg]"))}</small><b>${kgf(w.net)}</b></div><div>${badge(w)}</div></div>
        <table class="tbl kv mt4">${kv(t("Waga"), esc(sc ? sc.name : w.scaleId))}${kv(t("Pojazd"), `<b class="mono">${esc(w.plate)}</b>${w.trailer ? ` · ${esc(t("naczepa"))} ${esc(w.trailer)}` : ""}`)}
          ${pr ? kv(t("Odczyt kamery"), `${esc(pr.plate)}${pr.confidence ? ` (${Math.round(pr.confidence)}%)` : ""}${mism ? ` <span class="badge warn">${esc(t("inny niż wpisany"))}</span>` : ""}`) : ""}
          ${kv(t("Kierowca / przewoźnik"), esc([w.driver, w.carrier].filter(Boolean).join(" · ") || "—"))}${kv(w.direction === "IN" ? t("Dostawca") : t("Odbiorca"), esc(partnerName(w) || "—"))}${kv(t("Towar"), esc(productName(w) || "—"))}
          ${kv(t("Dokument"), w.opNo ? `<a href="#" id="kc-op">${esc(w.opNo)}</a>` : `<span class="muted">${esc(t("brak — utwórz PZ / WZ albo powiąż"))}</span>`)}${w.notes ? kv(t("Uwagi"), esc(w.notes)) : ""}
          ${w.cancel ? kv(t("Anulowanie"), esc(`${dtpl(w.cancel.at)} · ${w.cancel.by} · ${w.cancel.reason}`)) : ""}</table>
        <div class="tbl-wrap mt4"><table class="tbl"><thead><tr><th>${esc(t("Ważenie"))}</th><th class="r">${esc(t("Masa"))}</th><th>${esc(t("Czas"))}</th><th>${esc(t("Źródło"))}</th><th>${esc(t("Ważący"))}</th></tr></thead><tbody>${wline(t("pierwsze"), w.w1)}${wline(t("drugie"), w.w2)}</tbody></table></div>
        ${imgs.length ? `<div class="wg-imgs mt4">${imgs.map(x => `<a href="${esc(imgUrl(w, x.im))}" target="_blank" rel="noopener"><img src="${esc(imgUrl(w, x.im))}" alt="" loading="lazy"><span>${esc(x.im.cam === "top" ? t("ładunek z góry") : t("numer rejestracyjny"))} · ${x.n} · ${esc(tm(x.im.at))}</span></a>`).join("")}</div>` : ""}
        <details class="mt4"><summary>${esc(t("Historia"))} (${(w.history || []).length})</summary><ul class="wg-hist">${(w.history || []).map(h => `<li><small>${esc(dtpl(h.at))} · ${esc(h.by)}</small> ${esc(h.action)}</li>`).join("")}</ul></details></div>`,
      footer: `<button class="btn" type="button" id="kc-print">${ic("print", 14)} ${esc(t("Drukuj kwit"))}</button>
        ${mkDoc ? `<button class="btn primary" type="button" id="kc-doc">${ic("plus", 14)} ${esc(w.direction === "IN" ? t("Utwórz PZ z kwitu") : t("Utwórz WZ z kwitu"))}</button>` : ""}
        ${ed && w.status === "CLOSED" && !w.opId ? `<button class="btn" type="button" id="kc-link">${ic("swap", 14)} ${esc(t("Powiąż z dokumentem"))}</button>` : ""}
        ${ed && w.opId ? `<button class="btn" type="button" id="kc-unlink">${esc(t("Odłącz dokument"))}</button>` : ""}
        ${ed && w.status === "OPEN" ? `<button class="btn primary" type="button" id="kc-second">${esc(t("Drugie ważenie"))}</button>` : ""}
        ${ed ? `<button class="btn" type="button" id="kc-edit">${esc(t("Zmień dane"))}</button>` : ""}
        ${ed && !w.opId ? `<button class="btn danger" type="button" id="kc-cancel">${esc(t("Anuluj kwit"))}</button>` : ""}
        <button class="btn" type="button" data-close>${esc(t("Zamknij"))}</button>` });
    const on = (s, fn) => { const el = $(s, m.el); if (el) el.onclick = fn; };
    const reopen = () => { m.close(); setTimeout(() => kwitCard(id), 30); };
    on("#kc-print", () => { UI.Orders.printHtml(kwitHtml(w), `Kwit wagowy ${w.no}`); Store.exec("print.register", { kind: "DOC", title: `Kwit wagowy ${w.no}`, range: w.date, wh: App.whName(w.whId), format: "print" }, SRC).catch(() => {}); });
    on("#kc-doc", () => { m.close(); docFromKwit(w); });
    on("#kc-op", e => { e.preventDefault(); m.close(); if (root.OpDetail) root.OpDetail.open(w.opId); });
    on("#kc-second", () => { m.close(); location.hash = "#/wagi"; setTimeout(() => selectOpen(w.id), 50); });
    on("#kc-unlink", async () => { const res = await Store.exec("weigh.link", { id: w.id, remove: true }, SRC); if (!res.ok) return Toast.err(t("Nie zapisano"), errText(res)); App.render(); reopen(); });
    on("#kc-cancel", async () => {
      const r = await Modal.confirm({ title: t("Anulowanie kwitu {no}", { no: w.no }), text: t("Kwit zostanie oznaczony jako anulowany (numer nie wraca do puli, wpis zostaje w dzienniku)."), ok: t("Anuluj kwit"), danger: true, input: { label: t("Powód"), required: true } });
      if (!r.ok) return;
      const res = await Store.exec("weigh.cancel", { id: w.id, reason: r.value }, SRC);
      if (!res.ok) return Toast.err(t("Nie zapisano"), errText(res));
      App.render(); reopen();
    });
    on("#kc-link", () => {
      const types = w.direction === "IN" ? ["ZAKUP", "MM"] : ["SPRZEDAZ", "MM", "ZAKUP"];
      const used = new Set((S.weighings || []).filter(x => x.opId && x.status !== "CANCELLED").map(x => x.opId));
      const from = Dates.addDays(w.date, -7), to = Dates.addDays(w.date, 7);
      const ops = (S.operations || []).filter(o => types.includes(o.type) && o.status !== "CANCELLED" && !o.deleted && (o.whId === w.whId || o.toWhId === w.whId) && o.date >= from && o.date <= to && !used.has(o.id) && (o.type !== "ZAKUP" || w.direction === "IN" || (o.input && o.input.sale && o.input.sale.enabled)))
        .sort((a, b) => b.date.localeCompare(a.date)).slice(0, 80);
      const m2 = Modal.open({ title: t("Powiązanie kwitu {no} z dokumentem", { no: w.no }), body: ops.length ? fld("kl-op", t("Dokument (±7 dni, ten sam magazyn)"), sel("kl-op", ops.map(o => [o.id, `${o.no} · ${Dates.pl(o.date)} · ${R.OP_TYPES[o.type] ? t(R.OP_TYPES[o.type].label) : o.type}`]), ops[0].id)) : `<p class="muted">${esc(t("Brak dokumentów do powiązania — utwórz dokument z kwitu."))}</p>`,
        footer: `<button class="btn" type="button" data-close>${esc(t("Anuluj"))}</button>${ops.length ? `<button class="btn primary" type="button" id="kl-ok">${esc(t("Powiąż"))}</button>` : ""}` });
      const ok = $("#kl-ok", m2.el);
      if (ok) ok.onclick = async () => { const res = await Store.exec("weigh.link", { id: w.id, opId: gv(m2, "kl-op") }, SRC); if (!res.ok) return Toast.err(t("Nie zapisano"), errText(res)); m2.close(); App.render(); reopen(); };
    });
    on("#kc-edit", () => {
      const m2 = Modal.open({ title: t("Zmiana danych kwitu {no}", { no: w.no }), sub: t("Masy nie można zmienić — błędne ważenie anuluje się i waży ponownie."), wide: true,
        body: `<div class="fgrid">${fld("ke-plate", t("Numer rejestracyjny"), inp("ke-plate", w.plate))}${fld("ke-trailer", t("Naczepa"), inp("ke-trailer", w.trailer))}
          ${w.opId ? "" : fld("ke-dir", t("Kierunek"), sel("ke-dir", Object.keys(W.DIRS).map(k => [k, t(W.DIRS[k])]), w.direction))}
          ${fld("ke-partner", t("Kontrahent"), sel("ke-partner", partnerOpts(), w.partnerId))}${fld("ke-product", t("Towar"), sel("ke-product", productOpts(), w.productId))}
          ${fld("ke-driver", t("Kierowca"), inp("ke-driver", w.driver))}${fld("ke-carrier", t("Przewoźnik"), inp("ke-carrier", w.carrier))}${fld("ke-notes", t("Uwagi"), inp("ke-notes", w.notes), "span2")}</div>`,
        footer: `<button class="btn" type="button" data-close>${esc(t("Anuluj"))}</button><button class="btn primary" type="button" id="ke-ok">${esc(t("Zapisz"))}</button>` });
      $("#ke-ok", m2.el).onclick = async () => {
        const a = { id: w.id, plate: gv(m2, "ke-plate"), trailer: gv(m2, "ke-trailer"), partnerId: gv(m2, "ke-partner"), productId: gv(m2, "ke-product"), driver: gv(m2, "ke-driver"), carrier: gv(m2, "ke-carrier"), notes: gv(m2, "ke-notes") };
        if (!w.opId) a.direction = gv(m2, "ke-dir");
        const res = await Store.exec("weigh.edit", a, SRC);
        if (!res.ok) return Toast.err(t("Nie zapisano"), errText(res));
        m2.close(); App.render(); reopen();
      };
    });
  }
  const partnerOpts = () => [["", t("— wybierz —")]].concat((ST().partners || []).filter(p => p.active !== false).map(p => [p.id, p.name + (p.city ? `, ${p.city}` : "")]));
  const productOpts = () => [["", t("— wybierz —")]].concat((ST().products || []).filter(p => p.active !== false).map(p => [p.id, p.name]));

  /* ------------------------------------------------------------------ */
  /* Konfiguracja wag i tar; diagnostyka miernika                        */
  /* ------------------------------------------------------------------ */
  function configDialog() {
    const S = ST(), cfg = (S.config && S.config.weigh) || {}, list = (cfg.scales && cfg.scales.length ? cfg.scales : W.scales(S)).slice();
    const tares = Object.entries(cfg.tares || {}).sort((a, b) => a[0].localeCompare(b[0]));
    const whOpts = [["", t("— dowolny —")]].concat(S.warehouses.map(w => [w.id, w.name]));
    const rowHtml = (s, i) => `<tr data-i="${i}"><td>${inp(`cs-id${i}`, s.id, 'style="width:5em"')}</td><td>${inp(`cs-n${i}`, s.name)}</td><td>${sel(`cs-w${i}`, whOpts, s.whId)}</td><td>${inp(`cs-d${i}`, s.division, 'style="width:5em" inputmode="numeric"')}</td><td>${inp(`cs-m${i}`, s.max, 'style="width:6em" inputmode="numeric"')}</td></tr>`;
    const m = Modal.open({ title: t("Wagi i tary pojazdów"), xwide: true,
      body: `<h4>${esc(t("Wagi"))}</h4><p class="muted">${esc(t("Identyfikator S1, S2… odpowiada SCALE_ID w server.env serwera (połączenie z miernikiem). Działka legalizacyjna — z tabliczki miernika (np. 20 kg)."))}</p>
        <div class="tbl-wrap"><table class="tbl" id="cs-t"><thead><tr><th>ID</th><th>${esc(t("Nazwa"))}</th><th>${esc(t("Magazyn"))}</th><th>${esc(t("Działka [kg]"))}</th><th>${esc(t("Obciążenie max [kg]"))}</th></tr></thead><tbody>${list.map(rowHtml).join("")}</tbody></table></div>
        <button class="btn sm mt2" type="button" id="cs-add">${ic("plus", 13)} ${esc(t("Dodaj wagę"))}</button> <button class="btn sm primary mt2" type="button" id="cs-save">${esc(t("Zapisz wagi"))}</button>
        <h4 class="mt4">${esc(t("Tary pojazdów (pamięć tary)"))}</h4><p class="muted">${esc(t("Zapamiętana tara pozwala zważyć pojazd jeden raz (brutto − tara z pamięci). Tarę zapisuje drugie ważenie albo wpis poniżej."))}</p>
        <div class="tbl-wrap"><table class="tbl"><thead><tr><th>${esc(t("Pojazd"))}</th><th class="r">${esc(t("Tara [kg]"))}</th><th>${esc(t("Zapisano"))}</th><th></th></tr></thead><tbody>
        ${tares.map(([k, v]) => `<tr><td class="mono">${esc(v.plate || k)}</td><td class="r">${kgf(v.kg)}</td><td><small>${esc(dtpl(v.at))} · ${esc(v.by || "")}${v.manual ? " · " + esc(t("wpis ręczny")) : ""}</small></td><td><button class="btn sm danger" type="button" data-tdel="${esc(v.plate || k)}">${esc(t("Usuń"))}</button></td></tr>`).join("") || `<tr><td colspan="4" class="muted">${esc(t("Brak zapamiętanych tar"))}</td></tr>`}</tbody></table></div>
        <div class="toolbar mt2">${fld("ct-p", t("Pojazd"), inp("ct-p", ""))}${fld("ct-kg", t("Tara [kg]"), inp("ct-kg", "", 'inputmode="numeric"'))}<button class="btn" type="button" id="ct-add">${esc(t("Zapisz tarę"))}</button></div>`,
      footer: `<button class="btn" type="button" data-close>${esc(t("Zamknij"))}</button>` });
    let n = list.length;
    $("#cs-add", m.el).onclick = () => { $("#cs-t tbody", m.el).insertAdjacentHTML("beforeend", rowHtml({ id: `S${n + 1}`, name: "", whId: "", division: 20, max: 60000 }, n)); n += 1; };
    $("#cs-save", m.el).onclick = async () => {
      const scales = $$("#cs-t tbody tr", m.el).map(tr => { const i = tr.dataset.i; return { id: gv(m, `cs-id${i}`), name: gv(m, `cs-n${i}`), whId: gv(m, `cs-w${i}`), division: gv(m, `cs-d${i}`), max: gv(m, `cs-m${i}`) }; }).filter(s => s.name || s.id);
      const res = await Store.exec("weigh.config", { scales }, SRC);
      if (!res.ok) return Toast.err(t("Nie zapisano"), errText(res));
      Toast.ok(t("Zapisano wagi")); App.render();
    };
    $("#ct-add", m.el).onclick = async () => { const res = await Store.exec("weigh.config", { tare: { plate: gv(m, "ct-p"), kg: gv(m, "ct-kg") } }, SRC); if (!res.ok) return Toast.err(t("Nie zapisano"), errText(res)); m.close(); configDialog(); };
    $$("[data-tdel]", m.el).forEach(b => b.onclick = async () => { const res = await Store.exec("weigh.config", { tare: { plate: b.dataset.tdel, remove: true } }, SRC); if (res.ok) { m.close(); configDialog(); } });
  }
  async function diagDialog() {
    const r = await ServerBackend.api("GET", `/api/scale/diag?scaleId=${encodeURIComponent((curScale() || {}).id || "S1")}`).catch(() => null);
    if (!r || !r.ok) return Toast.err(t("Diagnostyka niedostępna"), (r && r.error) || "");
    const c = r.config, l = r.live || {};
    const conn = c.mode === "tcp" ? `TCP ${c.host}:${c.port}` : c.mode === "serial" ? `${c.serial} ${c.baud} ${c.dataBits}${String(c.parity).toUpperCase()}${c.stopBits}` : c.mode;
    Modal.open({ title: t("Diagnostyka miernika wagi"), xwide: true,
      body: `<table class="tbl kv"><tr><th>${esc(t("Połączenie"))}</th><td>${esc(conn)} · ${l.connected ? `<b class="pos">${esc(t("połączono"))}</b>` : `<b class="neg">${esc(t("brak połączenia"))}</b> ${esc(l.error || "")}`}</td></tr>
        <tr><th>${esc(t("Format telegramu"))}</th><td>${esc(c.format)}${c.regex ? ` · <code>${esc(c.regex)}</code>` : ""}${c.poll ? " · " + esc(t("zapytanie cykliczne")) : ""} · ${esc(t("ważność odczytu {s} s", { s: Math.round(c.maxAgeMs / 1000) }))}</td></tr>
        <tr><th>${esc(t("Odebrane telegramy"))}</th><td>${l.frames || 0}</td></tr>
        <tr><th>${esc(t("Kamery"))}</th><td>${Object.entries(r.cams || {}).map(([k, v]) => `${esc(k)}: ${esc(v.url)}${v.user ? " (" + esc(t("z logowaniem")) + ")" : ""}`).join("<br>") || esc(t("nie skonfigurowano"))}</td></tr>
        <tr><th>${esc(t("Zdarzenia kamery numerów"))}</th><td>${c.anprToken ? esc(t("włączone (token w server.env)")) : esc(t("wyłączone (ANPR_TOKEN)"))}${r.plate ? ` · ${esc(t("ostatni numer"))}: <b>${esc(r.plate.plate)}</b> ${esc(dtpl(r.plate.at))}` : ""}</td></tr></table>
        <h4 class="mt4">${esc(t("Ostatnie telegramy z miernika"))}</h4><p class="muted">${esc(t("Do ustawienia formatu z serwisem RHEWA: ✓ — odczytano masę, ✗ — telegram bez masy (sprawdź SCALE_FORMAT / SCALE_REGEX)."))}</p>
        <pre class="wg-raw">${(r.raw || []).map(x => `${x.ok ? "✓" : "✗"} ${tm(x.at)}  ${esc(x.text)}`).join("\n") || esc(t("brak danych"))}</pre>`,
      footer: `<button class="btn" type="button" data-close>${esc(t("Zamknij"))}</button>` });
  }

  /* ------------------------------------------------------------------ */
  /* Ekran                                                               */
  /* ------------------------------------------------------------------ */
  function filtered() {
    const f = T(), q = f.q.trim().toLowerCase();
    return (ST().weighings || []).filter(w => (!f.status || w.status === f.status) && (!f.dir || w.direction === f.dir) && (!f.wh || w.whId === f.wh) && (!f.from || w.date >= f.from) && (!f.to || w.date <= f.to)
      && (!q || [w.no, w.plate, w.trailer, w.driver, w.carrier, partnerName(w), productName(w), w.opNo].join(" ").toLowerCase().includes(q)))
      .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
  }
  Views.wagi = {
    html() {
      const S = ST(), f = T(), F = f.f, sc = curScale(), scl = myScales(), open = (S.weighings || []).filter(w => w.status === "OPEN" && (!sc || w.scaleId === sc.id));
      const selW = f.sel ? R.byId(S.weighings || [], f.sel) : null;
      if (f.sel && (!selW || selW.status !== "OPEN")) f.sel = "";
      const tare = !selW && F.plate ? W.tareOf(S, F.plate) : null;
      const list = filtered(), today = App.today(), todayNet = (S.weighings || []).filter(w => w.date === today && w.status === "CLOSED").reduce((s, w) => s + (w.net || 0), 0);
      const cams = (LIVE.data && LIVE.data.cams) || {};
      const camBox = (cam, title) => server() ? `<figure class="wg-cam"><img id="wg-cam-${cam}" class="wg-off" alt="" src="data:image/gif;base64,R0lGODlhAQABAAAAACw="><figcaption>${esc(title)}${cam === "plate" ? ` <span id="wg-plate-read" class="wg-plate-read"></span>` : ""}</figcaption></figure>`
        : `<figure class="wg-cam"><div class="wg-cam-off">${ic("alert", 18)}<span>${esc(t("Podgląd kamer — w trybie serwera"))}</span></div><figcaption>${esc(title)}</figcaption></figure>`;
      const myWh = App.myWarehouses();
      return `<div class="page-head"><div class="titles"><h2>${esc(t("Waga i kwity wagowe"))}</h2><p>${esc(t("Ważenie pojazdów na wadze najazdowej (miernik RHEWA 82c), kamery numerów rejestracyjnych i ładunku, kwity wagowe, dokumenty PZ / WZ z tonażem z wagi."))}</p></div>
          <div class="actions">${can("weigh.manual") ? `<button class="btn" type="button" id="wg-cfg">${ic("settings", 15)} ${esc(t("Wagi i tary"))}</button>` : ""}${can("weigh.manual") && server() ? `<button class="btn" type="button" id="wg-diag">${ic("server", 15)} ${esc(t("Diagnostyka miernika"))}</button>` : ""}</div></div>
        <div class="wg-station mt4">
          <div class="card wg-scale wg-pad">
            ${scl.length > 1 ? fld("wg-sc", t("Waga"), sel("wg-sc", scl.map(s => [s.id, s.name]), sc && sc.id)) : `<div class="wg-scname">${ic("scale", 15)} ${esc(sc ? sc.name : t("Waga"))}</div>`}
            <div id="wg-display" class="wg-display wg-off"><div class="wg-kgline"><span id="wg-kg">— — —</span><u>kg</u></div><div id="wg-state" class="wg-state"></div><div id="wg-hint" class="wg-hint"></div></div>
            ${!server() ? `<label class="inline-opt mt2"><input type="checkbox" id="wg-sim" ${f.sim ? "checked" : ""}> ${esc(t("Symulator wagi (szkolenie — odczyty oznaczone „symulator”)"))}</label>` : ""}
          </div>
          <div class="wg-cams">${camBox("plate", t("Kamera — numer rejestracyjny"))}${camBox("top", t("Kamera — ładunek z góry"))}</div>
        </div>
        <div class="card mt4 wg-form wg-pad ${selW ? "wg-second-mode" : ""}">
          <h3>${selW ? esc(t("Drugie ważenie: {no} · {p}", { no: selW.no, p: selW.plate })) + ` <small class="muted">${esc(t("pierwsze: {kg} kg o {h} ({s})", { kg: kgf(selW.w1.kg), h: tm(selW.w1.at), s: srcLabel(selW.w1) }))}</small>` : esc(t("Nowe ważenie"))}</h3>
          <div class="fgrid four wg-fgrid">
            ${fld("wg-plate", t("Numer rejestracyjny"), `<input class="ctrl mono wg-plate-in" id="wg-plate" value="${esc(val(F.plate))}" list="wg-veh" autocomplete="off" ${selW ? "readonly" : ""} placeholder="np. SZA 7K901"><datalist id="wg-veh">${((S.fleet && S.fleet.vehicles) || []).filter(v => v.reg).map(v => `<option value="${esc(v.reg)}">${esc(v.name || "")}</option>`).join("")}</datalist>`)}
            ${fld("wg-dir", t("Kierunek"), sel("wg-dir", Object.keys(W.DIRS).map(k => [k, t(W.DIRS[k])]), F.dir || "IN", selW ? "disabled" : ""))}
            ${myWh.length > 1 && !selW ? fld("wg-wh", t("Magazyn"), sel("wg-wh", myWh.map(w => [w.id, w.name]), F.whId || (sc && sc.whId) || App.user().whId)) : ""}
            ${fld("wg-partner", (F.dir || "IN") === "IN" ? t("Dostawca") : t("Odbiorca"), sel("wg-partner", partnerOpts(), F.partnerId))}
            ${fld("wg-product", t("Towar"), sel("wg-product", productOpts(), F.productId))}
            ${fld("wg-trailer", t("Naczepa"), inp("wg-trailer", F.trailer, 'autocomplete="off"'))}
            ${fld("wg-driver", t("Kierowca"), inp("wg-driver", F.driver, 'autocomplete="off"'))}
            ${fld("wg-carrier", t("Przewoźnik"), inp("wg-carrier", F.carrier, 'autocomplete="off"'))}
            ${fld("wg-notes", t("Uwagi"), inp("wg-notes", F.notes, 'autocomplete="off"'), "span2")}
          </div>
          <div class="wg-actions mt2">
            ${!selW && tare ? `<label class="inline-opt"><input type="checkbox" id="wg-tare" ${F.useTare ? "checked" : ""}> ${esc(t("Ważenie jednorazowe z tarą z pamięci: {kg} kg ({d})", { kg: kgf(tare.kg), d: Dates.pl(String(tare.at).slice(0, 10)) }))}</label>` : ""}
            ${selW ? `<label class="inline-opt"><input type="checkbox" id="wg-savetare" ${F.saveTare ? "checked" : ""}> ${esc(t("Zapamiętaj tarę pojazdu"))}</label>` : ""}
            <span class="grow"></span>
            ${can("weigh.run") ? (selW ? `<button class="btn" type="button" id="wg-clear">${esc(t("Inny pojazd"))}</button><button class="btn primary wg-big" type="button" id="wg-second" disabled>${ic("scale", 16)} ${esc(t("Drugie ważenie — zamknij kwit"))}</button>`
              : `<button class="btn primary wg-big" type="button" id="wg-first" disabled>${ic("scale", 16)} ${esc(F.useTare ? t("Zważ (tara z pamięci)") : t("Pierwsze ważenie"))}</button>`) : ""}
            ${can("weigh.manual") ? `<button class="btn" type="button" id="wg-manual">${esc(t("Wpis ręczny…"))}</button>` : ""}
          </div>
        </div>
        <div class="card mt4 wg-pad"><h3>${esc(t("Pojazdy na placu — czekają na drugie ważenie"))} <span class="badge">${open.length}</span></h3>
          ${open.length ? `<div class="wg-open">${open.map(w => `<button class="wg-veh ${w.id === f.sel ? "on" : ""}" type="button" data-open="${esc(w.id)}"><b class="mono">${esc(w.plate)}</b><span>${esc(dirShort(w.direction))} · ${kgf(w.w1.kg)} kg · ${esc(tm(w.w1.at))}</span><small>${esc(partnerName(w) || productName(w) || w.no)}</small></button>`).join("")}</div>` : `<p class="muted">${esc(t("Brak pojazdów na placu."))}</p>`}
        </div>
        <div class="kpis or-kpis mt4"><div class="kpi"><div class="k-t">${esc(t("Kwitów (filtr)"))}</div><div class="k-v">${list.length}</div></div><div class="kpi"><div class="k-t">${esc(t("Netto dziś (zamknięte)"))}</div><div class="k-v">${tons(todayNet)} <u>t</u></div></div><div class="kpi"><div class="k-t">${esc(t("Bez dokumentu PZ / WZ"))}</div><div class="k-v">${(S.weighings || []).filter(w => w.status === "CLOSED" && !w.opId).length}</div></div></div>
        <div class="card mt4"><div class="toolbar">${fld("wg-q", t("Szukaj"), inp("wg-q", f.q, `placeholder="${esc(t("numer, pojazd, kontrahent…"))}"`))}
          ${fld("wg-fs", t("Status"), sel("wg-fs", [["", t("wszystkie")], ["OPEN", t("Na placu")], ["CLOSED", t("Zamknięty")], ["CANCELLED", t("Anulowany")]], f.status))}
          ${fld("wg-fd", t("Kierunek"), sel("wg-fd", [["", t("wszystkie")], ["IN", t("Przyjęcie")], ["OUT", t("Wydanie")]], f.dir))}
          ${fld("wg-fw", t("Magazyn"), sel("wg-fw", [["", t("wszystkie")]].concat(myWh.map(w => [w.id, w.name])), f.wh))}${fld("wg-ff", t("Od"), inp("wg-ff", f.from, 'type="date"'))}${fld("wg-ft", t("Do"), inp("wg-ft", f.to, 'type="date"'))}
          <button class="btn sm" type="button" id="wg-xlsx">${ic("dl", 14)} Excel</button></div>
          <div class="tbl-wrap"><table class="tbl" id="wg-table"><thead><tr><th>${esc(t("Numer"))}</th><th>${esc(t("Data"))}</th><th>${esc(t("Pojazd"))}</th><th>${esc(t("Kierunek"))}</th><th>${esc(t("Kontrahent"))}</th><th>${esc(t("Towar"))}</th><th class="r">${esc(t("Brutto"))}</th><th class="r">${esc(t("Tara"))}</th><th class="r">${esc(t("Netto"))}</th><th>${esc(t("Dokument"))}</th><th>${esc(t("Status"))}</th></tr></thead><tbody>
          ${list.slice(0, 500).map(w => `<tr class="or-click" data-kw="${esc(w.id)}"><td class="mono nowrap">${esc(w.no)}${[w.w1, w.w2].some(x => x && x.src === "manual") ? ` <span class="badge warn" title="${esc(t("wpis ręczny"))}">R</span>` : ""}${[w.w1, w.w2].some(x => x && x.src === "sim") ? ` <span class="badge" title="${esc(t("symulator"))}">S</span>` : ""}</td><td class="nowrap">${esc(Dates.pl(w.date))} <small>${esc(tm(w.createdAt))}</small></td><td class="mono">${esc(w.plate)}</td><td>${esc(dirShort(w.direction))}</td><td>${esc(partnerName(w))}</td><td>${esc(productName(w))}</td><td class="r">${kgf(w.gross)}</td><td class="r">${kgf(w.tare)}</td><td class="r"><b>${kgf(w.net)}</b></td><td class="mono">${esc(w.opNo || "")}</td><td>${badge(w)}</td></tr>`).join("") || `<tr><td colspan="11" class="muted">${esc(t("Brak kwitów"))}</td></tr>`}</tbody></table></div></div>`;
    },
    bind(page) {
      const f = T(), F = f.f;
      const on = (s, fn) => { const el = $(s, page); if (el) el.onclick = fn; };
      on("#wg-cfg", configDialog); on("#wg-diag", diagDialog);
      on("#wg-first", () => doWeigh("first", false)); on("#wg-second", () => doWeigh("second", false));
      on("#wg-manual", () => doWeigh(f.sel ? "second" : "first", true));
      on("#wg-clear", () => { f.sel = ""; f.f = { dir: F.dir, whId: F.whId }; App.render(); });
      const keep = (id, k, after) => { const el = $("#" + id, page); if (!el) return; const ev = el.tagName === "SELECT" || el.type === "checkbox" ? "change" : "input"; el.addEventListener(ev, () => { F[k] = el.type === "checkbox" ? el.checked : el.value; if (after) after(); }); };
      keep("wg-plate", "plate", () => { F.plateTouched = true; clearTimeout(f._pt); f._pt = setTimeout(() => { const before = !!F.useTare; matchOpen(); if (!f.sel && !!W.tareOf(ST(), F.plate) !== !!$("#wg-tare", page)) { App.render(); const x = $("#wg-plate"); if (x) { x.focus(); x.setSelectionRange(x.value.length, x.value.length); } } else if (before) paintLive(); }, 500); });
      keep("wg-dir", "dir", () => App.render()); keep("wg-wh", "whId"); keep("wg-partner", "partnerId"); keep("wg-product", "productId");
      keep("wg-trailer", "trailer"); keep("wg-driver", "driver"); keep("wg-carrier", "carrier"); keep("wg-notes", "notes");
      keep("wg-tare", "useTare", () => App.render()); keep("wg-savetare", "saveTare");
      const sc = $("#wg-sc", page); if (sc) sc.onchange = () => { f.scaleId = sc.value; f.sel = ""; App.render(); };
      const sim = $("#wg-sim", page); if (sim) sim.onchange = () => { f.sim = sim.checked; LIVE.data = null; paintLive(); };
      const pr = $("#wg-plate-read", page); if (pr) pr.onclick = () => { if (pr.dataset.plate && !f.sel) { F.plate = pr.dataset.plate; F.plateTouched = true; $("#wg-plate", page).value = pr.dataset.plate; matchOpen(); } };
      $$("[data-open]", page).forEach(b => b.onclick = () => selectOpen(b.dataset.open));
      $$("[data-kw]", page).forEach(r => r.onclick = () => kwitCard(r.dataset.kw));
      const q = $("#wg-q", page); q.oninput = () => { f.q = q.value; clearTimeout(f._t); f._t = setTimeout(() => { App.render(); const x = $("#wg-q"); if (x) { x.focus(); x.setSelectionRange(x.value.length, x.value.length); } }, 250); };
      [["wg-fs", "status"], ["wg-fd", "dir"], ["wg-fw", "wh"], ["wg-ff", "from"], ["wg-ft", "to"]].forEach(([id, k]) => { $("#" + id, page).onchange = e => { f[k] = e.target.value; App.render(); }; });
      on("#wg-xlsx", () => { const list = filtered(); UI.xlsxTable(`kwity_wagowe_${App.today()}`, t("Kwity wagowe"), [t("Numer"), t("Data"), t("Pojazd"), t("Naczepa"), t("Kierunek"), t("Kontrahent"), t("Towar"), t("Brutto [kg]"), t("Tara [kg]"), t("Netto [kg]"), t("Ważenie 1 — źródło"), t("Ważenie 2 — źródło"), t("Dokument"), t("Status"), t("Magazyn"), t("Kierowca"), t("Przewoźnik")],
        list.map(w => [w.no, w.date, w.plate, w.trailer, dirShort(w.direction), partnerName(w), productName(w), w.gross, w.tare, w.net, srcLabel(w.w1), srcLabel(w.w2), w.opNo, w.status === "OPEN" ? t("Na placu") : w.status === "CLOSED" ? t("Zamknięty") : t("Anulowany"), App.whName(w.whId) || "", w.driver, w.carrier]), [f.from, f.to].filter(Boolean).join(" – ")); });
      linkPending();
      startLive();
      paintLive();
    }
  };
  UI.Weigh = { kwitHtml, kwitCard, docFromKwit, liveState, SIM };
})(typeof globalThis !== "undefined" ? globalThis : this);
