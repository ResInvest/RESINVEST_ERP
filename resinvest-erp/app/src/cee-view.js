/* =========================================================================
   ResInvest ERP — Raport grupy RiC PL (ekran)
   Układ grupy (CEE delivery system): przypadki biznesowe, sekcje PURCHASE /
   PRODUCTION / SALES. Liczby z silnika RIW.CeeReport — te same na ekranie,
   w pliku XLSX (arkusz DATA w układzie wzoru grupy), na wydruku i w PDF.
   ========================================================================= */
(function (root) {
  "use strict";
  const UI = root.RIWUI;
  const { R, t, tp, N_, esc, $, $$, ic, download, Toast, Store, App, Views, Printer, periodControls, bindPeriod, rangeOf, OpDetail } = UI;
  const { fmt, fmtQ, money, Dates } = R;
  const C = R.CeeReport;
  const OFFICE = root.RIW_OFFICE;
  const th = s => esc(t(s));
  const PREVIEW_LIMIT = 400;

  function filters() {
    const f = App.tabs.raportric || (App.tabs.raportric = { mode: "month", date: App.today(), ym: Dates.ym(App.today()), wh: "all", caseNo: "", layout: "short" });
    return f;
  }
  /** Magazyny użytkownika (null z silnika = wszystkie magazyny firmy). */
  const access = () => { const a = R.whAccess(App.user()); return a === null ? Store.state.warehouses.map(w => w.id) : a; };
  function compute() {
    const f = filters(), rg = rangeOf(f), acc = access();
    const whIds = f.wh === "all" ? acc : acc.filter(id => id === f.wh);
    const all = C.rows(Store.state, { from: rg.from, to: rg.to, whIds });
    const list = f.caseNo ? all.filter(r => String(r.caseNo) === String(f.caseNo)) : all;
    return { f, rg, whIds, all, list, sum: C.summary(list), sumAll: C.summary(all) };
  }
  const caseText = n => t((C.CASES[n] || {}).pl || "");
  const whText = f => f.wh === "all" ? t("wszystkie magazyny") : App.whName(f.wh);
  const n2 = v => v === null || v === undefined || v === "" ? "" : typeof v === "number" ? fmtQ(v, 2) : String(v);
  const dt = v => v && v.date ? Dates.pl(v.date) : "";
  const cellText = v => v && typeof v === "object" ? dt(v) : n2(v);
  /** Wiersz skrócony (ekran, wydruk): przypadek, dokument, data, centrum, kontrahent, towar, t zakup / produkcja / sprzedaż, wartości, transport. */
  function shortRow(r) {
    const c = r.cells;
    const date = (c.C && c.C.date) || (c.AJ && c.AJ.date) || (c.AX && c.AX.date) || r.date;
    const center = c.E || c.AK || c.AZ || "";
    const party = c.D && c.BC && c.D !== c.BC ? `${c.D} → ${c.BC}` : (c.D || c.BC || c.AS || "");
    const good = c.G || c.AQ || c.BB || "";
    const value = c.CC && c.CC !== "Transport between Warehouses" ? c.BM : (c.O || null);
    const tr = c.BT || c.Q || "";
    const trCost = (Number(c.R) || 0) + (Number(c.BU) || 0);
    const type = [c.AE, c.AR, c.CC].filter(Boolean).filter((x, i, a) => a.indexOf(x) === i).join(" / ");
    return { date, center, party, good, k: c.K, ao: c.AO, al: c.AL, bf: c.BF, value, tr, trCost, type };
  }
  const SHORT_COLS = [
    [N_("Przypadek"), 0.7, "left"], [N_("Dokument"), 1.3, "left"], [N_("Data"), 0.9, "left"], [N_("Centrum"), 0.7, "left"], [N_("Kontrahent"), 2, "left"], [N_("Towar"), 1.4, "left"],
    [N_("Zakup t"), 0.8, "right"], [N_("Zużycie t"), 0.8, "right"], [N_("Produkcja t"), 0.8, "right"], [N_("Sprzedaż t"), 0.8, "right"], [N_("Wartość zł"), 1, "right"], [N_("Transport"), 1.4, "left"], [N_("Koszt transportu zł"), 0.9, "right"], [N_("Rodzaj transakcji"), 1.8, "left"]
  ];
  const shortCells = r => { const x = shortRow(r); return [String(r.caseNo), r.opNo || "", x.date ? Dates.pl(x.date) : "", x.center, x.party, x.good, n2(x.k), n2(x.al), n2(x.ao), n2(x.bf), x.value === null || x.value === undefined ? "" : fmt(x.value, 2), x.tr, x.trCost ? fmt(x.trCost, 2) : "", x.type]; };

  function kpis(sum) {
    return [
      [t("Wiersze raportu"), fmtQ(sum.rows, 0), ""],
      [t("Zakup"), `${fmtQ(sum.buyT, 2)} t`, money(sum.buyCost)],
      [t("Produkcja (zrębka)"), `${fmtQ(sum.prodT, 2)} t`, ""],
      [t("Sprzedaż"), `${fmtQ(sum.saleT, 2)} t`, money(sum.revenue)],
      [t("Transport"), money(sum.transportCost), ""]
    ];
  }
  /** Model dokumentu (wydruk, PDF, e-mail): podsumowanie przypadków + wiersze skrócone. */
  function model(x) {
    const { f, rg, list, sum } = x;
    return {
      title: t("Raport grupy RiC PL — CEE delivery system"), subtitle: `${rg.label || `${Dates.pl(rg.from)} – ${Dates.pl(rg.to)}`} · ${whText(f)}`, rangeText: `${rg.from} – ${rg.to}`, whText: whText(f), orientation: "landscape",
      meta: [[t("Okres"), `${Dates.pl(rg.from)} – ${Dates.pl(rg.to)}`], [t("Magazyny"), whText(f)], [t("Spółka"), "RIC PL"], [t("Waluta"), "PLN"]].concat(f.caseNo ? [[t("Przypadek"), `${f.caseNo}. ${caseText(f.caseNo)}`]] : []),
      blocks: [
        { type: "kpis", items: kpis(sum) },
        { type: "h", text: t("Podsumowanie według przypadków") },
        { type: "table", size: 8, columns: [{ label: t("Przypadek"), w: 0.6 }, { label: t("Opis"), w: 5 }, { label: t("Wiersze"), w: 0.7, align: "right" }, { label: t("Ilość t"), w: 0.9, align: "right" }],
          rows: sum.byCase.map(b => [String(b.caseNo), caseText(b.caseNo), String(b.count), fmtQ(b.t, 2)]) },
        { type: "h", text: t("Wiersze raportu") },
        { type: "table", size: 6.5, columns: SHORT_COLS.map(([l, w, a]) => ({ label: t(l), w, align: a })), rows: list.map(shortCells) }
      ]
    };
  }
  function xlsx(x) {
    const { rg } = x;
    const sheets = C.sheets(Store.state, x.list, {
      title: `RIC PL — CEE delivery system · ${rg.from} – ${rg.to}`, titlePl: t("RIC PL — raport grupy · {a} – {b}", { a: rg.from, b: rg.to }), subtitle: `${rg.from} – ${rg.to} · ${whText(x.f)}`,
      casePl: n => caseText(n), summaryName: t("Podsumowanie"), summaryCols: [t("Przypadek"), t("Opis"), t("Wiersze"), t("Ilość t")]
    });
    const bytes = OFFICE.xlsx(sheets, { title: "RIC PL — CEE delivery system", author: App.user().name });
    const name = `RIC_PL_CEE_${rg.from}_${rg.to}.xlsx`;
    download(name, new Blob([bytes], { type: OFFICE.XLSX_MIME }));
    root.RIW_DEBUG.lastOffice = { name, size: bytes.length, format: "xlsx", rows: x.list.length, sheets: sheets.map(s => s.name) };
    Store.exec("print.register", { kind: "RAP", title: "RIC PL — CEE delivery system", range: `${rg.from} – ${rg.to}`, wh: whText(x.f), format: "xlsx" }, N_("Raport grupy RiC PL")).catch(() => {});
    Toast.ok(t("Wygenerowano XLSX"), `${name} · ${tp("{n} wiersz|{n} wiersze|{n} wierszy", x.list.length)}`);
  }

  function fullTable(list) {
    const cols = C.COLUMNS;
    const secCls = c => c.sec === "P" ? "cee-p" : c.sec === "R" ? "cee-r" : c.sec === "S" ? "cee-s" : "";
    return `<div class="tbl-wrap cee-full"><table class="tbl" id="cee-full"><thead>
      <tr>${cols.map((c, i) => { const first = i === 0 || cols[i - 1].sec !== c.sec; return `<th class="${secCls(c)} cee-sec">${first && C.SECTIONS[c.sec] ? esc(C.SECTIONS[c.sec]) : ""}</th>`; }).join("")}</tr>
      <tr>${cols.map(c => `<th class="${secCls(c)}" title="${esc(c.pl)}"><span class="mono dim">${esc(c.c)}</span><br>${esc(c.en)}${c.opt ? `<br><small class="dim">OPTIONAL</small>` : ""}</th>`).join("")}</tr></thead><tbody>
      ${list.slice(0, PREVIEW_LIMIT).map(r => `<tr class="${r.opId ? "clickable" : ""}" ${r.opId ? `data-opid="${esc(r.opId)}"` : ""}>${cols.map(c => `<td class="nowrap">${esc(cellText(r.cells[c.c]))}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`;
  }
  function shortTable(list) {
    return `<div class="tbl-wrap"><table class="tbl" id="cee-rows"><thead><tr>${SHORT_COLS.map(([l, , a]) => `<th class="${a === "right" ? "r" : ""}">${th(l)}</th>`).join("")}</tr></thead><tbody>
      ${list.slice(0, PREVIEW_LIMIT).map(r => `<tr class="${r.opId ? "clickable" : ""}" ${r.opId ? `data-opid="${esc(r.opId)}"` : ""} data-case="${r.caseNo}">${shortCells(r).map((v, i) => `<td class="${SHORT_COLS[i][2] === "right" ? "r nowrap" : i < 4 ? "nowrap" : ""}${i === 1 ? " mono" : ""}">${i === 0 ? `<span class="badge info" title="${esc(caseText(r.caseNo))}">${esc(v)}</span>` : esc(v)}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`;
  }

  Views.raportric = {
    html() {
      const x = compute(), { f, all, list, sum, sumAll } = x;
      const whs = access();
      const more = list.length > PREVIEW_LIMIT ? `<p class="muted mt2">${esc(t("Na ekranie pierwsze {n} wierszy z {m}. Plik XLSX, wydruk i PDF zawierają wszystkie wiersze.", { n: PREVIEW_LIMIT, m: list.length }))}</p>` : "";
      return `<div class="page-head"><div class="titles"><h2>${th("Raport grupy RiC PL")}</h2><p>${th("Zestawienie w układzie grupy (CEE delivery system): każda zatwierdzona operacja jako przypadek biznesowy z sekcjami zakup, produkcja i sprzedaż. Ilości w tonach z kwitów i wag (bez wagi — przelicznik), waluta PLN. Operacje anulowane są pomijane, skorygowane — po korekcie.")}</p></div>
          <div class="actions"><button class="btn primary" type="button" id="cee-xlsx">${ic("dl", 15)} ${th("XLSX — układ grupy")}</button><button class="btn" type="button" id="cee-print">${ic("print", 15)} ${th("Drukuj")}</button><button class="btn" type="button" id="cee-pdf">${ic("pdf", 15)} ${th("Generuj PDF")}</button>${App.can("reports.export") ? `<button class="btn" type="button" id="cee-mail">${ic("mail", 15)} ${th("Wyślij e-mailem")}</button>` : ""}</div></div>
        <div class="card"><div class="toolbar" id="cee-filters">
          ${periodControls(f, "cee")}
          <div class="field"><label for="cee-wh">${th("Magazyn")}</label><select class="ctrl" id="cee-wh"><option value="all" ${f.wh === "all" ? "selected" : ""}>${th("Wszystkie magazyny")}</option>${whs.map(id => `<option value="${esc(id)}" ${f.wh === id ? "selected" : ""}>${esc(App.whName(id))} (${esc(C.centerOf(Store.state, id) || "—")})</option>`).join("")}</select></div>
          <div class="field"><label for="cee-case">${th("Przypadek")}</label><select class="ctrl" id="cee-case"><option value="">${th("Wszystkie")}</option>${sumAll.byCase.map(b => `<option value="${b.caseNo}" ${String(f.caseNo) === String(b.caseNo) ? "selected" : ""}>${b.caseNo}. ${esc(caseText(b.caseNo))} (${b.count})</option>`).join("")}</select></div>
          <div class="field"><span class="lbl-like">${th("Widok")}</span><div class="seg" role="group" aria-label="${th("Widok")}"><button type="button" data-ceelayout="short" aria-pressed="${f.layout !== "full"}">${th("Skrócony")}</button><button type="button" data-ceelayout="full" aria-pressed="${f.layout === "full"}">${th("Pełny układ (81 kolumn)")}</button></div></div></div>
          <div class="card-b"><div class="grid g5" id="cee-kpis">${kpis(sum).map(([a, b, s]) => `<div class="kpi"><div class="k-t">${esc(a)}</div><div class="k-v">${esc(b)}</div>${s ? `<div class="k-s">${esc(s)}</div>` : ""}</div>`).join("")}</div>
            <p class="muted mt2">${esc(t("Centra kosztów: {c}. Zakup towaru tonowego (agropelet, pelet) — centrum 5000 (zakup centralny).", { c: Store.state.warehouses.filter(w => whs.includes(w.id)).map(w => `${w.name} ${C.centerOf(Store.state, w.id) || "—"}`).join(", ") }))}</p></div></div>
        <div class="card mt4"><div class="card-h"><h3>${th("Podsumowanie według przypadków")}</h3></div>
          ${sumAll.byCase.length ? `<div class="tbl-wrap"><table class="tbl" id="cee-cases"><thead><tr><th>${th("Przypadek")}</th><th>${th("Opis")}</th><th class="r">${th("Wiersze")}</th><th class="r">${th("Ilość t")}</th></tr></thead><tbody>
            ${sumAll.byCase.map(b => `<tr class="clickable ${String(f.caseNo) === String(b.caseNo) ? "sel" : ""}" data-casefilter="${b.caseNo}"><td><span class="badge info">${b.caseNo}</span></td><td>${esc(caseText(b.caseNo))}</td><td class="r">${b.count}</td><td class="r nowrap">${esc(fmtQ(b.t, 2))}</td></tr>`).join("")}</tbody></table></div>` : `<div class="empty">${th("Brak operacji w wybranym okresie.")}</div>`}</div>
        <div class="card mt4"><div class="card-h"><h3>${th("Wiersze raportu")}</h3><span class="muted">${esc(tp("{n} wiersz|{n} wiersze|{n} wierszy", list.length))}${all.length !== list.length ? ` · ${esc(t("filtr przypadku"))}` : ""}</span></div>
          ${list.length ? (f.layout === "full" ? fullTable(list) : shortTable(list)) + more : `<div class="empty">${th("Brak operacji dla wybranych filtrów.")}</div>`}</div>`;
    },
    bind(page) {
      const f = filters();
      bindPeriod(page, f, "cee", () => App.render());
      $("#cee-wh", page).onchange = e => { f.wh = e.target.value; App.render(); };
      $("#cee-case", page).onchange = e => { f.caseNo = e.target.value; App.render(); };
      $$("[data-ceelayout]", page).forEach(b => b.onclick = () => { f.layout = b.dataset.ceelayout; App.render(); });
      $$("[data-casefilter]", page).forEach(tr => tr.onclick = () => { f.caseNo = String(f.caseNo) === tr.dataset.casefilter ? "" : tr.dataset.casefilter; App.render(); });
      $$("[data-opid]", page).forEach(tr => tr.onclick = () => OpDetail.open(tr.dataset.opid));
      const base = x => `raport_RIC_PL_${x.rg.from}_${x.rg.to}`;
      $("#cee-xlsx", page).onclick = () => { try { xlsx(compute()); } catch (e) { console.error(e); Toast.err(t("Nie udało się wygenerować pliku"), e.message); } };
      $("#cee-print", page).onclick = () => Printer.print(model(compute()), "RAP");
      $("#cee-pdf", page).onclick = () => { const x = compute(); Printer.pdf(model(x), "RAP", base(x)); };
      const ml = $("#cee-mail", page); if (ml) ml.onclick = () => { const x = compute(); Printer.mail(model(x), "RAP", base(x)); };
    }
  };
  UI.CeeView = { compute, model };
})(typeof globalThis !== "undefined" ? globalThis : this);
