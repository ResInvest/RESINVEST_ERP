/* =========================================================================
   ResInvest ERP — skany dokumentów i zdjęcia operacji (przeglądarka)
   * Rodzaje: PZ, WZ, MM, kwit wywozowy, zdjęcie tonażu z wagi, zdjęcie zrębki, inny dokument.
   * Serwer: plik wysyłany na /api/scans (zapis w C:\ProgramData\ResInvestERP\skany\SKANY <MIESIĄC> <ROK>\,
     kopia w backups\skany i w folderze firmy). Tryb lokalny: plik w bazie przeglądarki (IndexedDB, „riw-scans”),
     ta sama ścieżka „SKANY <MIESIĄC> <ROK>/…” — kopia skanów jako ZIP z tymi folderami (Administracja).
   * Duże zdjęcia (telefon) są zmniejszane przed wysłaniem do 2560 px (JPEG 86%) — szybkie wysyłanie, czytelne liczby z wagi.
     PDF i HEIC wysyłane bez zmian. Typ pliku sprawdzany po zawartości (sygnaturze), nie po nazwie.
   ========================================================================= */
(function (root) {
  "use strict";
  const UI = root.RIWUI;
  const { R, t, N_, esc, $, $$, ic, Toast, Modal, Store, ServerBackend, App } = UI;
  const th = s => esc(t(s));
  const MAX_SIDE = 2560, JPEG_Q = 0.86, SHRINK_FROM = 1.5 * 1024 * 1024;

  /* ---------------- magazyn plików trybu lokalnego (IndexedDB) ---------------- */
  const LocalFiles = {
    _db: null,
    open() {
      if (this._db) return Promise.resolve(this._db);
      return new Promise((resolve, reject) => {
        if (!root.indexedDB) return reject(new Error(t("Przeglądarka nie obsługuje zapisu plików (IndexedDB)")));
        const rq = indexedDB.open(root.RIW_CONFIG && root.RIW_CONFIG.storageNs ? (root.RIW_CONFIG.storageNs === "riw.demo315" ? "riw-demo-scans" : root.RIW_CONFIG.storageNs.replace(/[^a-z0-9]+/gi, "-") + "-scans") : "riw-scans", 1);
        rq.onupgradeneeded = () => { const db = rq.result; if (!db.objectStoreNames.contains("files")) db.createObjectStore("files", { keyPath: "id" }); };
        rq.onsuccess = () => { this._db = rq.result; resolve(this._db); };
        rq.onerror = () => reject(rq.error || new Error("IndexedDB"));
      });
    },
    async tx(mode, fn) {
      const db = await this.open();
      return new Promise((resolve, reject) => {
        const tr = db.transaction("files", mode), st = tr.objectStore("files");
        let out; const rq = fn(st); if (rq) rq.onsuccess = () => { out = rq.result; };
        tr.oncomplete = () => resolve(out); tr.onerror = () => reject(tr.error); tr.onabort = () => reject(tr.error || new Error("abort"));
      });
    },
    put(rec) { return this.tx("readwrite", st => st.put(rec)); },
    get(id) { return this.tx("readonly", st => st.get(id)); },
    all() { return this.tx("readonly", st => st.getAll()); }
  };

  /** Zmniejszenie dużego zdjęcia (canvas). PDF / HEIC / małe pliki — bez zmian. */
  async function shrink(file) {
    if (!/^image\/(jpeg|png|webp)$/.test(file.type) || file.size < SHRINK_FROM || typeof createImageBitmap !== "function") return file;
    try {
      const bmp = await createImageBitmap(file);
      const k = Math.min(1, MAX_SIDE / Math.max(bmp.width, bmp.height));
      if (k >= 1 && file.type === "image/jpeg") { bmp.close && bmp.close(); return file; }
      const c = document.createElement("canvas"); c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
      c.getContext("2d").drawImage(bmp, 0, 0, c.width, c.height); bmp.close && bmp.close();
      const blob = await new Promise(res => c.toBlob(res, "image/jpeg", JPEG_Q));
      return blob && blob.size < file.size ? new File([blob], file.name.replace(/\.(png|webp|jpe?g)$/i, "") + ".jpg", { type: "image/jpeg" }) : file;
    } catch (e) { return file; }
  }
  const kb = n => n >= 1048576 ? (n / 1048576).toFixed(1).replace(".", ",") + " MB" : Math.max(1, Math.round(n / 1024)) + " kB";
  const isImg = s => /^image\/(jpeg|png|webp)$/.test(s.type);

  /* ---------------- 1.0.0: skan dokumentu w wersji demonstracyjnej ----------------
     Dane demonstracyjne mają metadane skanów PZ / WZ / MM / kwitów (sc.gen) bez pliku. Program rysuje obraz
     dokumentu z danych operacji (canvas → PNG): nagłówek, strony, pozycje, transport, podpisy i pieczątka.
     Obraz jest oznaczony „DOKUMENT DEMONSTRACYJNY”. Prawdziwe skany (plik z serwera / przeglądarki) — bez zmian. */
  const GenScan = {
    cache: new Map(),
    TITLES: { PZ: "PZ — PRZYJĘCIE ZEWNĘTRZNE", WZ: "WZ — WYDANIE ZEWNĘTRZNE", MM: "MM — PRZESUNIĘCIE MIĘDZYMAGAZYNOWE", KWIT: "KWIT WYWOZOWY DREWNA", WAGA: "KWIT WAGOWY", ZREBKA: "DOKUMENTACJA ZDJĘCIOWA", INNE: "DOKUMENT" },
    hash(str) { let h = 2166136261; for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; },
    /** Dane dokumentu z operacji: numer, strony, pozycje, transport. */
    data(op, sc) {
      const S = Store.state, pr = id => R.byId(S.products, id) || {}, wh = id => R.byId(S.warehouses, id) || {};
      const unitL = u => u === "m3" ? "m³" : (u || "");
      const doc = (op.documents || []).find(d => d.type === sc.kind) || (op.documents || [])[0] || {};
      const T = op.transport || {}, runs = Array.isArray(T.runs) ? T.runs : [];
      const w = wh(op.whId), lines = [];
      let party = "", partyLbl = "", place = "";
      if (sc.kind === "PZ" && op.purchase) {
        const P = op.purchase; partyLbl = "Dostawca"; party = P.supplierName || "";
        lines.push([pr(P.productId).name || "", P.qty, unitL(P.unit), P.weightT, P.price, P.cost]);
        place = [P.lesnictwo && `Leśnictwo ${P.lesnictwo}`, op.production && op.production.ndl && `Nadl. ${op.production.ndl}`].filter(Boolean).join(", ");
      } else if (sc.kind === "WZ" && op.sale) {
        const X = op.sale; partyLbl = "Odbiorca"; party = X.buyerName || "";
        lines.push([pr(X.productId || (op.production && op.production.outProductId)).name || "", X.qty, unitL(X.unit || X.priceUnit), X.weightT, X.price, X.revenue]);
        place = op.place || T.place || "";
      } else if (op.mm) {
        const M = op.mm; partyLbl = "Magazyn docelowy"; party = (wh(M.toWhId).name || M.toWhName || "");
        lines.push([pr(M.productId).name || "", M.qty, unitL(M.unit), M.receipt && M.receipt.weightT != null ? M.receipt.weightT : M.weightT, null, null]);
        place = wh(M.fromWhId).name || "";
      } else if (op.production) {
        const X = op.production; partyLbl = "Nadleśnictwo"; party = X.ndl ? `Nadleśnictwo ${X.ndl}` : (op.purchase && op.purchase.supplierName) || "";
        lines.push([pr(X.rawProductId).name || "Drewno", X.consumeQty, unitL(X.consumeUnit), null, null, null]);
        place = X.lesnictwo ? `Leśnictwo ${X.lesnictwo}` : "";
      }
      return { no: doc.no || op.no, date: op.date, wh: w, party, partyLbl, place, lines, runs, T, kwit: op.production && op.production.kwit, user: op.userName || "", extDoc: op.extDoc || "" };
    },
    /** Rysunek dokumentu (A4, 150 dpi w skali 0,6) — lekki obrót, odcień papieru, podpisy i pieczątka jak na skanie. */
    async render(op, sc) {
      const key = sc.id + ":" + (op.corrections || []).length;
      if (this.cache.has(key)) return this.cache.get(key);
      const D = this.data(op, sc), W = 1000, H = 1414, c = document.createElement("canvas"); c.width = W; c.height = H;
      const g = c.getContext("2d"), h = this.hash(sc.id), rot = (((h % 100) / 100) - 0.5) * 0.018;
      const fmtN = (v, n) => v === null || v === undefined || v === "" ? "" : R.fmtQ(Number(v), n === undefined ? 2 : n);
      g.fillStyle = "#d9d6cf"; g.fillRect(0, 0, W, H);                                   // tło skanera
      g.save(); g.translate(W / 2, H / 2); g.rotate(rot); g.translate(-W / 2, -H / 2);
      const grd = g.createLinearGradient(0, 0, W, H); grd.addColorStop(0, "#fbfaf6"); grd.addColorStop(1, "#f1eee6");
      g.fillStyle = grd; g.fillRect(28, 24, W - 56, H - 48);
      g.fillStyle = "#1d1d1f"; g.textBaseline = "top";
      const txt = (s, x, y, size, bold, color, align) => { g.font = `${bold ? "bold " : ""}${size}px Arial, Helvetica, sans-serif`; g.fillStyle = color || "#1d1d1f"; g.textAlign = align || "left"; g.fillText(String(s == null ? "" : s), x, y); g.textAlign = "left"; };
      const line = (x1, y1, x2, y2, wd) => { g.strokeStyle = "#333"; g.lineWidth = wd || 1; g.beginPath(); g.moveTo(x1, y1); g.lineTo(x2, y2); g.stroke(); };
      // nagłówek
      txt("ResInvest Commodities sp. z o.o.", 70, 70, 22, true);
      txt(D.wh.name || "", 70, 100, 17); txt(D.wh.address || "", 70, 124, 15, false, "#444");
      txt(this.TITLES[sc.kind] || "DOKUMENT", W - 70, 70, 22, true, "#0f3d2e", "right");
      txt(`Nr ${D.no}`, W - 70, 102, 20, true, "#1d1d1f", "right");
      txt(`Data: ${R.Dates.pl(D.date)}`, W - 70, 130, 16, false, "#333", "right");
      line(70, 165, W - 70, 165, 2);
      // strony
      txt(D.partyLbl + ":", 70, 190, 15, true); txt(D.party, 230, 190, 17);
      txt("Magazyn:", 70, 220, 15, true); txt(`${D.wh.name || ""}${D.wh.code ? ` (${D.wh.code})` : ""}`, 230, 220, 17);
      if (D.place) { txt(sc.kind === "WZ" ? "Miejsce dostawy:" : "Miejsce załadunku:", 70, 250, 15, true); txt(D.place, 230, 250, 17); }
      if (D.extDoc) { txt("Dokument obcy:", 560, 220, 15, true); txt(D.extDoc, 700, 220, 16); }
      // tabela pozycji
      let y = 300;
      const cols = [["Lp.", 70, 40], ["Nazwa towaru", 110, 330], ["Ilość", 440, 100], ["J.m.", 540, 60], ["Masa t", 600, 100], ["Cena zł", 700, 100], ["Wartość zł", 800, 130]];
      g.fillStyle = "#e8e4da"; g.fillRect(70, y, W - 140, 34);
      cols.forEach(([l, x]) => txt(l, x + 6, y + 9, 14, true));
      line(70, y, W - 70, y); line(70, y + 34, W - 70, y + 34);
      y += 34;
      D.lines.forEach((ln, i) => {
        txt(String(i + 1), 76, y + 10, 16); txt(ln[0], 116, y + 10, 16); txt(fmtN(ln[1]), 534, y + 10, 16, false, "#111", "right"); txt(ln[2], 546, y + 10, 16);
        txt(fmtN(ln[3]), 694, y + 10, 16, false, "#111", "right"); txt(fmtN(ln[4]), 794, y + 10, 16, false, "#111", "right"); txt(fmtN(ln[5]), 924, y + 10, 16, false, "#111", "right");
        y += 38; line(70, y, W - 70, y, 0.6);
      });
      cols.forEach(([, x]) => line(x, 300, x, y, 0.6)); line(W - 70, 300, W - 70, y, 0.6);
      // transport
      y += 30; txt("Transport", 70, y, 17, true); y += 30;
      const T = D.T;
      const tline = T.mode === "own" ? "własny" : T.mode === "external" ? `zewnętrzny — ${T.company || ""}` : T.mode === "mixed" ? "własny i zewnętrzny" : T.mode === "train" ? `kolej — ${T.carrier || ""}` : "bez transportu";
      txt(`Rodzaj: ${tline}`, 70, y, 15); y += 24;
      D.runs.slice(0, 6).forEach((r, i) => { txt(`Kurs ${i + 1}: ${r.reg || r.vehicleName || ""}${r.driverName || r.driver ? ` · kierowca ${r.driverName || r.driver}` : ""}${r.km ? ` · ${R.fmtQ(r.km, 0)} km` : ""}${r.weightT ? ` · ${fmtN(r.weightT)} t` : ""}${r.kwit ? ` · kwit ${r.kwit}` : ""}`, 90, y, 14, false, "#333"); y += 22; });
      if (D.kwit && sc.kind === "KWIT") { txt(`Kwity wywozowe: ${D.kwit}`, 70, y + 6, 15); y += 30; }
      // podpisy i pieczątka
      const sy = H - 330;
      [["Wystawił", 110], ["Wydał", 420], ["Przyjął", 730]].forEach(([l, x]) => { line(x, sy + 70, x + 200, sy + 70, 0.8); txt(l, x + 100, sy + 80, 14, false, "#444", "center"); });
      const scribble = (x, y0, seed) => { g.strokeStyle = "#1b2c7a"; g.lineWidth = 2; g.beginPath(); g.moveTo(x, y0); for (let k = 1; k <= 14; k++) { const a = this.hash(seed + k) % 40; g.quadraticCurveTo(x + k * 11 - 6, y0 - 24 + a, x + k * 11, y0 - (a % 18)); } g.stroke(); };
      scribble(130, sy + 55, sc.id + "a"); scribble(440, sy + 52, sc.id + "b"); if (sc.kind !== "KWIT") scribble(750, sy + 56, sc.id + "c");
      txt(D.user, 210, sy + 100, 13, false, "#555", "center");
      g.save(); g.translate(560 + (h % 60), sy - 60); g.rotate(-0.18 + (h % 20) / 100); g.globalAlpha = 0.72; g.strokeStyle = "#2747a8"; g.lineWidth = 4;
      g.beginPath(); g.ellipse(0, 0, 120, 60, 0, 0, Math.PI * 2); g.stroke(); g.lineWidth = 1.5; g.beginPath(); g.ellipse(0, 0, 108, 50, 0, 0, Math.PI * 2); g.stroke();
      txt("ResInvest Commodities", 0, -30, 15, true, "#2747a8", "center"); txt(D.wh.name || "", 0, -8, 16, true, "#2747a8", "center"); txt(R.Dates.pl(D.date), 0, 16, 14, false, "#2747a8", "center");
      g.restore();
      // oznaczenie wersji demonstracyjnej
      txt("DOKUMENT DEMONSTRACYJNY — obraz wygenerowany z danych przykładowych programu", W / 2, H - 92, 13, false, "#8a6d00", "center");
      g.restore();
      // ziarno skanu
      const img = g.getImageData(0, 0, W, H), px = img.data; let r = h;
      for (let i = 0; i < px.length; i += 16) { r = (Math.imul(r, 1103515245) + 12345) >>> 0; const n = ((r >>> 24) % 9) - 4; px[i] += n; px[i + 1] += n; px[i + 2] += n; }
      g.putImageData(img, 0, 0);
      const blob = await new Promise(res => c.toBlob(res, "image/png"));
      const url = blob ? URL.createObjectURL(blob) : c.toDataURL("image/png");
      this.cache.set(key, url);
      return url;
    }
  };

  /** Wydruk obrazów (skany): każda strona na osobnej kartce A4; PDF — tylko lista (otwiera się osobno). */
  function printImages(items, title) {
    const imgs = items.filter(x => x.img), pdfs = items.filter(x => !x.img);
    const html = `<!doctype html><html lang="pl"><head><meta charset="utf-8"><title>${esc(title)}</title><style>@page{size:A4 portrait;margin:8mm}body{margin:0;font:12px Arial,sans-serif}.pg{page-break-after:always;text-align:center}.pg:last-child{page-break-after:auto}.pg img{max-width:100%;max-height:270mm;object-fit:contain}.cap{color:#555;margin:2mm 0}<\/style></head><body>
      ${imgs.map(x => `<div class="pg"><div class="cap">${esc(x.name)}</div><img src="${esc(x.url)}" alt="${esc(x.name)}"></div>`).join("")}
      ${pdfs.length ? `<div class="pg"><p>${esc(t("Pliki PDF drukuje się z podglądu pliku:"))}</p><ul>${pdfs.map(x => `<li>${esc(x.name)}</li>`).join("")}</ul></div>` : ""}
      </body></html>`;
    if (UI.Native && UI.Native.on && root.RIWNative && typeof root.RIWNative.printHtml === "function") { try { root.RIWNative.printHtml(html, title); } catch (e) {} return true; }
    const w = root.open("", "_blank");
    if (!w) { Toast.warn(t("Okno wydruku zablokowane"), t("Zezwól na wyskakujące okna dla tego pliku.")); return false; }
    w.document.write(html); w.document.close(); w.focus();
    // drukowanie po wczytaniu obrazów (bez skryptu w oknie wydruku)
    const ready = Array.from(w.document.images || []).map(im => im.complete ? Promise.resolve() : new Promise(res => { im.onload = im.onerror = res; }));
    Promise.race([Promise.all(ready), new Promise(res => setTimeout(res, 4000))]).then(() => setTimeout(() => { try { w.print(); } catch (e) {} }, 150));
    root.RIW_DEBUG.lastScanPrint = { title, images: imgs.length, pdfs: pdfs.length };
    return true;
  }

  const Scans = {
    KINDS: R.SCAN_KINDS,
    /** Rodzaj domyślny dla operacji: PZ przy zakupie, WZ przy sprzedaży, MM przy przesunięciu. */
    defaultKind(op) { return op.type === "ZAKUP" ? "PZ" : op.type === "MM" ? "MM" : op.type === "SPRZEDAZ" ? "WZ" : "KWIT"; },
    canAdd(op) { return !!op && App.can("scans.add") && R.Scans.access(App.user(), op); },
    canDelete(op) { return !!op && App.can("scans.delete") && R.Scans.access(App.user(), op); },
    /** Wysłanie pliku: serwer (zapis w folderze skanów) albo tryb lokalny (IndexedDB + polecenie w danych). */
    async upload(opId, kind, file0) {
      const op = R.byId(Store.state.operations, opId);
      if (!op) return { ok: false, error: t("Nie znaleziono operacji") };
      if (file0.size > R.SCAN_MAX_BYTES * 3) return { ok: false, error: t("Plik jest za duży (najwięcej {n} MB)", { n: R.SCAN_MAX_BYTES / 1048576 }) };
      const file = await shrink(file0);
      if (file.size > R.SCAN_MAX_BYTES) return { ok: false, error: t("Plik jest za duży (najwięcej {n} MB)", { n: R.SCAN_MAX_BYTES / 1048576 }) };
      const head = new Uint8Array(await file.slice(0, 16).arrayBuffer()), type = R.scanSniff(head);
      if (!type) return { ok: false, error: t("Dozwolone pliki: PDF, JPG, PNG, WEBP, HEIC, TIFF") };
      if (Store.mode === "server") {
        const have = ServerBackend.haveRev();
        const q = new URLSearchParams({ opId, kind, name: file0.name || "" }); if (have !== null) q.set("haveRev", String(have));
        let r, data;
        try { r = await fetch("/api/scans?" + q, { method: "POST", headers: { "X-RIW": "1", "Content-Type": type, "Accept-Language": UI.I18N.lang }, credentials: "same-origin", body: file }); }
        catch (e) { return { ok: false, error: t("Brak połączenia z serwerem — nic nie zapisano.") }; }
        try { data = await r.json(); } catch (e) { data = { ok: false, error: t("Nieprawidłowa odpowiedź serwera") }; }
        if (data && data.ok && ServerBackend.applyPayload(data) === null) await ServerBackend.loadState(true);
        return data || { ok: false };
      }
      // tryb lokalny: plik w bazie przeglądarki, metadane w danych (ta sama komenda co na serwerze)
      const id = R.uid("sc").replace(/[^a-z0-9_]/gi, "").toLowerCase();
      const rel = `${R.scanFolder(op.date)}/${R.scanFileName(op, kind, id, R.SCAN_TYPES[type])}`;
      try { await LocalFiles.put({ id, blob: file, type, name: file0.name || rel.split("/").pop(), file: rel, at: new Date().toISOString() }); }
      catch (e) { return { ok: false, error: t("Nie udało się zapisać pliku w przeglądarce: {m}", { m: e.message }) }; }
      return Store.exec("scan.attach", { opId, scan: { id, kind, name: file0.name || "", file: rel, type, size: file.size, sha: "" } }, N_("Skany dokumentów"));
    },
    /** Adres do podglądu / pobrania pliku. */
    async url(op, sc) {
      if (sc && sc.gen) return GenScan.render(op, sc);
      if (Store.mode === "server") return `/api/scans/file?opId=${encodeURIComponent(op.id)}&id=${encodeURIComponent(sc.id)}`;
      const rec = await LocalFiles.get(sc.id);
      return rec && rec.blob ? URL.createObjectURL(rec.blob) : null;
    },
    /** Panel skanów w szczegółach operacji: lista według rodzaju, miniatury zdjęć, dodawanie (pliki, aparat, przeciągnij i upuść). */
    panelHtml(op) {
      const list = R.Scans.live(op), add = this.canAdd(op), del = this.canDelete(op), def = this.defaultKind(op);
      const groups = Object.keys(R.SCAN_KINDS).map(k => [k, list.filter(s => s.kind === k)]).filter(([, l]) => l.length);
      return `<div class="scans" data-scans-op="${esc(op.id)}">
        ${add ? `<div class="scan-add">
          <div class="field"><label for="scan-kind">${th("Rodzaj")}</label><select class="ctrl" id="scan-kind">${Object.entries(R.SCAN_KINDS).map(([k, l]) => `<option value="${k}" ${k === def ? "selected" : ""}>${esc(t(l))}</option>`).join("")}</select></div>
          <label class="btn" for="scan-file">${ic("up", 15)} ${th("Dodaj pliki")}</label><input type="file" id="scan-file" class="sr-only" multiple accept="application/pdf,image/jpeg,image/png,image/webp,image/heic,image/tiff,.heic,.tif,.tiff">
          <label class="btn" for="scan-cam">${ic("eye", 15)} ${th("Zrób zdjęcie")}</label><input type="file" id="scan-cam" class="sr-only" accept="image/*" capture="environment">
          <div class="scan-drop" id="scan-drop">${th("…albo przeciągnij pliki tutaj (PDF, JPG, PNG, WEBP, HEIC, TIFF; do 25 MB)")}</div>
          <div class="scan-progress hidden" id="scan-progress" role="status"></div></div>` : ""}
        ${list.length ? `<div class="scan-printall"><button type="button" class="btn sm" id="scan-print-all">${ic("print", 13)} ${esc(t("Drukuj wszystkie skany ({n})", { n: list.length }))}</button></div>` : ""}
        ${groups.length ? groups.map(([k, l]) => `<div class="scan-group"><h5>${esc(t(R.SCAN_KINDS[k]))} <small class="dim">(${l.length})</small></h5><ul class="scan-list">${l.map(s => `
          <li class="scan-item" data-scan="${esc(s.id)}"><button type="button" class="scan-thumb" data-scan-open="${esc(s.id)}" aria-label="${esc(t("Otwórz {n}", { n: s.name }))}">${isImg(s) ? `<img alt="" loading="lazy" data-thumb="${esc(s.id)}">` : `<span class="scan-ico">${s.type === "application/pdf" ? "PDF" : esc((R.SCAN_TYPES[s.type] || "").toUpperCase())}</span>`}</button>
            <div class="scan-meta"><b title="${esc(s.name)}">${esc(s.name)}</b><small>${esc(kb(s.size))} · ${esc(s.by)} · ${esc(R.Dates.ts(s.at))}</small><small class="mono dim" title="${esc(s.file)}">${esc(s.folder || s.file.split("/")[0])}</small></div>
            <div class="scan-act">${isImg(s) || s.type === "application/pdf" ? `<button type="button" class="btn sm" data-scan-print="${esc(s.id)}">${ic("print", 13)} ${th("Drukuj")}</button>` : ""}<button type="button" class="btn sm" data-scan-dl="${esc(s.id)}">${ic("dl", 13)} ${th("Pobierz")}</button>${del ? `<button type="button" class="btn sm danger" data-scan-del="${esc(s.id)}" aria-label="${esc(t("Usuń skan {n}", { n: s.name }))}">${ic("trash", 13)}</button>` : ""}</div></li>`).join("")}</ul></div>`).join("")
          : `<p class="dim" id="scan-empty">${th("Brak skanów i zdjęć w tej operacji.")}</p>`}
      </div>`;
    },
    /** Wstawienie panelu w kontener i obsługa zdarzeń; `after` — odświeżenie po zmianie. */
    mount(box, opId) {
      if (!box) return;
      const op = () => R.byId(Store.state.operations, opId);
      const render = () => { const o = op(); if (!o) return; box.innerHTML = this.panelHtml(o); bind(); };
      const progress = txt => { const p = $("#scan-progress", box); if (p) { p.textContent = txt || ""; p.classList.toggle("hidden", !txt); } };
      const send = async files => {
        const kind = ($("#scan-kind", box) || {}).value || this.defaultKind(op());
        let ok = 0; const errs = [];
        for (let i = 0; i < files.length; i++) {
          progress(t("Wysyłanie {a} z {b}: {n}", { a: i + 1, b: files.length, n: files[i].name }));
          const r = await this.upload(opId, kind, files[i]);
          if (r && r.ok) ok++; else errs.push(`${files[i].name}: ${(r && r.error) || t("błąd")}`);
        }
        progress("");
        if (ok) Toast.ok(t("Dodano skany: {n}", { n: ok }));
        if (errs.length) Toast.err(t("Nie dodano części plików"), errs.slice(0, 3).join(" · "));
        render(); App.render({ keepForm: true });
      };
      const bind = async () => {
        const f = $("#scan-file", box), c = $("#scan-cam", box), d = $("#scan-drop", box);
        if (f) f.onchange = () => { const l = Array.from(f.files || []); f.value = ""; if (l.length) send(l); };
        if (c) c.onchange = () => { const l = Array.from(c.files || []); c.value = ""; if (l.length) send(l); };
        if (d) {
          ["dragenter", "dragover"].forEach(ev => d.addEventListener(ev, e => { e.preventDefault(); d.classList.add("on"); }));
          ["dragleave", "drop"].forEach(ev => d.addEventListener(ev, e => { e.preventDefault(); d.classList.remove("on"); }));
          d.addEventListener("drop", e => { const l = Array.from((e.dataTransfer && e.dataTransfer.files) || []); if (l.length) send(l); });
        }
        const o = op(); if (!o) return;
        const byId = id => R.Scans.live(o).find(s => s.id === id);
        $$("[data-scan-open]", box).forEach(b => b.onclick = async () => { const s = byId(b.dataset.scanOpen), u = s && await this.url(o, s); if (!u) return; if (UI.Native && UI.Native.on) return UI.Native.saveUrl(u, s.name || s.file.split("/").pop(), true); root.open(u, "_blank", "noopener"); });
        $$("[data-scan-dl]", box).forEach(b => b.onclick = async () => {
          const s = byId(b.dataset.scanDl), u = s && await this.url(o, s); if (!u) return Toast.err(t("Nie znaleziono pliku skanu"));
          const srv = Store.mode === "server" && !s.gen;
          if (UI.Native && UI.Native.on) return UI.Native.saveUrl(srv ? u + "&download=1" : u, s.name || s.file.split("/").pop(), false);
          const a = document.createElement("a"); a.href = srv ? u + "&download=1" : u; a.download = s.name || s.file.split("/").pop(); document.body.appendChild(a); a.click(); a.remove();
        });
        const printList = async list => {
          const items = [];
          for (const s of list) { const u = await this.url(o, s); if (u) items.push({ url: u, name: `${t(R.SCAN_KINDS[s.kind])} — ${s.name}`, img: isImg(s) }); }
          if (!items.length) return Toast.err(t("Nie znaleziono pliku skanu"));
          if (items.length === 1 && !items[0].img) { root.open(items[0].url, "_blank", "noopener"); return; }   // PDF — wydruk z podglądu pliku
          if (printImages(items, `${o.no} — ${t("skany")}`)) Store.exec("print.register", { kind: "DOC", title: `${o.no} — ${t("skany")} (${items.length})`, range: o.date, wh: App.whName(o.whId), format: "print" }, N_("Skany dokumentów")).catch(() => {});
        };
        $$("[data-scan-print]", box).forEach(b => b.onclick = () => { const s = byId(b.dataset.scanPrint); if (s) printList([s]); });
        const pa = $("#scan-print-all", box); if (pa) pa.onclick = () => printList(R.Scans.live(o));
        $$("[data-scan-del]", box).forEach(b => b.onclick = async () => {
          const s = byId(b.dataset.scanDel); if (!s) return;
          const r = await Modal.confirm({ title: t("Usunąć skan z operacji?"), text: t("„{n}” zniknie z operacji. Plik zostaje w folderze skanów i w kopii zapasowej, a usunięcie trafia do dziennika audytu.", { n: s.name }), ok: t("Usuń skan"), danger: true, input: { label: t("Powód (opcjonalnie)") } });
          if (!r.ok) return;
          const res = await Store.exec("scan.remove", { opId, scanId: s.id, reason: r.value || "" }, N_("Skany dokumentów"));
          if (res && res.ok) { Toast.ok(t("Skan usunięty z operacji")); render(); } else Toast.err(t("Nie usunięto"), (res && res.error) || "");
        });
        // miniatury zdjęć (leniwie)
        for (const img of $$("[data-thumb]", box)) {
          const s = byId(img.dataset.thumb); if (!s) continue;
          img.onerror = () => { const sp = document.createElement("span"); sp.className = "scan-ico"; sp.textContent = (R.SCAN_TYPES[s.type] || "IMG").toUpperCase(); img.replaceWith(sp); };
          const u = await this.url(o, s); if (u) img.src = u;
        }
      };
      render();
    },
    /** Tryb lokalny: kopia wszystkich skanów jako ZIP (foldery „SKANY <MIESIĄC> <ROK>”). */
    async exportZip() {
      const files = await LocalFiles.all();
      if (!files.length) { Toast.info(t("Brak skanów w tej przeglądarce")); return; }
      const parts = [];
      for (const f of files) parts.push({ name: f.file, data: new Uint8Array(await f.blob.arrayBuffer()) });
      const zip = root.RIW_OFFICE ? root.RIW_OFFICE.zip(parts) : null;
      if (!zip) { Toast.err(t("Nie udało się utworzyć pliku ZIP")); return; }
      UI.download(`ResInvest_skany_${new Date().toISOString().slice(0, 10)}.zip`, zip, "application/zip");
      Toast.ok(t("Kopia skanów pobrana"), t("{n} plików", { n: files.length }));
    },
    LocalFiles, GenScan, printImages
  };
  UI.Scans = Scans;
})(typeof globalThis !== "undefined" ? globalThis : this);
