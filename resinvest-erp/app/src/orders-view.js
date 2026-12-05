/* =========================================================================
   ResInvest ERP 3.17 — Zamówienia i zlecenia (ekrany) + wydruk na papierze firmowym

   Ekran „zamowienia”: rejestr zamówień zakupu (ZAM) i zleceń usług (ZLC) z filtrami, formularz (pozycje, VAT,
   kontrahent z kartoteki albo nowy), karta dokumentu (podgląd wydruku, statusy, realizacja z dokumentów zakupu,
   historia), szablony (wbudowane + własne), papier firmowy (dane firmy, logo, kolor, stopka, osoba podpisująca).
   Wydruki A4 (okno drukowania przeglądarki → drukarka albo „Zapisz jako PDF”): dokument wypełniony, pusty formularz
   do wypełnienia ręcznie, czysty papier firmowy. Dodatkowo plik PDF programu (nagłówek tekstowy, bez logo).
   Logika i walidacja w silniku (R.Orders); teksty dokumentów po polsku.
   ========================================================================= */
(function (root) {
  "use strict";
  const UI = root.RIWUI;
  const { R, t, esc, $, $$, ic, Toast, Modal, Store, App, Views, Native } = UI;
  const O = R.Orders, P = O.P, { Dates, fmtQ: fq } = R;
  const SRC = "Zamówienia i zlecenia";
  const ST = () => Store.state;
  const T = () => App.tabs.orders || (App.tabs.orders = { q: "", kind: "", status: "", from: "", to: "", wh: "" });
  const canEdit = () => App.can("orders.edit");
  const fld = (id, label, inner, cls) => `<div class="field ${cls || ""}"><label for="${id}">${esc(label)}</label>${inner}</div>`;
  const val = v => v === null || v === undefined ? "" : v;
  const inp = (id, v, attrs) => `<input class="ctrl" id="${id}" value="${esc(val(v))}" ${attrs || ""}>`;
  const area = (id, v, rows, attrs) => `<textarea class="ctrl" id="${id}" rows="${rows || 3}" ${attrs || ""}>${esc(val(v))}</textarea>`;
  const sel = (id, opts, v, attrs) => `<select class="ctrl" id="${id}" ${attrs || ""}>${opts.map(([k, l]) => `<option value="${esc(k)}" ${String(k) === String(val(v)) ? "selected" : ""}>${esc(l)}</option>`).join("")}</select>`;
  const gv = (m, id) => { const el = $("#" + id, m && m.el ? m.el : m); return el ? (el.type === "checkbox" ? el.checked : el.value) : undefined; };
  /** Kwota na dokumencie: zawsze z separatorem tysięcy (spacja nierozdzielająca) i dwoma miejscami po przecinku. */
  const money = v => { const n = Math.round((Number(v) || 0) * 100) / 100, [i, d] = Math.abs(n).toFixed(2).split("."); return (n < 0 ? "−" : "") + i.replace(/\B(?=(\d{3})+(?!\d))/g, "\u00a0") + "," + d; };
  const cur = () => (ST().config && ST().config.currency) || "zł";
  const dpl = d => d ? Dates.pl(d) : "";
  const dtpl = ts => ts ? `${Dates.pl(String(ts).slice(0, 10))} ${String(ts).slice(11, 16)}` : "";
  const lh = () => O.letterhead(ST());
  const errText = res => [res.error, res.errors ? Object.values(res.errors).join("; ") : ""].filter(Boolean).join(" — ");
  const badge = o => `<span class="badge or-st-${esc(o.status)}">${esc(O.STATUS[o.status] || o.status)}</span>`;
  const partnerOpts = kind => [["", "— wybierz z kartoteki —"]].concat((ST().partners || []).filter(p => p.active !== false && (kind === "ZLC" || p.role !== "buyer")).map(p => [p.id, p.name + (p.city ? `, ${p.city}` : "")])).concat([["__new", "+ Nowy kontrahent (wpisz dane)"]]);

  /* ------------------------------------------------------------------ */
  /* Papier firmowy: nagłówek (baner na pełną szerokość albo logo) i stopka z danymi spółki — na każdej stronie A4 */
  /* ------------------------------------------------------------------ */
  const DOC_CSS = `@page{size:A4;margin:0}*{box-sizing:border-box}html,body{margin:0;padding:0}
    body{font:10pt/1.38 Arial,"Helvetica Neue",Helvetica,sans-serif;color:#111;-webkit-print-color-adjust:exact;print-color-adjust:exact}
    .hd{position:fixed;top:0;left:0;right:0;height:var(--hh);overflow:hidden}.hd img.banner{width:100%;height:100%;object-fit:cover;object-position:left top;display:block}
    .hd .lg{display:flex;align-items:center;gap:14px;height:100%;padding:8mm 28mm 0}.hd .lg img{max-height:18mm;max-width:70mm;object-fit:contain}.hd .lg b{font-size:15pt;color:var(--c)}
    .ft{position:fixed;bottom:0;left:0;right:0;height:var(--fh);padding:0 28mm 8mm;display:flex;align-items:flex-end;gap:8mm;font-size:6.7pt;line-height:1.32;color:#333}
    .ft .l{flex:1}.ft .l b{color:#111}.ft .r{text-align:right;white-space:nowrap;font-size:7pt}.ft .r b{color:#111;text-decoration:underline}
    table.pg{width:100%;border-collapse:collapse}table.pg>thead>tr>td{height:var(--top);padding:0}table.pg>tfoot>tr>td{height:var(--bot);padding:0}table.pg>tbody>tr>td{padding:0 28mm;vertical-align:top}
    .wmk{position:fixed;top:42%;left:0;right:0;text-align:center;font:700 96pt/1 Arial,sans-serif;color:rgba(200,30,30,.11);transform:rotate(-38deg);pointer-events:none;letter-spacing:.06em}
    .date-r{text-align:right;margin:0 0 4mm;font-size:9pt}h1.ti{text-align:center;font-size:13pt;margin:0 0 4mm;letter-spacing:.01em}h1.ti small{display:block;font-size:8.5pt;font-weight:400;color:#666;margin-top:1mm}
    table.kv{width:100%;border-collapse:collapse;font-size:8.2pt;line-height:1.32}table.kv th,table.kv td{border:1px solid #9aa0a0;padding:1.5mm 2.4mm;vertical-align:top;text-align:left}table.kv th{width:36%;font-weight:700}
    table.kv ul{margin:0;padding-left:4.2mm}table.kv li{margin:0 0 .3mm}table.in{width:100%;border-collapse:collapse;margin-top:1mm}table.in th,table.in td{border:1px solid #ccc;padding:1mm 1.6mm;font-size:8.5pt}table.in th{width:auto;font-weight:700;background:#f4f5f5}
    .r{text-align:right}.sig2{display:flex;justify-content:space-between;margin-top:9mm;font-size:8pt;break-inside:avoid}.sig2 div{width:40%;text-align:center}.sig2 span{display:block;border-bottom:1px dotted #555;height:6mm;margin-bottom:1.2mm}
    table.zl{width:100%;border-collapse:collapse;font:10.5pt/1.32 "Times New Roman",Times,serif}table.zl td{border:1px solid #333;padding:1.6mm 2mm;vertical-align:top}table.zl td.half{width:50%}
    table.zl b.h{display:block}table.zl ol{margin:2mm 0 2mm 6mm;padding-left:3mm;font-weight:700}table.zl .sigc{height:44mm;position:relative}table.zl .sigc .sl{position:absolute;left:8%;right:8%;bottom:4mm;text-align:center}table.zl .sigc .sl span{display:block;border-bottom:1px dotted #333;height:5mm;margin-bottom:1mm}
    .cap{text-align:center;font-size:8.5pt;font-weight:700;margin-top:4mm}.muted{color:#666}.line{display:inline-block;min-width:45mm;border-bottom:1px dotted #777;height:4.2mm;vertical-align:bottom}.pre{white-space:pre-wrap}
    table.it{width:100%;border-collapse:collapse;margin:3mm 0;font-size:9pt}table.it th,table.it td{border:1px solid #9aa0a0;padding:1.4mm 2mm;vertical-align:top}table.it th{background:#f4f5f5;text-align:left;font-size:8.5pt}table.it tr.blank td{height:7mm}
    .demo{color:#b45309;font-weight:700;font-size:8.5pt}
    @media screen{body{background:#dfe3e1}.sheet{width:210mm;min-height:297mm;margin:10px auto;background:#fff;position:relative;box-shadow:0 2px 14px #0003}.hd,.ft,.wmk{position:absolute}}`;
  function header(L) {
    if (L.banner) return `<div class="hd"><img class="banner" src="${esc(L.banner)}" alt=""></div>`;
    return `<div class="hd"><div class="lg">${L.logo ? `<img src="${esc(L.logo)}" alt="">` : ""}<b>${esc(L.company || "Uzupełnij papier firmowy")}</b></div></div>`;
  }
  /** Etykiety stopki papieru firmowego (dokumenty w języku polskim; czeski / angielski — np. prezentacja programu). */
  const FOOT = { pl: ["siedziba", "Adres do korespondencji", "Wysokość kapitału zakładowego"], cs: ["sídlo", "Korespondenční adresa", "Výše základního kapitálu"], en: ["registered office", "Correspondence address", "Share capital"] };
  function footer(L, lang) {
    const F = FOOT[lang] || FOOT.pl;
    const seat = [L.address, [L.postcode, L.city].filter(Boolean).join(" ")].filter(Boolean).join(", ");
    const reg = [L.nip && `NIP: ${L.nip}`, L.regon && `REGON: ${L.regon}`, L.krs && `KRS: ${L.krs}${L.court ? " - " + L.court : ""}`].filter(Boolean).join(", ");
    const bank = [L.bank, L.account].filter(Boolean).join(": ");
    return `<div class="ft"><div class="l"><b>${esc([L.company, seat && `${F[0]}: ${seat}`].filter(Boolean).join(", "))}</b>${L.corrAddress ? `<br>${F[1]}: ${esc(L.corrAddress)}` : ""}${reg ? `<br>${esc(reg)}` : ""}${L.capital ? `<br>${F[2]} ${esc(L.capital)}` : ""}${bank ? `<br>${esc(bank)}` : ""}${L.footer ? `<br>${esc(L.footer)}` : ""}</div>
      <div class="r">${[L.phone && `tel. ${esc(L.phone)}`, L.email && esc(L.email)].filter(Boolean).join("<br>")}${L.www ? `<br><b>${esc(L.www)}</b>` : ""}</div></div>`;
  }
  /** Strona A4: nagłówek i stopka powtarzane na każdej stronie wydruku (odstępy jak w szablonie Word firmy). */
  function page(L, body, title, draft, lang) {
    const color = /^#[0-9a-f]{6}$/i.test(L.color || "") ? L.color : "#0A1A21";
    const hh = L.banner ? "27.8mm" : "30mm";
    return `<!doctype html><html lang="${esc(lang || "pl")}"><head><meta charset="utf-8"><title>${esc(title)}</title><style>:root{--c:${color};--hh:${hh};--fh:34mm;--top:40mm;--bot:29mm}${DOC_CSS}<\/style></head><body><div class="sheet">${header(L)}${footer(L, lang)}${draft ? `<div class="wmk">PROJEKT</div>` : ""}
      <table class="pg"><thead><tr><td></td></tr></thead><tfoot><tr><td></td></tr></tfoot><tbody><tr><td>${body}</td></tr></tbody></table></div></body></html>`;
  }
  const L2 = `<span class="line"></span>`;
  const nl = s => esc(s || "").replace(/\n/g, "<br>");
  const bullets = (...texts) => { const items = texts.filter(Boolean).join("\n").split(/\n+/).map(x => x.replace(/^\s*(?:[-•*]|\d+[.)])\s*/, "").trim()).filter(Boolean); return items.length ? `<ul>${items.map(x => `<li>${esc(x)}</li>`).join("")}</ul>` : ""; };
  const usLines = L => [L.company, L.address, [L.postcode, L.city].filter(Boolean).join(" "), L.nip && `NIP: ${L.nip}`].filter(Boolean);
  const themLines = p => [p.name, p.address, p.city, p.nip && `NIP: ${p.nip}`].filter(Boolean);
  const payText = o => `${o.payDays != null ? `${o.payDays} dni` : ""}${o.payBasis && O.PAY_BASIS[o.payBasis] ? " " + O.PAY_BASIS[o.payBasis] : ""}`.trim();
  const placeDate = (L, o) => `${esc((o && o.place) || L.city || "")}, dnia ${o ? esc(dpl(o.date)) : L2}`;

  /** Zamówienie — tabela „pole — wartość” (wzór firmy). */
  function bodyZamowienie(o, L, S) {
    const tot = O.totals(o), party = O.party(S, o), wh = o.whId ? R.byId(S.warehouses, o.whId) : null, one = tot.lines.length === 1 ? tot.lines[0] : null;
    const rows = [["Przedmiot zamówienia", esc(o.subject || tot.lines.map(l => l.name).join(", "))],
      ["Zamawiający", usLines(L).map(esc).join("<br>")], ["Sprzedający", themLines(party).map(esc).join("<br>")]];
    if (o.validTo || o.deliveryTo) rows.push(["Czas obowiązywania zamówienia", esc(o.validTo ? `Do ${dpl(o.validTo)}` : [dpl(o.deliveryFrom), dpl(o.deliveryTo)].filter(Boolean).join(" – "))]);
    rows.push(["Miejsce i warunki odbioru towaru", nl(o.deliveryPlace || (wh ? wh.name : ""))]);
    if (one) {
      rows.push(["Ilość", esc(`${fq(one.qty)}${o.tolerance ? ` (${o.tolerance})` : ""}`)], ["Jednostka", esc(O.unitLabel(one.unit))]);
      if (o.measure) rows.push(["Surowiec i pomiar", nl(o.measure)]);
      rows.push(["Termin płatności", esc(payText(o))], [`Cena (PLN)/${esc(O.unitLabel(one.unit))} netto`, esc(`${money(one.price)} PLN/${O.unitLabel(one.unit)}`)]);
    } else {
      if (o.measure) rows.push(["Surowiec i pomiar", nl(o.measure)]);
      rows.push(["Pozycje", `<table class="in"><thead><tr><th>Towar</th><th class="r">Ilość</th><th>J.m.</th><th class="r">Cena netto</th><th class="r">Wartość netto</th></tr></thead><tbody>${tot.lines.map(l => `<tr><td>${esc(l.name)}</td><td class="r">${esc(fq(l.qty))}</td><td>${esc(O.unitLabel(l.unit))}</td><td class="r">${money(l.price)}</td><td class="r">${money(l.net)}</td></tr>`).join("")}</tbody></table>${o.tolerance ? `<div>Tolerancja ilości: ${esc(o.tolerance)}</div>` : ""}`],
        ["Termin płatności", esc(payText(o))]);
    }
    rows.push(["Szacunkowa wartość netto", esc(`${money(tot.net)} zł${one ? " (wg ilości bazowej)" : ""}`)]);
    if (o.deliveryFrom && o.validTo) rows.push(["Termin dostaw", esc([dpl(o.deliveryFrom), dpl(o.deliveryTo)].filter(Boolean).join(" – "))]);
    if (o.transport) rows.push(["Transport", esc(o.transport)]);
    rows.push(["Metoda płatności", esc(O.PAY_DOC[o.payMethod] || O.PAY_DOC.przelew)], ["Osoba prowadząca", esc(o.contact || "")]);
    if (o.reference) rows.push(["Dotyczy", esc(o.reference)]);
    const uw = bullets(o.conditions, o.notes); if (uw) rows.push(["Uwagi", uw]);
    const draft = o.status === "DRAFT";
    return `<div class="date-r">${o.demo ? `<span class="demo" style="float:left">PRZYKŁAD — DOKUMENT DEMONSTRACYJNY</span>` : draft ? `<span class="muted" style="float:left">projekt nr ${esc(o.no)}</span>` : ""}${placeDate(L, o)}</div>
      <h1 class="ti">${draft ? "ZAMÓWIENIE — PROJEKT" : `ZAMÓWIENIE nr ${esc(o.no)}`}${!draft && o.version > 1 ? `<small>wersja ${o.version}</small>` : ""}</h1>
      <table class="kv"><tbody>${rows.map(([k, v]) => `<tr><th>${k}</th><td>${v}</td></tr>`).join("")}</tbody></table>
      <div class="sig2"><div><span></span>Sprzedający</div><div><span></span>Zamawiający${o.signer ? `<br><small>${esc([o.signer, o.signerTitle].filter(Boolean).join(", "))}</small>` : ""}</div></div>`;
  }
  /** Zlecenie — sekcje w ramkach (wzór firmy). */
  function bodyZlecenie(o, L, S) {
    const party = O.party(S, o), tot = O.totals(o);
    const us = [`<b>Firma: ${esc(L.company || "")}</b>`, esc(L.address || ""), esc([L.postcode, L.city].filter(Boolean).join(" ")), L.nip ? `NIP: ${esc(L.nip)}` : ""].filter(Boolean).join("<br>");
    const them = [`<b>Firma: ${esc(party.name)}</b>`, esc([party.address, party.city].filter(Boolean).join(", ")), party.nip ? `NIP - ${esc(party.nip)}` : ""].filter(Boolean).join("<br>");
    const price = tot.lines.map(l => `<li>${esc(l.name)}: ${esc(String(l.price).replace(".", ","))}zł/${esc(O.unitLabel(l.unit))}${l.qty !== 1 ? ` × ${esc(fq(l.qty))}` : ""};</li>`).join("");
    const det = [o.fullDesc ? `Dokładny opis usługi: ${nl(o.fullDesc)}` : "", o.cargo ? `Rodzaj przewożonego towaru: ${esc(o.cargo)}` : "", o.routeFrom ? `Punkt wyjściowy: ${esc(o.routeFrom)};` : "", o.routeTo ? `Punkt wejściowy: ${esc(o.routeTo)};` : ""].filter(Boolean).join("<br>");
    const draft = o.status === "DRAFT";
    return `${o.demo ? `<div class="demo" style="margin-bottom:2mm">PRZYKŁAD — DOKUMENT DEMONSTRACYJNY</div>` : ""}<table class="zl"><tbody>
      <tr><td class="half"><b class="h">Zleceniobiorca:</b>${them}</td><td class="half"><b class="h">Zleceniodawca:</b>${us}</td></tr>
      <tr><td colspan="2"><b class="h">Krótki opis usługi:</b>${nl(o.shortDesc || o.title || "")}</td></tr>
      <tr><td colspan="2"><b class="h">Cena netto:</b><ol>${price}</ol><b>Płatność: ${esc(payText(o))}</b></td></tr>
      <tr><td colspan="2">${det}${det ? "<br><br>" : ""}${o.loadingTerms ? `Terminy załadunku:<br>${esc(o.loadingTerms)}<br><br>` : o.deliveryFrom ? `Termin wykonania:<br>${esc([dpl(o.deliveryFrom), dpl(o.deliveryTo)].filter(Boolean).join(" – "))}<br><br>` : ""}
        ${o.conditions ? `Warunki: <span class="pre">${esc(o.conditions)}</span><br><br>` : ""}${o.notes ? `Uwagi: <span class="pre">${esc(o.notes)}</span><br><br>` : ""}
        Po stronie Zleceniodawcy sprawę prowadzi:<br>${esc(o.contact || "")}<br>Po stronie Zleceniobiorcy:<br>${esc(o.partyContact || "")}</td></tr>
      <tr><td class="half sigc">${placeDate(L, o).replace(", dnia", ", dnia:")}<div class="sl"><span></span>Zleceniobiorca:</div></td><td class="half sigc">${placeDate(L, o)}<div class="sl"><span></span>Zleceniodawca:</div></td></tr>
      </tbody></table><div class="cap">${draft ? "Zlecenie — projekt" : "Zlecenie"} nr ${esc(o.no)}${o.version > 1 ? ` (wersja ${o.version})` : ""}</div>`;
  }
  /** Tabela pozycji z VAT (układ uniwersalny). */
  function bodyTabela(o, L, S) {
    const tot = O.totals(o), party = O.party(S, o), wh = o.whId ? R.byId(S.warehouses, o.whId) : null, kind = o.kind;
    const terms = [["Termin", [dpl(o.deliveryFrom), o.deliveryTo !== o.deliveryFrom && dpl(o.deliveryTo)].filter(Boolean).join(" – ")], [kind === "ZAM" ? "Miejsce dostawy" : "Miejsce wykonania", o.deliveryPlace || (wh ? wh.name : "")],
      ["Transport", o.transport], ["Płatność", `${O.PAY_DOC[o.payMethod] || O.PAY_DOC.przelew}, ${payText(o)}`], ["Osoba prowadząca", o.contact]].filter(x => x[1]);
    return `<div class="date-r">${placeDate(L, o)}</div><h1 class="ti">${esc(O.TITLES[kind])}${o.status === "DRAFT" ? " — PROJEKT" : ""} nr ${esc(o.no)}<small>${esc(o.title || "")}</small></h1>
      <table class="kv"><tbody><tr><th>${kind === "ZAM" ? "Zamawiający" : "Zleceniodawca"}</th><td>${usLines(L).map(esc).join("<br>")}</td></tr><tr><th>${kind === "ZAM" ? "Sprzedający" : "Wykonawca"}</th><td>${themLines(party).map(esc).join("<br>")}</td></tr></tbody></table>
      ${o.intro ? `<p>${esc(o.intro)}</p>` : ""}
      <table class="it"><thead><tr><th>Lp.</th><th>Nazwa towaru / usługi</th><th class="r">Ilość</th><th>J.m.</th><th class="r">Cena netto</th><th class="r">VAT</th><th class="r">Wartość netto</th></tr></thead><tbody>
      ${tot.lines.map((l, i) => `<tr><td>${i + 1}</td><td>${esc(l.name)}</td><td class="r">${esc(fq(l.qty))}</td><td>${esc(O.unitLabel(l.unit))}</td><td class="r">${money(l.price)}</td><td class="r">${esc(O.VAT[l.vat])}</td><td class="r">${money(l.net)}</td></tr>`).join("")}
      ${tot.rates.map(r => `<tr><td colspan="6" class="r">Stawka ${esc(r.label)}: netto ${money(r.net)} · VAT ${money(r.vat)}</td><td class="r">${money(r.gross)}</td></tr>`).join("")}
      <tr><th colspan="6" class="r">Razem brutto ${esc(cur())}</th><th class="r">${money(tot.gross)}</th></tr></tbody></table>
      <div>Słownie brutto: ${esc(O.amountWords(tot.gross, cur()))}</div>
      <table class="kv" style="margin-top:3mm"><tbody>${terms.map(([k, v]) => `<tr><th>${esc(k)}</th><td>${esc(v)}</td></tr>`).join("")}${bullets(o.conditions, o.notes) ? `<tr><th>Uwagi</th><td>${bullets(o.conditions, o.notes)}</td></tr>` : ""}</tbody></table>
      <div class="sig2"><div><span></span>${kind === "ZAM" ? "Sprzedający" : "Wykonawca"}</div><div><span></span>${kind === "ZAM" ? "Zamawiający" : "Zleceniodawca"}</div></div>`;
  }
  /** Pusty formularz do wypełnienia ręcznie (układ jak dokument wypełniony). */
  function bodyBlank(kind, L) {
    if (kind === "ZLC") return `<table class="zl"><tbody>
      <tr><td class="half"><b class="h">Zleceniobiorca:</b>Firma: ${L2}<br>${L2}<br>NIP - ${L2}</td><td class="half"><b class="h">Zleceniodawca:</b><b>Firma: ${esc(L.company || "")}</b><br>${esc(L.address || "")}<br>${esc([L.postcode, L.city].filter(Boolean).join(" "))}<br>NIP: ${esc(L.nip || "")}</td></tr>
      <tr><td colspan="2" style="height:22mm"><b class="h">Krótki opis usługi:</b></td></tr><tr><td colspan="2" style="height:34mm"><b class="h">Cena netto:</b><ol><li>${L2}</li><li>${L2}</li></ol><b>Płatność: ${L2}</b></td></tr>
      <tr><td colspan="2" style="height:62mm">Dokładny opis usługi:<br><br>Rodzaj przewożonego towaru: ${L2}<br>Punkt wyjściowy: ${L2}<br>Punkt wejściowy: ${L2}<br><br>Terminy załadunku: ${L2}<br><br>Po stronie Zleceniodawcy sprawę prowadzi: ${L2}<br>Po stronie Zleceniobiorcy: ${L2}</td></tr>
      <tr><td class="half sigc">${esc(L.city || "")}, dnia: ${L2}<div class="sl"><span></span>Zleceniobiorca:</div></td><td class="half sigc">${esc(L.city || "")}, dnia ${L2}<div class="sl"><span></span>Zleceniodawca:</div></td></tr></tbody></table><div class="cap">Zlecenie nr ${L2}</div>`;
    const rows = ["Przedmiot zamówienia", "Zamawiający", "Sprzedający", "Czas obowiązywania zamówienia", "Miejsce i warunki odbioru towaru", "Ilość", "Jednostka", "Surowiec i pomiar", "Termin płatności", "Cena (PLN)/jedn. netto", "Szacunkowa wartość netto", "Metoda płatności", "Osoba prowadząca", "Uwagi"];
    return `<div class="date-r">${esc(L.city || "")}, dnia ${L2}</div><h1 class="ti">ZAMÓWIENIE nr ${L2}</h1><table class="kv"><tbody>${rows.map(k => `<tr><th>${esc(k)}</th><td style="height:${k === "Uwagi" ? 34 : k === "Zamawiający" || k === "Sprzedający" ? 14 : 8}mm">${k === "Zamawiający" ? usLines(L).map(esc).join("<br>") : ""}</td></tr>`).join("")}</tbody></table>
      <div class="sig2"><div><span></span>Sprzedający</div><div><span></span>Zamawiający</div></div>`;
  }
  /** Dokument wypełniony albo pusty formularz (blank: rodzaj ZAM / ZLC). */
  function docHtml(o, blankKind) {
    const L = lh(), S = ST();
    if (!o) return page(L, bodyBlank(blankKind, L), `${O.TITLES[blankKind]} — formularz`);
    const lay = O.layoutOf(o);
    const body = lay === "zlecenie" ? bodyZlecenie(o, L, S) : lay === "tabela" ? bodyTabela(o, L, S) : bodyZamowienie(o, L, S);
    return page(L, body, `${O.TITLES[o.kind]} ${o.no}`, o.status === "DRAFT");
  }
  const paperHtml = () => page(lh(), "", "Papier firmowy");

  /* ------------------------------------------------------------------ */
  /* WZ / PZ na papierze firmowym — z dokumentów ERP (bez drugiej ewidencji)                              */
  /* ------------------------------------------------------------------ */
  const WZPZ = { PZ: ["PZ — PRZYJĘCIE ZEWNĘTRZNE", "Dostawca", "Data przyjęcia", "Dostarczył", "Przyjął (magazyn)"], WZ: ["WZ — WYDANIE ZEWNĘTRZNE", "Odbiorca", "Data wydania", "Wydał (magazyn)", "Odebrał"] };
  /** Dokumenty PZ / WZ z operacji ERP (każdy dokument transakcji — ta sama numeracja co w rejestrze dokumentów). */
  function erpDocs(S) {
    const out = [], my = new Set(App.myWarehouses().map(w => w.id));
    for (const op of S.operations) {
      if (op.deleted || !my.has(op.whId)) continue;
      for (const d of op.documents || []) if (d.type === "PZ" || d.type === "WZ") out.push({ op, d });
    }
    return out.sort((a, b) => a.op.date < b.op.date ? 1 : a.op.date > b.op.date ? -1 : String(b.d.no).localeCompare(String(a.d.no)));
  }
  function wzpzHtml(op, d, prices) {
    const L = lh(), S = ST(), T5 = WZPZ[d.type], p = d.partnerId ? R.byId(S.partners, d.partnerId) : null, wh = R.byId(S.warehouses, op.whId), pr = R.byId(S.products, d.productId);
    const party = p ? themLines({ name: p.name, address: p.address, city: p.city, nip: p.nip }) : [d.partner || ""];
    const tr = (op.documents || []).find(x => x.type === "TR"), runs = tr && tr.transport && tr.transport.runs || [];
    const rows = [["Numer dokumentu", esc(d.no)], ["Data dokumentu", esc(dpl(d.docDate || op.date))], [T5[2], esc(dpl(op.date))], ["Magazyn", esc([wh && wh.name, wh && wh.address].filter(Boolean).join(", "))],
      [T5[1], party.map(esc).join("<br>")]];
    if (d.basis) rows.push(["Podstawa", esc(d.basis)]);
    if (op.extDoc) rows.push(["Dokument zewnętrzny", esc(typeof op.extDoc === "object" ? Object.values(op.extDoc).filter(Boolean).join(" ") : op.extDoc)]);
    if (d.place && d.place !== (wh && wh.name)) rows.push(["Miejsce", esc(d.place)]);
    const ordersOf = (S.orders || []).filter(x => (x.opIds || []).includes(op.id)).map(x => x.no);
    if (ordersOf.length) rows.push(["Zamówienie / zlecenie", esc(ordersOf.join(", "))]);
    const body = `<div class="date-r">${esc(L.city || "")}, dnia ${esc(dpl(d.docDate || op.date))}</div>${op.demo || S.meta && S.meta.sample ? "" : ""}
      <h1 class="ti">${esc(T5[0])}<small>nr ${esc(d.no)}${op.status === "CANCELLED" ? " — ANULOWANY" : ""}</small></h1>
      <table class="kv"><tbody>${rows.map(([k, v]) => `<tr><th>${esc(k)}</th><td>${v}</td></tr>`).join("")}</tbody></table>
      <table class="it"><thead><tr><th>Lp.</th><th>Towar</th><th class="r">Ilość</th><th>J.m.</th><th class="r">Masa t</th>${prices ? `<th class="r">Cena netto</th><th class="r">Wartość netto</th>` : ""}</tr></thead><tbody>
        <tr><td>1</td><td>${esc(pr ? pr.name : "")}</td><td class="r">${esc(fq(d.qty))}</td><td>${esc(O.unitLabel(d.unit))}</td><td class="r">${d.weightT != null ? esc(fq(d.weightT)) : ""}</td>${prices ? `<td class="r">${d.price != null ? `${money(d.price)} zł/${esc(O.unitLabel(d.priceUnit || d.unit))}` : ""}</td><td class="r">${money(d.value)}</td>` : ""}</tr></tbody></table>
      ${runs.length ? `<table class="it"><thead><tr><th>Kurs</th><th>Pojazd / przewoźnik</th><th>Kierowca</th><th>Kwit / dokument</th><th class="r">Ilość</th><th class="r">Masa t</th></tr></thead><tbody>${runs.map(r => `<tr><td>${esc(r.no || "")}</td><td>${esc([r.reg, r.company, r.vehicle].filter(Boolean).join(" · "))}</td><td>${esc(r.driver || "")}</td><td>${esc(r.kwit || "")}</td><td class="r">${r.qty != null ? esc(fq(r.qty)) : ""}</td><td class="r">${r.weightT != null ? esc(fq(r.weightT)) : ""}</td></tr>`).join("")}</tbody></table>` : ""}
      ${op.notes ? `<table class="kv"><tbody><tr><th>Uwagi</th><td class="pre">${esc(op.notes)}</td></tr></tbody></table>` : ""}
      <div class="sig2"><div><span></span>Wystawił: ${esc(op.userName || "")}</div><div><span></span>${esc(T5[3])}</div></div><div class="sig2" style="margin-top:12mm"><div></div><div><span></span>${esc(T5[4])}</div></div>`;
    return page(L, body, `${d.type} ${d.no}`);
  }
  function wzpzDialog() {
    const S = ST(), all = erpDocs(S);
    const m = Modal.open({ title: "Dokument WZ / PZ na papierze firmowym", sub: "Dokumenty z ewidencji magazynowej (przyjęcia i wydania). Nowy dokument powstaje z operacji w programie — ruch magazynowy i numer nadaje ewidencja, bez podwójnego wpisywania.", xwide: true, id: "or-wzpz",
      body: `<div class="toolbar"><div class="field"><label for="wz-q">Szukaj</label><input class="ctrl" id="wz-q" placeholder="numer, kontrahent, towar…"></div>${fld("wz-t", "Rodzaj", sel("wz-t", [["", "PZ i WZ"], ["PZ", "PZ — przyjęcia"], ["WZ", "WZ — wydania"]], ""))}
        <label class="inline-opt"><input type="checkbox" id="wz-pr" checked> z cenami i wartością</label>${App.can("op.create") ? `<a class="btn" href="#/nowa" id="wz-new">${ic("plus", 15)} Nowa operacja (PZ / WZ)</a>` : ""}</div>
        <div class="tbl-wrap"><table class="tbl" id="wz-table"><thead><tr><th>Rodzaj</th><th>Numer</th><th>Data</th><th>Kontrahent</th><th>Towar</th><th class="r">Ilość</th><th></th></tr></thead><tbody id="wz-body"></tbody></table></div>` });
    const draw = () => {
      const q = String(gv(m, "wz-q") || "").toLowerCase(), ty = gv(m, "wz-t");
      const list = all.filter(x => (!ty || x.d.type === ty) && (!q || [x.d.no, x.d.partner, (R.byId(S.products, x.d.productId) || {}).name].join(" ").toLowerCase().includes(q))).slice(0, 200);
      $("#wz-body", m.el).innerHTML = list.map((x, i) => `<tr><td><span class="badge">${esc(x.d.type)}</span></td><td class="mono">${esc(x.d.no)}</td><td>${esc(dpl(x.op.date))}</td><td>${esc(x.d.partner || "")}</td><td>${esc((R.byId(S.products, x.d.productId) || {}).name || "")}</td><td class="r">${esc(fq(x.d.qty))} ${esc(O.unitLabel(x.d.unit))}</td>
        <td class="r nowrap"><button class="btn sm primary" type="button" data-wzp="${all.indexOf(x)}">${ic("print", 14)} Drukuj</button></td></tr>`).join("") || `<tr><td colspan="7" class="muted">Brak dokumentów</td></tr>`;
      $$("[data-wzp]", m.el).forEach(b => b.onclick = () => { const x = all[Number(b.dataset.wzp)]; printHtml(wzpzHtml(x.op, x.d, !!gv(m, "wz-pr")), `${x.d.type} ${x.d.no}`); Store.exec("print.register", { kind: "DOC", title: `${x.d.type} ${x.d.no} (papier firmowy)`, range: x.op.date, wh: App.whName(x.op.whId), format: "print" }, SRC).catch(() => {}); });
    };
    draw();
    $("#wz-q", m.el).oninput = draw; $("#wz-t", m.el).onchange = draw;
    const nw = $("#wz-new", m.el); if (nw) nw.onclick = () => m.close();
  }
  /** Druk: okno drukowania przeglądarki (drukarka albo „Zapisz jako PDF”); aplikacja na telefon — drukowanie systemu. */
  function printHtml(html, title) {
    if (Native && Native.on && root.RIWNative && typeof root.RIWNative.printHtml === "function") { try { root.RIWNative.printHtml(html, title); } catch (e) {} return; }
    const w = root.open("", "_blank");
    if (!w) return Toast.warn("Okno wydruku zablokowane", "Zezwól na wyskakujące okna dla tego programu.");
    w.document.write(html); w.document.close(); w.focus();
    setTimeout(() => { try { w.print(); } catch (e) {} }, 250);
    root.RIW_DEBUG.lastOrderPrint = { title, size: html.length };
  }
  /** PDF programu (nagłówek tekstowy, bez logo) — do wysłania e-mailem lub archiwum. */
  function pdf(o) {
    const L = lh(), S = ST(), tot = O.totals(o), party = O.party(S, o);
    UI.Printer.pdf({ title: `${O.TITLES[o.kind]} nr ${o.no}`, subtitle: [L.company, [L.address, L.city].filter(Boolean).join(", "), L.nip && `NIP ${L.nip}`].filter(Boolean).join(" · "), orientation: "portrait", number: o.no, rangeText: dpl(o.date), whText: App.whName(o.whId),
      meta: [["Data", dpl(o.date)], [o.kind === "ZAM" ? "Dostawca" : "Wykonawca", [party.name, party.nip && "NIP " + party.nip].filter(Boolean).join(", ")], ["Adres", [party.address, party.city].filter(Boolean).join(", ")], ["Termin", [dpl(o.deliveryFrom), dpl(o.deliveryTo)].filter(Boolean).join(" – ")], ["Miejsce", o.deliveryPlace || App.whName(o.whId)], ["Płatność", `${O.PAY[o.payMethod] || "Przelew"}, ${o.payDays ?? 14} dni`]],
      blocks: [o.intro ? { type: "p", text: o.intro } : { type: "space", h: 1 },
        { type: "table", columns: [{ label: "Lp.", w: 0.5 }, { label: "Nazwa", w: 4 }, { label: "Ilość", w: 1, align: "right" }, { label: "J.m.", w: 0.7 }, { label: "Cena netto", w: 1.2, align: "right" }, { label: "VAT", w: 0.7, align: "right" }, { label: "Wartość netto", w: 1.4, align: "right" }],
          rows: tot.lines.map((l, i) => [String(i + 1), l.name, fq(l.qty), l.unit, money(l.price), O.VAT[l.vat], money(l.net)]), foot: ["", "Razem", "", "", "", "", money(tot.net)] },
        { type: "kv", rows: [["Netto", `${money(tot.net)} ${cur()}`], ["VAT", `${money(tot.vat)} ${cur()}`], ["Brutto", `${money(tot.gross)} ${cur()}`], ["Słownie", O.amountWords(tot.gross, cur())]] },
        o.conditions ? { type: "p", text: "Warunki:\n" + o.conditions } : { type: "space", h: 1 }, o.notes ? { type: "p", text: "Uwagi:\n" + o.notes } : { type: "space", h: 1 },
        { type: "signatures", labels: [o.kind === "ZAM" ? "Zamawiający" : "Zleceniodawca", o.kind === "ZAM" ? "Dostawca" : "Wykonawca"] }] }, "ZAM", `${o.kind}_${o.no.replace(/\//g, "-")}`);
  }

  /* ------------------------------------------------------------------ */
  /* Formularz                                                           */
  /* ------------------------------------------------------------------ */
  function lineRow(l, i) {
    const prods = [["", "— dowolna pozycja —"]].concat(ST().products.filter(p => p.active !== false).map(p => [p.id, p.name]));
    return `<tr data-line="${i}"><td>${sel("ol-p" + i, prods, l.productId, 'data-lp aria-label="Produkt z kartoteki"')}<input class="ctrl mt2" id="ol-n${i}" value="${esc(val(l.name))}" placeholder="Nazwa towaru / usługi" aria-label="Nazwa"></td>
      <td><input class="ctrl r" id="ol-q${i}" value="${esc(l.qty === undefined || l.qty === "" ? "" : fq(l.qty))}" inputmode="decimal" aria-label="Ilość"></td>
      <td>${sel("ol-u" + i, O.UNITS.map(u => [u, R.Units.label ? R.Units.label(u) : u]).concat(O.UNITS.includes(l.unit) || !l.unit ? [] : [[l.unit, l.unit]]), l.unit || "szt.", 'aria-label="Jednostka"')}</td>
      <td><input class="ctrl r" id="ol-c${i}" value="${esc(l.price === undefined || l.price === "" ? "" : String(l.price).replace(".", ","))}" inputmode="decimal" aria-label="Cena netto"></td>
      <td>${sel("ol-v" + i, Object.entries(O.VAT), l.vat || "23", 'aria-label="VAT"')}</td><td class="r" id="ol-w${i}">—</td>
      <td><button class="btn sm ghost" type="button" data-ldel="${i}" aria-label="Usuń pozycję">${ic("trash", 14)}</button></td></tr>`;
  }
  function orderDialog(o, preset) {
    const S = ST(), p = Object.assign({ kind: "ZAM", lines: [{}], whId: App.user().whId, date: App.today() }, preset || {}, o ? JSON.parse(JSON.stringify(o)) : {});
    if (!o && p.templateId && !preset.lines) { const tp = O.templateOf(S, p.templateId); if (tp) Object.assign(p, { kind: tp.kind, title: tp.title, intro: tp.intro, conditions: tp.conditions, payDays: tp.payDays, layout: tp.layout, payBasis: tp.payBasis, subject: tp.subject, tolerance: tp.tolerance, measure: tp.measure, shortDesc: tp.shortDesc, cargo: tp.cargo, lines: tp.lines.map(l => Object.assign({}, l)) }); }
    if (!p.lines || !p.lines.length) p.lines = [{}];
    const isNew = !o, sent = o && ["SENT", "CONFIRMED", "PARTIAL"].includes(o.status), party = p.party || {};
    const m = Modal.open({ title: o ? P("{k} {no}", { k: O.KINDS[o.kind], no: o.no }) : "Nowe zamówienie / zlecenie", sub: "Dokument na papierze firmowym. Zamówienie nie zmienia stanu magazynu — ruch powstaje z dokumentu zakupu (PZ).", xwide: true, id: "or-form",
      body: `<div class="or-form">
        ${isNew ? `${fld("of-kind", "Rodzaj", sel("of-kind", Object.entries(O.KINDS), p.kind))}${fld("of-tpl", "Szablon", sel("of-tpl", [["", "— bez szablonu —"]].concat(O.templates(S).map(x => [x.id, `${x.name}${x.builtin ? "" : " (własny)"}`])), p.templateId))}` : ""}
        ${fld("of-date", "Data", inp("of-date", p.date, 'type="date"'))}${fld("of-wh", "Magazyn (dostawa / miejsce)", sel("of-wh", [["", "—"]].concat(App.myWarehouses().map(w => [w.id, w.name])), p.whId))}
        ${fld("of-title", "Tytuł dokumentu", inp("of-title", p.title))}${fld("of-layout", "Układ wydruku", sel("of-layout", Object.entries(O.LAYOUTS), O.layoutOf(p)))}
        <div class="wide or-grid or-sect" data-for="ZAM">${fld("of-subject", "Przedmiot zamówienia", inp("of-subject", p.subject))}${fld("of-valid", "Czas obowiązywania (do)", inp("of-valid", p.validTo, 'type="date"'))}${fld("of-tol", "Tolerancja ilości", inp("of-tol", p.tolerance, 'placeholder="+/-10%"'))}
          ${fld("of-measure", "Surowiec i pomiar", area("of-measure", p.measure, 2), "wide")}</div>
        <div class="wide or-grid or-sect" data-for="ZLC">${fld("of-short", "Krótki opis usługi", area("of-short", p.shortDesc, 2), "wide")}${fld("of-full", "Dokładny opis usługi", area("of-full", p.fullDesc, 2), "wide")}
          ${fld("of-cargo", "Rodzaj przewożonego towaru", inp("of-cargo", p.cargo))}${fld("of-rfrom", "Punkt wyjściowy", inp("of-rfrom", p.routeFrom))}${fld("of-rto", "Punkt wejściowy", inp("of-rto", p.routeTo))}
          ${fld("of-load", "Terminy załadunku", inp("of-load", p.loadingTerms, 'placeholder="np. Grudzień 2026"'))}${fld("of-pcont", "Po stronie Zleceniobiorcy (kontakt)", inp("of-pcont", p.partyContact))}</div>
        <h4 class="or-h wide">${p.kind === "ZLC" ? "Wykonawca" : "Dostawca"}</h4>
        ${fld("of-partner", "Kontrahent", sel("of-partner", partnerOpts(p.kind), p.partnerId || (party.name ? "__new" : "")), "wide")}
        <div class="or-new wide ${p.partnerId || !party.name && p.partnerId !== "__new" ? "hidden" : ""}" id="of-newbox"><div class="or-grid">${fld("of-pn", "Nazwa", inp("of-pn", party.name))}${fld("of-pnip", "NIP", inp("of-pnip", party.nip))}${fld("of-paddr", "Adres", inp("of-paddr", party.address))}${fld("of-pcity", "Miejscowość", inp("of-pcity", party.city))}${fld("of-pphone", "Telefon", inp("of-pphone", party.phone))}${fld("of-pmail", "E-mail", inp("of-pmail", party.email, 'type="email"'))}</div>
          ${App.can("master.edit") ? `<label class="inline-opt"><input type="checkbox" id="of-psave"> Dopisz do kartoteki kontrahentów</label>` : ""}</div>
        ${fld("of-ref", "Dotyczy (umowa, zapytanie, dokument)", inp("of-ref", p.reference), "wide")}
        ${fld("of-intro", "Wstęp", area("of-intro", p.intro, 2), "wide")}
        <h4 class="or-h wide">Pozycje</h4>
        <div class="tbl-wrap wide"><table class="tbl or-lines"><thead><tr><th>Towar / usługa</th><th class="r">Ilość</th><th>J.m.</th><th class="r">Cena netto ${esc(cur())}</th><th>VAT</th><th class="r">Wartość netto</th><th></th></tr></thead><tbody id="of-lines">${p.lines.map(lineRow).join("")}</tbody></table></div>
        <div class="wide or-row"><button class="btn sm" type="button" id="of-addline">${ic("plus", 14)} Dodaj pozycję</button><b class="or-sum" id="of-sum"></b></div>
        <h4 class="or-h wide">Warunki</h4>
        ${fld("of-df", "Termin od", inp("of-df", p.deliveryFrom, 'type="date"'))}${fld("of-dt", "Termin do", inp("of-dt", p.deliveryTo, 'type="date"'))}
        ${fld("of-place", p.kind === "ZLC" ? "Miejsce wykonania" : "Miejsce dostawy", inp("of-place", p.deliveryPlace, 'placeholder="puste = adres magazynu"'))}${fld("of-tr", "Transport", inp("of-tr", p.transport))}
        ${fld("of-pm", "Forma płatności", sel("of-pm", Object.entries(O.PAY), p.payMethod || "przelew"))}${fld("of-pd", "Termin płatności (dni)", inp("of-pd", p.payDays ?? 14, 'inputmode="numeric"'))}${fld("of-pb", "Liczony", sel("of-pb", Object.entries(O.PAY_BASIS).map(([k, v]) => [k, v || "— (sam termin)"]), p.payBasis === undefined ? (p.kind === "ZLC" ? "wystawienia" : "") : p.payBasis))}
        ${fld("of-cond", "Warunki (drukowane na dokumencie)", area("of-cond", p.conditions, 4), "wide")}
        ${fld("of-notes", "Uwagi", area("of-notes", p.notes, 2), "wide")}
        ${fld("of-signer", "Podpisuje", inp("of-signer", p.signer))}${fld("of-stitle", "Stanowisko", inp("of-stitle", p.signerTitle))}
        ${fld("of-contact", "Osoba prowadząca (imię, nazwisko, telefon)", inp("of-contact", p.contact))}${fld("of-cityp", "Miejscowość wystawienia", inp("of-cityp", p.place))}
        ${sent ? fld("of-reason", "Powód zmiany (dokument był wysłany — powstanie nowa wersja)", inp("of-reason", ""), "wide") : ""}
        <div class="msg hidden wide" id="of-msg"></div></div>`,
      footer: `<button class="btn ghost" type="button" data-x2>Anuluj</button><button class="btn primary" type="button" id="of-save">${ic("check", 15)} Zapisz</button>` });
    let lines = p.lines.map(l => Object.assign({}, l));
    const readLines = () => { lines = $$("[data-line]", m.el).map(r => { const i = r.dataset.line; return { productId: gv(m, "ol-p" + i), name: gv(m, "ol-n" + i), qty: gv(m, "ol-q" + i), unit: gv(m, "ol-u" + i), price: gv(m, "ol-c" + i), vat: gv(m, "ol-v" + i) }; }); return lines; };
    const recalc = () => {
      const L = readLines().map(l => ({ qty: R.NumParse.value(l.qty, 0), price: R.NumParse.value(l.price, 0), vat: l.vat }));
      L.forEach((l, i) => { const c = $("#ol-w" + $$("[data-line]", m.el)[i].dataset.line, m.el); if (c) c.textContent = money(l.qty * l.price); });
      const tt = O.totals({ lines: L });
      $("#of-sum", m.el).textContent = `Netto ${money(tt.net)} · VAT ${money(tt.vat)} · Brutto ${money(tt.gross)} ${cur()}`;
    };
    const drawLines = () => { $("#of-lines", m.el).innerHTML = lines.map(lineRow).join(""); bindLines(); recalc(); };
    const bindLines = () => {
      $$("#of-lines input, #of-lines select", m.el).forEach(x => { x.oninput = recalc; x.onchange = recalc; });
      $$("[data-lp]", m.el).forEach(s => s.onchange = () => { const i = s.closest("[data-line]").dataset.line, pr = R.byId(ST().products, s.value); if (pr) { const n = $("#ol-n" + i, m.el); if (!n.value) n.value = pr.name; const u = $("#ol-u" + i, m.el); if ([...u.options].some(o => o.value === pr.unit)) u.value = pr.unit; } recalc(); });
      $$("[data-ldel]", m.el).forEach(b => b.onclick = () => { readLines(); lines.splice(Number(b.dataset.ldel), 1); if (!lines.length) lines.push({}); drawLines(); });
    };
    bindLines(); recalc();
    $("#of-addline", m.el).onclick = () => { readLines(); lines.push({ vat: lines.length ? lines[lines.length - 1].vat : "23", unit: "szt." }); drawLines(); };
    const sects = () => { const k = isNew ? gv(m, "of-kind") : p.kind; $$(".or-sect", m.el).forEach(x => x.classList.toggle("hidden", x.dataset.for !== k)); };
    sects(); const kd = $("#of-kind", m.el); if (kd) kd.addEventListener("change", () => { sects(); $("#of-layout", m.el).value = kd.value === "ZLC" ? "zlecenie" : "zamowienie"; });
    $("#of-partner", m.el).onchange = e => $("#of-newbox", m.el).classList.toggle("hidden", e.target.value !== "__new");
    const tpl = $("#of-tpl", m.el);
    if (tpl) tpl.onchange = () => { const x = O.templateOf(ST(), tpl.value); if (!x) return; $("#of-kind", m.el).value = x.kind; $("#of-title", m.el).value = x.title || ""; $("#of-intro", m.el).value = x.intro || ""; $("#of-cond", m.el).value = x.conditions || ""; $("#of-pd", m.el).value = x.payDays ?? 14; $("#of-layout", m.el).value = x.layout || (x.kind === "ZLC" ? "zlecenie" : "zamowienie"); $("#of-pb", m.el).value = x.payBasis || "";
      for (const [id, k] of [["of-subject", "subject"], ["of-tol", "tolerance"], ["of-measure", "measure"], ["of-short", "shortDesc"], ["of-cargo", "cargo"]]) $("#" + id, m.el).value = x[k] || ""; sects(); if (x.lines.length && !readLines().some(l => l.name || l.qty)) { lines = x.lines.map(l => Object.assign({}, l)); drawLines(); } };
    $("[data-x2]", m.el).onclick = m.close;
    $("#of-save", m.el).onclick = async () => {
      const pid = gv(m, "of-partner");
      const args = { id: o ? o.id : undefined, kind: isNew ? gv(m, "of-kind") : undefined, templateId: isNew ? gv(m, "of-tpl") : undefined, date: gv(m, "of-date"), whId: gv(m, "of-wh"), title: gv(m, "of-title"), reference: gv(m, "of-ref"), intro: gv(m, "of-intro"),
        lines: readLines(), deliveryFrom: gv(m, "of-df"), deliveryTo: gv(m, "of-dt"), deliveryPlace: gv(m, "of-place"), transport: gv(m, "of-tr"), payMethod: gv(m, "of-pm"), payDays: gv(m, "of-pd"),
        conditions: gv(m, "of-cond"), notes: gv(m, "of-notes"), layout: gv(m, "of-layout"), payBasis: gv(m, "of-pb"),
        subject: gv(m, "of-subject"), validTo: gv(m, "of-valid"), tolerance: gv(m, "of-tol"), measure: gv(m, "of-measure"), shortDesc: gv(m, "of-short"), fullDesc: gv(m, "of-full"), cargo: gv(m, "of-cargo"),
        routeFrom: gv(m, "of-rfrom"), routeTo: gv(m, "of-rto"), loadingTerms: gv(m, "of-load"), partyContact: gv(m, "of-pcont"), signer: gv(m, "of-signer"), signerTitle: gv(m, "of-stitle"), contact: gv(m, "of-contact"), place: gv(m, "of-cityp"), reason: gv(m, "of-reason"),
        origin: preset && preset.origin };
      if (pid && pid !== "__new") args.partnerId = pid;
      else { args.partnerId = ""; args.party = { name: gv(m, "of-pn"), nip: gv(m, "of-pnip"), address: gv(m, "of-paddr"), city: gv(m, "of-pcity"), phone: gv(m, "of-pphone"), email: gv(m, "of-pmail") }; args.saveParty = !!gv(m, "of-psave"); }
      const res = await Store.exec("order.save", args, SRC);
      if (!res.ok) { const g = $("#of-msg", m.el); g.className = "msg err wide"; g.textContent = errText(res); return; }
      Toast.ok(o ? "Zapisano zmiany" : P("Utworzono {no}", { no: res.order.no })); m.close(); App.render(); orderCard(res.order.id);
    };
  }

  /* ------------------------------------------------------------------ */
  /* Karta dokumentu                                                     */
  /* ------------------------------------------------------------------ */
  function orderCard(id) {
    const S = ST(), o = R.byId(S.orders || [], id);
    if (!o) return;
    const rz = O.realization(S, o), ed = canEdit(), next = (O.FLOW[o.status] || []).filter(s => !["PARTIAL", "DONE"].includes(s) || !rz.lines.some(l => l.pct !== null));
    const STEP = { ISSUED: "Wystaw (nadaj ważność)", SENT: "Oznacz jako wysłane", CONFIRMED: "Potwierdzone przez kontrahenta", PARTIAL: "W realizacji", DONE: "Zrealizowane" };
    const m = Modal.open({ title: `${O.TITLES[o.kind]} ${o.no}`, sub: `${badge(o)} ${esc(O.party(S, o).name)} · brutto ${money(o.gross)} ${esc(cur())}${o.version > 1 ? ` · wersja ${o.version}` : ""}`, xwide: true, id: "or-card",
      body: `<div class="or-preview"><iframe id="or-frame" title="Podgląd wydruku" sandbox="allow-same-origin"></iframe></div>
        ${rz.ops.length || ["ISSUED", "SENT", "CONFIRMED", "PARTIAL", "DONE"].includes(o.status) ? `<h4 class="or-h">Realizacja (dokumenty zakupu)</h4>
        <div class="tbl-wrap"><table class="tbl"><thead><tr><th>Pozycja</th><th class="r">Zamówiono</th><th class="r">Dostarczono</th><th class="r">%</th></tr></thead><tbody>${rz.lines.map(l => `<tr><td>${esc(l.name)}</td><td class="r">${fq(l.ordered)}</td><td class="r">${l.done === null ? "—" : fq(l.done)}</td><td class="r">${l.pct === null ? "<small>pozycja bez produktu</small>" : l.pct + " %"}</td></tr>`).join("")}</tbody></table></div>
        <p>${rz.ops.map(op => `<span class="badge">${esc(op.no)} · ${esc(dpl(op.date))}${ed ? ` <a href="#" data-unl="${esc(op.id)}" title="Odłącz">×</a>` : ""}</span>`).join(" ") || `<small class="muted">Brak powiązanych dokumentów zakupu</small>`}</p>` : ""}
        <h4 class="or-h">Historia</h4><div class="tbl-wrap"><table class="tbl"><tbody>${(o.history || []).slice().reverse().map(h => `<tr><td class="nowrap">${dtpl(h.at)}</td><td>${esc(h.by)}</td><td>${esc(h.action)}</td></tr>`).join("")}</tbody></table></div>
        ${o.cancel ? `<div class="info-line err mt4">${ic("ban", 15)}<span>Anulowane: ${esc(o.cancel.reason)} (${esc(o.cancel.by)}, ${dtpl(o.cancel.at)})</span></div>` : ""}`,
      footer: `<div class="or-acts"><button class="btn primary" type="button" id="oc-print">${ic("print", 15)} Drukuj na papierze firmowym</button><button class="btn" type="button" id="oc-pdf">${ic("pdf", 15)} PDF</button>
        ${ed && O.EDITABLE.includes(o.status) ? `<button class="btn" type="button" id="oc-edit">${ic("edit", 15)} Edytuj</button>` : ""}
        ${ed ? next.map(s => `<button class="btn" type="button" data-st="${s}">${esc(STEP[s] || O.STATUS[s])}</button>`).join("") : ""}
        ${ed && !["DRAFT", "CANCELLED"].includes(o.status) ? `<button class="btn" type="button" id="oc-link">${ic("swap", 15)} Dokument zakupu</button>` : ""}
        ${ed ? `<button class="btn" type="button" id="oc-copy">Kopiuj</button>` : ""}
        ${ed && o.status === "DRAFT" ? `<button class="btn danger" type="button" id="oc-del">${ic("trash", 15)} Usuń szkic</button>` : ed && o.status !== "CANCELLED" ? `<button class="btn danger" type="button" id="oc-cancel">Anuluj</button>` : ""}</div>` });
    const fr = $("#or-frame", m.el); fr.srcdoc = docHtml(o);
    const reopen = () => { m.close(); orderCard(id); };
    const on = (s, fn) => { const el = $(s, m.el); if (el) el.onclick = fn; };
    on("#oc-print", () => printHtml(docHtml(o), `${O.TITLES[o.kind]} ${o.no}`));
    on("#oc-pdf", () => pdf(o));
    on("#oc-edit", () => { m.close(); orderDialog(o); });
    on("#oc-copy", async () => { const res = await Store.exec("order.from", { from: { kind: "copy", id: o.id } }, SRC); if (!res.ok) return Toast.err("Nie zapisano", errText(res)); Toast.ok(P("Utworzono kopię {no}", { no: res.order.no })); m.close(); App.render(); orderCard(res.order.id); });
    on("#oc-del", async () => { const r = await Modal.confirm({ title: "Usunąć szkic?", text: "Wpis zostanie w dzienniku zmian.", ok: "Usuń", danger: true }); if (r.ok && (await Store.exec("order.status", { id: o.id, status: "DELETE" }, SRC)).ok) { m.close(); App.render(); } });
    on("#oc-cancel", async () => { const r = await Modal.confirm({ title: P("Anulowanie {no}", { no: o.no }), text: "Dokument zostanie oznaczony jako anulowany (numer nie wraca do puli).", ok: "Anuluj dokument", danger: true, input: { label: "Powód", required: true } }); if (!r.ok) return; const res = await Store.exec("order.status", { id: o.id, status: "CANCELLED", reason: r.value }, SRC); if (!res.ok) return Toast.err("Nie zapisano", errText(res)); App.render(); reopen(); });
    $$("[data-st]", m.el).forEach(b => b.onclick = async () => {
      const s = b.dataset.st; let extra = {};
      if (s === "SENT") { const r = await Modal.confirm({ title: "Wysłano do kontrahenta", text: "Gdzie / jak wysłano dokument?", ok: "Zapisz", input: { label: "Np. e-mail biuro@… albo „osobiście”", required: false } }); if (!r.ok) return; extra = { to: r.value }; }
      if (s === "CONFIRMED") { const r = await Modal.confirm({ title: "Potwierdzenie kontrahenta", text: "Opcjonalnie: kto i jak potwierdził.", ok: "Zapisz", input: { label: "Uwagi", required: false } }); if (!r.ok) return; extra = { note: r.value }; }
      const res = await Store.exec("order.status", Object.assign({ id: o.id, status: s }, extra), SRC);
      if (!res.ok) return Toast.err("Nie zapisano", errText(res));
      Toast.ok(O.STATUS[s]); App.render(); reopen();
    });
    $$("[data-unl]", m.el).forEach(a => a.onclick = async e => { e.preventDefault(); const res = await Store.exec("order.link", { id: o.id, opId: a.dataset.unl, remove: true }, SRC); if (!res.ok) return Toast.err("Nie zapisano", errText(res)); App.render(); reopen(); });
    on("#oc-link", () => {
      const used = new Set((ST().orders || []).filter(x => x.status !== "CANCELLED").flatMap(x => x.opIds || []));
      const ops = ST().operations.filter(op => op.type === "ZAKUP" && op.status !== "CANCELLED" && !used.has(op.id) && (!o.whId || op.whId === o.whId)).sort((a, b) => (a.input.purchase.supplierId === o.partnerId ? 0 : 1) - (b.input.purchase.supplierId === o.partnerId ? 0 : 1) || (a.date < b.date ? 1 : -1)).slice(0, 200);
      const m2 = Modal.open({ title: "Realizacja — dokument zakupu", sub: "Dokumenty tego dostawcy na początku listy.", wide: true,
        body: fld("ol-op", "Dokument zakupu", sel("ol-op", ops.length ? ops.map(op => { const pu = op.input.purchase || {}, pr = R.byId(ST().products, pu.productId); return [op.id, `${op.no} · ${dpl(op.date)} · ${(R.byId(ST().partners, pu.supplierId) || {}).name || pu.supplierName || ""} · ${pr ? pr.name : ""} ${pu.qty || ""} ${pu.unit || ""}`]; }) : [["", "Brak dokumentów zakupu do powiązania"]])),
        footer: `<button class="btn primary" type="button" id="ol-ok">Powiąż</button>` });
      $("#ol-ok", m2.el).onclick = async () => { const res = await Store.exec("order.link", { id: o.id, opId: gv(m2, "ol-op") }, SRC); if (!res.ok) return Toast.err("Nie zapisano", errText(res)); Toast.ok("Zapisano realizację", res.realization.pct !== null ? `${res.realization.pct} %` : ""); m2.close(); App.render(); reopen(); };
    });
  }

  /* ------------------------------------------------------------------ */
  /* Szkic z dokumentu zakupu / planu dnia                               */
  /* ------------------------------------------------------------------ */
  async function fromSource(source, extra) {
    const res = await Store.exec("order.from", Object.assign({ from: source }, extra || {}), SRC);
    if (!res.ok) return Toast.err("Nie utworzono", errText(res));
    if (res.needsPartner) { Toast.info("Uzupełnij kontrahenta", "Plan zakupów nie wskazuje dostawcy."); return orderDialog(null, Object.assign({}, res.draft, { partnerId: "" })); }
    Toast.ok(P("Utworzono {no}", { no: res.order.no })); App.render(); orderCard(res.order.id);
  }
  function sourceDialog() {
    const S = ST(), my = new Set(App.myWarehouses().map(w => w.id));
    const ops = S.operations.filter(op => op.type === "ZAKUP" && op.status !== "CANCELLED" && my.has(op.whId)).sort((a, b) => a.date < b.date ? 1 : -1).slice(0, 100);
    const plans = (S.plans || []).filter(p => my.has(p.whId) && p.date >= Dates.addDays(App.today(), -7)).sort((a, b) => a.date < b.date ? -1 : 1).slice(0, 60);
    const m = Modal.open({ title: "Zamówienie na podstawie…", sub: "Dane przepisane z dokumentu — bez ponownego wpisywania.", wide: true,
      body: `${fld("sr-op", "Dokument zakupu (powtórzenie dostawy)", sel("sr-op", [["", "—"]].concat(ops.map(op => { const pu = op.input.purchase || {}; return [op.id, `${op.no} · ${dpl(op.date)} · ${(R.byId(S.partners, pu.supplierId) || {}).name || pu.supplierName || ""} · ${pu.qty || ""} ${pu.unit || ""}`]; }))))}
        <button class="btn primary" type="button" id="sr-op-ok">Utwórz z dokumentu zakupu</button>
        <hr class="or-hr">${fld("sr-pl", "Plan zakupów dnia", sel("sr-pl", [["", "—"]].concat(plans.map(p => [p.id, `${dpl(p.date)} · ${App.whName(p.whId)} · ${fq(p.planMP)} MP${p.note ? " · " + p.note : ""}`]))))}
        ${fld("sr-pr", "Produkt", sel("sr-pr", S.products.filter(p => p.active !== false).map(p => [p.id, p.name]), "pr_zr_lesna"))}
        ${fld("sr-pa", "Dostawca", sel("sr-pa", partnerOpts("ZAM").filter(x => x[0] !== "__new")))}
        <button class="btn primary" type="button" id="sr-pl-ok">Utwórz z planu</button>` });
    $("#sr-op-ok", m.el).onclick = () => { const v = gv(m, "sr-op"); if (!v) return Toast.warn("Wybierz dokument"); m.close(); fromSource({ kind: "op", id: v }); };
    $("#sr-pl-ok", m.el).onclick = () => { const v = gv(m, "sr-pl"); if (!v) return Toast.warn("Wybierz plan"); m.close(); fromSource({ kind: "plan", id: v }, { productId: gv(m, "sr-pr"), partnerId: gv(m, "sr-pa") }); };
  }

  /* ------------------------------------------------------------------ */
  /* Szablony i papier firmowy                                           */
  /* ------------------------------------------------------------------ */
  function templatesDialog() {
    const list = O.templates(ST());
    const m = Modal.open({ title: "Szablony zamówień i zleceń", sub: "Wbudowane można skopiować i zmienić jako własne. Własne szablony widzą wszyscy wystawiający.", xwide: true,
      body: `<div class="tbl-wrap"><table class="tbl" id="or-tpls"><thead><tr><th>Nazwa</th><th>Rodzaj</th><th>Tytuł</th><th>Pozycje</th><th></th></tr></thead><tbody>${list.map(x => `<tr><td>${esc(x.name)}${x.builtin ? ` <small class="muted">(wbudowany)</small>` : ""}</td><td>${esc(O.KINDS[x.kind])}</td><td>${esc(x.title || "")}</td><td>${esc(x.lines.map(l => l.name).join(", "))}</td>
        <td class="r nowrap"><button class="btn sm" type="button" data-tuse="${esc(x.id)}">Użyj</button> <button class="btn sm ghost" type="button" data-tedit="${esc(x.id)}">${x.builtin ? "Kopiuj" : "Edytuj"}</button>${x.builtin ? "" : ` <button class="btn sm ghost" type="button" data-tdel="${esc(x.id)}">${ic("trash", 14)}</button>`}</td></tr>`).join("")}</tbody></table></div>`,
      footer: `<button class="btn primary" type="button" id="tp-new">${ic("plus", 15)} Nowy szablon</button>` });
    $$("[data-tuse]", m.el).forEach(b => b.onclick = () => { m.close(); orderDialog(null, { templateId: b.dataset.tuse }); });
    $$("[data-tedit]", m.el).forEach(b => b.onclick = () => { const x = O.templateOf(ST(), b.dataset.tedit); m.close(); templateDialog(x.builtin ? Object.assign({}, x, { id: "", name: x.name + " (kopia)" }) : x); });
    $$("[data-tdel]", m.el).forEach(b => b.onclick = async () => { const r = await Modal.confirm({ title: "Usunąć szablon?", text: "Dokumenty wystawione z szablonu zostają bez zmian.", ok: "Usuń", danger: true }); if (r.ok && (await Store.exec("order.template", { id: b.dataset.tdel, remove: true }, SRC)).ok) { m.close(); templatesDialog(); } });
    $("#tp-new", m.el).onclick = () => { m.close(); templateDialog(null); };
  }
  function templateDialog(x) {
    const p = x || { kind: "ZLC", lines: [{}] };
    const m = Modal.open({ title: x && x.id ? P("Szablon: {n}", { n: x.name }) : "Nowy szablon", wide: true,
      body: `<div class="or-grid">${fld("tp-kind", "Rodzaj", sel("tp-kind", Object.entries(O.KINDS), p.kind))}${fld("tp-name", "Nazwa szablonu", inp("tp-name", p.name))}${fld("tp-title", "Tytuł dokumentu", inp("tp-title", p.title))}${fld("tp-pd", "Termin płatności (dni)", inp("tp-pd", p.payDays ?? 14))}${fld("tp-pb", "Termin liczony", sel("tp-pb", Object.entries(O.PAY_BASIS).map(([k, v]) => [k, v || "—"]), p.payBasis || ""))}${fld("tp-layout", "Układ wydruku", sel("tp-layout", Object.entries(O.LAYOUTS), p.layout || (p.kind === "ZLC" ? "zlecenie" : "zamowienie")))}
        ${fld("tp-subject", "Przedmiot zamówienia", inp("tp-subject", p.subject))}${fld("tp-tol", "Tolerancja ilości", inp("tp-tol", p.tolerance))}${fld("tp-cargo", "Rodzaj przewożonego towaru (zlecenie)", inp("tp-cargo", p.cargo))}</div>
        ${fld("tp-measure", "Surowiec i pomiar (zamówienie)", area("tp-measure", p.measure, 2))}${fld("tp-short", "Krótki opis usługi (zlecenie)", area("tp-short", p.shortDesc, 2))}
        ${fld("tp-intro", "Wstęp", area("tp-intro", p.intro, 2))}${fld("tp-cond", "Warunki / Uwagi (każdy punkt w osobnym wierszu)", area("tp-cond", p.conditions, 5))}
        ${fld("tp-lines", "Pozycje domyślne (każda w osobnym wierszu: nazwa; jednostka; VAT)", area("tp-lines", (p.lines || []).filter(l => l.name).map(l => [l.name, l.unit, l.vat].join("; ")).join("\n"), 4, 'placeholder="Transport drewna; kurs; 23"'))}<div class="msg hidden" id="tp-msg"></div>`,
      footer: `<button class="btn primary" type="button" id="tp-ok">Zapisz szablon</button>` });
    $("#tp-ok", m.el).onclick = async () => {
      const lines = String(gv(m, "tp-lines") || "").split("\n").map(r => r.split(";").map(s => s.trim())).filter(r => r[0]).map(([name, unit, vat]) => ({ name, unit: unit || "szt.", vat: String(vat || "23").replace("%", "") }));
      const res = await Store.exec("order.template", { id: x && x.id || undefined, kind: gv(m, "tp-kind"), name: gv(m, "tp-name"), title: gv(m, "tp-title"), payDays: gv(m, "tp-pd"), intro: gv(m, "tp-intro"), conditions: gv(m, "tp-cond"), lines,
        payBasis: gv(m, "tp-pb"), layout: gv(m, "tp-layout"), subject: gv(m, "tp-subject"), tolerance: gv(m, "tp-tol"), cargo: gv(m, "tp-cargo"), measure: gv(m, "tp-measure"), shortDesc: gv(m, "tp-short") }, SRC);
      if (!res.ok) { const g = $("#tp-msg", m.el); g.className = "msg err"; g.textContent = errText(res); return; }
      Toast.ok("Zapisano szablon"); m.close(); templatesDialog();
    };
  }
  function letterheadDialog() {
    const L = lh(), adm = App.can("settings.edit"), ro = adm ? "" : "disabled";
    let logo = L.logo || "", banner = L.banner || "";
    const F = (id, lab, k, attrs) => fld(id, lab, inp(id, L[k], (attrs || "") + " " + ro));
    const m = Modal.open({ title: "Papier firmowy", sub: adm ? "Nagłówek i stopka drukowane na każdej stronie zamówień, zleceń, dokumentów WZ / PZ i pustych formularzy. Wartości domyślne pochodzą z szablonu papieru firmowego spółki." : "Papier firmowy zmienia administrator.", xwide: true, id: "or-lh",
      body: `<div class="or-lhgrid"><div><div class="or-grid">${F("lh-co", "Nazwa firmy", "company")}${F("lh-addr", "Adres siedziby (ulica)", "address")}${F("lh-post", "Kod pocztowy", "postcode")}${F("lh-city", "Miejscowość", "city")}${F("lh-corr", "Adres do korespondencji", "corrAddress")}${F("lh-nip", "NIP", "nip")}${F("lh-regon", "REGON", "regon")}${F("lh-krs", "KRS", "krs")}${F("lh-court", "Sąd rejestrowy", "court")}
        ${F("lh-cap", "Kapitał zakładowy", "capital")}${F("lh-bank", "Bank", "bank")}${F("lh-acc", "Numer rachunku", "account")}${F("lh-phone", "Telefon", "phone")}${F("lh-mail", "E-mail", "email", 'type="email"')}${F("lh-www", "Strona www", "www")}
        ${F("lh-signer", "Osoba podpisująca (domyślnie)", "signer")}${F("lh-stitle", "Stanowisko", "signerTitle")}${fld("lh-color", "Kolor firmowy", `<input type="color" class="ctrl" id="lh-color" value="${esc(L.color || "#0a1a21")}" ${ro}>`)}</div>
        ${fld("lh-foot", "Stopka (np. sąd rejestrowy, dodatkowe informacje)", area("lh-foot", L.footer, 2, ro))}
        ${adm ? fld("lh-banner", "Nagłówek — obraz na całą szerokość strony (PNG / JPG, do 800 kB; zalecane 1550 × 206 px)", `<input type="file" id="lh-banner" accept="image/png,image/jpeg,image/webp"> <button class="btn sm ghost" type="button" id="lh-nobanner">Bez nagłówka obrazkowego</button>`) : ""}
        ${adm ? fld("lh-logo", "Logo — używane, gdy brak obrazu nagłówka (PNG / JPG / WEBP, do 400 kB)", `<input type="file" id="lh-logo" accept="image/png,image/jpeg,image/webp"> <button class="btn sm ghost" type="button" id="lh-nologo">Usuń logo</button>`) : ""}<div class="msg hidden" id="lh-msg"></div></div>
        <div class="or-preview sm"><iframe id="lh-frame" title="Podgląd papieru firmowego" sandbox="allow-same-origin"></iframe></div></div>`,
      footer: adm ? `<button class="btn primary" type="button" id="lh-save">Zapisz</button>` : "" });
    const collect = () => ({ company: gv(m, "lh-co"), address: gv(m, "lh-addr"), postcode: gv(m, "lh-post"), city: gv(m, "lh-city"), corrAddress: gv(m, "lh-corr"), court: gv(m, "lh-court"), banner, nip: gv(m, "lh-nip"), regon: gv(m, "lh-regon"), krs: gv(m, "lh-krs"), capital: gv(m, "lh-cap"), bank: gv(m, "lh-bank"), account: gv(m, "lh-acc"),
      phone: gv(m, "lh-phone"), email: gv(m, "lh-mail"), www: gv(m, "lh-www"), signer: gv(m, "lh-signer"), signerTitle: gv(m, "lh-stitle"), color: gv(m, "lh-color"), footer: gv(m, "lh-foot"), logo });
    const preview = () => { const c = collect(); $("#lh-frame", m.el).srcdoc = page(c, `<p style="color:#888;margin-top:40px;text-align:center">Treść dokumentu</p>`, "Papier firmowy"); };
    preview();
    $$("input,textarea", m.el).forEach(x => { if (x.type !== "file") x.addEventListener("input", preview); });
    const lf = $("#lh-logo", m.el);
    if (lf) lf.onchange = () => { const f = lf.files[0]; if (!f) return; if (f.size > 400 * 1024) return Toast.warn("Logo jest za duże", "Najwięcej 400 kB — zmniejsz plik."); const r = new FileReader(); r.onload = () => { logo = String(r.result); preview(); }; r.readAsDataURL(f); };
    const nl = $("#lh-nologo", m.el); if (nl) nl.onclick = () => { logo = ""; preview(); };
    const bf = $("#lh-banner", m.el);
    if (bf) bf.onchange = () => { const f = bf.files[0]; if (!f) return; if (f.size > 800 * 1024) return Toast.warn("Obraz nagłówka jest za duży", "Najwięcej 800 kB — zmniejsz plik."); const r = new FileReader(); r.onload = () => { banner = String(r.result); preview(); }; r.readAsDataURL(f); };
    const nb = $("#lh-nobanner", m.el); if (nb) nb.onclick = () => { banner = ""; preview(); };
    const sv = $("#lh-save", m.el);
    if (sv) sv.onclick = async () => { const res = await Store.exec("letterhead.save", collect(), SRC); if (!res.ok) { const g = $("#lh-msg", m.el); g.className = "msg err"; g.textContent = errText(res); return; } Toast.ok("Zapisano papier firmowy"); m.close(); App.render(); };
  }

  /* ------------------------------------------------------------------ */
  /* Ekran                                                               */
  /* ------------------------------------------------------------------ */
  function filtered() {
    const f = T(), q = f.q.trim().toLowerCase(), S = ST();
    return (S.orders || []).filter(o => (!f.kind || o.kind === f.kind) && (!f.status || o.status === f.status) && (!f.wh || o.whId === f.wh) && (!f.from || o.date >= f.from) && (!f.to || o.date <= f.to)
      && (!q || [o.no, o.title, O.party(S, o).name, o.reference, (o.lines || []).map(l => l.name).join(" ")].join(" ").toLowerCase().includes(q))).sort((a, b) => a.date < b.date ? 1 : a.date > b.date ? -1 : a.no < b.no ? 1 : -1);
  }
  Views.zamowienia = {
    html() {
      const f = T(), list = filtered(), S = ST(), ed = canEdit();
      const sum = list.filter(o => o.status !== "CANCELLED").reduce((s, o) => s + (o.gross || 0), 0);
      const open = (S.orders || []).filter(o => ["ISSUED", "SENT", "CONFIRMED", "PARTIAL"].includes(o.status)).length;
      return `<div class="page-head"><div class="titles"><h2>Generator dokumentów</h2><p>Zamówienia, zlecenia oraz dokumenty WZ i PZ na papierze firmowym — wydruk A4, PDF, statusy i realizacja z dokumentów zakupu.</p></div>
          <div class="actions">${ed ? `<button class="btn primary" type="button" id="or-new">${ic("plus", 15)} Nowe zamówienie / zlecenie</button><button class="btn" type="button" id="or-src">${ic("swap", 15)} Z dokumentu / planu</button><button class="btn" type="button" id="or-tpl">${ic("list", 15)} Szablony</button>` : ""}
          <button class="btn" type="button" id="or-wzpz">${ic("receipt", 15)} Dokument WZ / PZ</button><button class="btn" type="button" id="or-lh">${ic("file", 15)} Papier firmowy</button></div></div>
        ${!lh().company ? `<div class="info-line warn">${ic("alert", 15)}<span>Papier firmowy nie jest uzupełniony — ${App.can("settings.edit") ? "kliknij „Papier firmowy” i wpisz dane firmy oraz logo." : "poproś administratora o uzupełnienie danych firmy."}</span></div>` : ""}
        <div class="kpis or-kpis mt4"><div class="kpi"><div class="k-t">Dokumentów (filtr)</div><div class="k-v">${list.length}</div></div><div class="kpi"><div class="k-t">Otwarte (wystawione, w realizacji)</div><div class="k-v">${open}</div></div><div class="kpi"><div class="k-t">Wartość brutto (filtr, bez anulowanych)</div><div class="k-v">${money(sum)} <u>${esc(cur())}</u></div></div></div>
        <div class="card mt4"><div class="toolbar"><div class="field"><label for="or-q">Szukaj</label><input class="ctrl" id="or-q" value="${esc(f.q)}" placeholder="numer, kontrahent, pozycja…"></div>
          ${fld("or-k", "Rodzaj", sel("or-k", [["", "wszystkie"]].concat(Object.entries(O.KINDS)), f.kind))}${fld("or-s", "Status", sel("or-s", [["", "wszystkie"]].concat(Object.entries(O.STATUS)), f.status))}
          ${fld("or-w", "Magazyn", sel("or-w", [["", "wszystkie"]].concat(App.myWarehouses().map(w => [w.id, w.name])), f.wh))}${fld("or-f", "Od", inp("or-f", f.from, 'type="date"'))}${fld("or-t", "Do", inp("or-t", f.to, 'type="date"'))}
          <div class="or-row"><button class="btn sm" type="button" id="or-blank-zam">${ic("print", 14)} Pusty formularz zamówienia</button><button class="btn sm" type="button" id="or-blank-zlc">${ic("print", 14)} Pusty formularz zlecenia</button><button class="btn sm" type="button" id="or-paper">${ic("print", 14)} Czysty papier firmowy</button><button class="btn sm" type="button" id="or-xlsx">${ic("dl", 14)} Excel</button></div></div>
          <div class="tbl-wrap"><table class="tbl" id="or-table"><thead><tr><th>Numer</th><th>Data</th><th>Rodzaj</th><th>Kontrahent</th><th>Pozycje</th><th>Magazyn</th><th class="r">Brutto ${esc(cur())}</th><th>Realizacja</th><th>Status</th></tr></thead><tbody>
          ${list.map(o => { const rz = O.realization(S, o); return `<tr class="or-click" data-or="${esc(o.id)}"><td class="mono nowrap">${esc(o.no)}${o.version > 1 ? ` <small>v${o.version}</small>` : ""}</td><td class="nowrap">${esc(dpl(o.date))}</td><td>${esc(O.KINDS[o.kind])}</td><td>${esc(O.party(S, o).name)}</td><td><small>${esc((o.lines || []).map(l => `${l.name} ${fq(l.qty)} ${l.unit}`).join("; "))}</small></td><td>${esc(App.whName(o.whId) || "")}</td><td class="r">${money(o.gross)}</td><td>${rz.pct === null ? "—" : `<div class="eu-bar or-bar"><span style="width:${Math.min(100, rz.pct)}%"></span></div><small>${rz.pct} %</small>`}</td><td>${badge(o)}</td></tr>`; }).join("") || `<tr><td colspan="9" class="muted">Brak dokumentów</td></tr>`}</tbody></table></div></div>`;
    },
    bind(page) {
      const f = T(), S = ST();
      const on = (s, fn) => { const el = $(s, page); if (el) el.onclick = fn; };
      on("#or-new", () => orderDialog(null, {})); on("#or-src", sourceDialog); on("#or-tpl", templatesDialog); on("#or-lh", letterheadDialog); on("#or-wzpz", wzpzDialog);
      on("#or-blank-zam", () => printHtml(docHtml(null, "ZAM"), "Zamówienie — formularz")); on("#or-blank-zlc", () => printHtml(docHtml(null, "ZLC"), "Zlecenie — formularz")); on("#or-paper", () => printHtml(paperHtml(), "Papier firmowy"));
      on("#or-xlsx", () => { const list = filtered(); UI.xlsxTable(`zamowienia_${App.today()}`, "Zamówienia i zlecenia", ["Numer", "Data", "Rodzaj", "Kontrahent", "NIP", "Pozycje", "Magazyn", "Netto", "Brutto", "Status", "Realizacja %", "Wystawił"],
        list.map(o => { const p = O.party(S, o), rz = O.realization(S, o); return [o.no, o.date, O.KINDS[o.kind], p.name, p.nip, (o.lines || []).map(l => `${l.name} ${l.qty} ${l.unit}`).join("; "), App.whName(o.whId) || "", o.net, o.gross, O.STATUS[o.status], rz.pct === null ? "" : rz.pct, o.createdBy]; }), [f.from, f.to].filter(Boolean).join(" – ")); });
      const q = $("#or-q", page); q.oninput = () => { f.q = q.value; clearTimeout(f._t); f._t = setTimeout(() => { App.render(); const x = $("#or-q"); if (x) { x.focus(); x.setSelectionRange(x.value.length, x.value.length); } }, 250); };
      [["or-k", "kind"], ["or-s", "status"], ["or-w", "wh"], ["or-f", "from"], ["or-t", "to"]].forEach(([id, k]) => { $("#" + id, page).onchange = e => { f[k] = e.target.value; App.render(); }; });
      $$("[data-or]", page).forEach(r => r.onclick = () => orderCard(r.dataset.or));
    }
  };
  UI.Orders = { docHtml, paperHtml, wzpzHtml, erpDocs, page, printHtml, letterhead: lh, orderCard, orderDialog };
})(typeof globalThis !== "undefined" ? globalThis : this);
