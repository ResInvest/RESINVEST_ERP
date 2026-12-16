/* Testy E2E modułu „Zamówienia i zlecenia” (ResInvest_ERP_Demo2.html, tryb bez serwera, Chromium):
   menu, rejestr z dokumentami przykładowymi, papier firmowy (dane, logo, podgląd), nowe zlecenie z szablonu z nowym
   kontrahentem dopisanym do kartoteki i pozycjami (sumy na żywo), karta z podglądem wydruku na papierze firmowym,
   wystawienie i wysłanie, wydruk A4 (okno z logo i danymi), puste formularze, zamówienie z dokumentu zakupu,
   realizacja, anulowanie z powodem, Excel, telefon bez przewijania w bok, konsola bez błędów.
   Wymaga:  node tools/build.mjs --edition demo2        Uruchomienie:  node tests/e2e317orders.cjs */
"use strict";
const path = require("path");
const { chromium } = require("playwright");

const URL = "file://" + path.join(path.resolve(__dirname, ".."), "ResInvest_ERP_Demo2.html");
const results = [], errors = [];
const check = (name, cond, detail) => { results.push(!!cond); console.log(`${cond ? "✔" : "✘"} ${name}${!cond && detail !== undefined ? "  → " + JSON.stringify(detail) : ""}`); };
const watch = page => { page.on("pageerror", e => errors.push(e.message)); page.on("console", m => { if (m.type() === "error" && !/favicon|Failed to load resource/.test(m.text())) errors.push(m.text()); }); };
const init = () => { try { sessionStorage.setItem("riw.today", "2026-12-04"); localStorage.setItem("riw.demo2v1.lang", "pl"); localStorage.setItem("riw.demo2v1.intro", "0"); } catch (e) {} };
// PNG 1×1 (logo testowe)
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
async function login(page, user = "magazyn@resinvest.group") {
  await page.goto(URL); await page.waitForSelector("#landing", { timeout: 20000 });
  await page.click('.land-hs[aria-label="Zaloguj się"] >> nth=1');
  await page.fill("#lg-login", user); await page.fill("#lg-pass", "demo1234"); await page.click("#lg-submit");
  await page.waitForSelector("#demo-ribbon", { timeout: 20000 });
}
const S = page => page.evaluate(() => RIW_DEBUG.store.state);
const closeModals = page => page.evaluate(() => document.querySelectorAll(".scrim").forEach(s => s.remove()));

(async () => {
  const browser = await chromium.launch();
  try {
    const ctx = await browser.newContext({ viewport: { width: 1500, height: 950 }, locale: "pl-PL", acceptDownloads: true });
    await ctx.addInitScript(init);
    const page = await ctx.newPage(); watch(page);
    await login(page);
    check("Menu: pozycja „Zamówienia i zlecenia”", await page.isVisible('.nav-item[data-nav="zamowienia"]'));
    await page.click('.nav-item[data-nav="zamowienia"]'); await page.waitForSelector("#or-table");
    check("Rejestr: dokumenty przykładowe ZAM i ZLC", (await page.$$("#or-table [data-or]")).length === 2 && /ZAM\/001/.test(await page.textContent("#or-table")) && /ZLC\/002/.test(await page.textContent("#or-table")));
    check("Tytuł ekranu „Generator dokumentów”, papier firmowy domyślny (bez ostrzeżenia)", /Generator dokumentów/.test(await page.textContent("#page h2")) && !/Papier firmowy nie jest uzupełniony/.test(await page.textContent("#page")));

    /* ---------- papier firmowy ---------- */
    await page.click("#or-lh"); await page.waitForSelector("#lh-co");
    await page.fill("#lh-co", "RESINVEST Spółka z o.o."); await page.fill("#lh-addr", "ul. Przemysłowa 10"); await page.fill("#lh-city", "Zabrze"); await page.fill("#lh-nip", "6340000002");
    await page.fill("#lh-acc", "PL61 1090 1014 0000 0712 1981 2874"); await page.fill("#lh-bank", "Bank Testowy"); await page.fill("#lh-signer", "Anna Górska"); await page.fill("#lh-stitle", "Kierownik zakupów");
    await page.setInputFiles("#lh-logo", { name: "logo.png", mimeType: "image/png", buffer: PNG }); await page.waitForTimeout(300);
    const pv = await page.$eval("#lh-frame", f => f.srcdoc);
    check("Podgląd papieru firmowego: nagłówek obrazkowy firmy (domyślny) i dane w stopce", /class="banner" src="data:image\/jpeg;base64/.test(pv) && /RESINVEST Spółka z o\.o\./.test(pv) && /Adres do korespondencji: ul\. Legionów 83/.test(pv) && /KRS: 0000411384/.test(pv));
    await page.click("#lh-save"); await page.waitForSelector("#lh-co", { state: "detached" });
    const L = (await S(page)).config.letterhead;
    check("Papier firmowy zapisany (dane, logo, osoba podpisująca)", L.company === "RESINVEST Spółka z o.o." && /^data:image\/png/.test(L.logo) && L.signer === "Anna Górska");

    /* ---------- nowe zlecenie z szablonu, nowy kontrahent ---------- */
    const p0 = (await S(page)).partners.length;
    await page.click("#or-new"); await page.waitForSelector("#of-kind");
    await page.selectOption("#of-tpl", "tpl_zlc_transport"); await page.waitForTimeout(100);
    check("Szablon wypełnia rodzaj, układ, opis usługi i pozycję (wzór zlecenia firmy)", (await page.inputValue("#of-kind")) === "ZLC" && (await page.inputValue("#of-title")) === "Zlecenie transportu" && (await page.inputValue("#of-layout")) === "zlecenie" && /wywrotka/.test(await page.inputValue("#of-short")) && (await page.inputValue("#ol-n0")) === "Zabrze - Chorzów" && (await page.inputValue("#ol-u0")) === "fracht");
    await page.selectOption("#of-partner", "__new"); await page.waitForSelector("#of-pn");
    await page.fill("#of-pn", "Przewozy Test sp. z o.o."); await page.fill("#of-pnip", "6341111117"); await page.fill("#of-pcity", "Gliwice"); await page.check("#of-psave");
    await page.fill("#ol-q0", "3"); await page.fill("#ol-c0", "450");
    await page.click("#of-addline"); await page.fill("#ol-n1", "Postój (godz.)"); await page.fill("#ol-q1", "2"); await page.fill("#ol-c1", "100"); await page.selectOption("#ol-u1", "godz."); await page.selectOption("#ol-v1", "23");
    await page.fill("#ol-q1", "2"); await page.waitForTimeout(150);
    check("Sumy na żywo: netto 1 550,00 · brutto 1 906,50", /Netto 1\s550,00/.test(await page.textContent("#of-sum")) && /Brutto 1\s906,50/.test(await page.textContent("#of-sum")), await page.textContent("#of-sum"));
    await page.fill("#of-df", "2026-12-08"); await page.fill("#of-place", "Leśnictwo Stanica → RiC Zabrze");
    await page.click("#of-save"); await page.waitForSelector("#or-card");
    const st1 = await S(page), z = st1.orders.find(o => (o.lines || []).some(l => l.name === "Postój (godz.)"));
    check("Zlecenie zapisane: numer ZLC, kontrahent dopisany do kartoteki", z && /^ZLC\/\d{3}\/12\/2026$/.test(z.no) && st1.partners.length === p0 + 1 && R_name(st1, z.partnerId) === "Przewozy Test sp. z o.o." && z.gross === 1906.5, z && z.no);
    function R_name(s, id) { const p = s.partners.find(x => x.id === id); return p && p.name; }
    const doc = await page.$eval("#or-frame", f => f.srcdoc);
    check("Karta: zlecenie w układzie firmowym (nagłówek, Zleceniobiorca / Zleceniodawca, cena netto, płatność, „Zlecenie nr”)", /class="banner"/.test(doc) && /Firma: RESINVEST Spółka z o\.o\./.test(doc) && /Firma: Przewozy Test/.test(doc) && /Zabrze - Chorzów: 450zł\/fracht × 3;/.test(doc) && /Płatność: 14 dni od daty wystawienia faktury/.test(doc) && /Zlecenie — projekt nr ZLC\//.test(doc) && /class="wmk">PROJEKT/.test(doc));

    /* ---------- statusy i wydruk ---------- */
    await page.click('[data-st="ISSUED"]'); await page.waitForSelector('#or-card [data-st="SENT"]');
    await page.click('#or-card [data-st="SENT"]'); await page.waitForSelector("#cf-in"); await page.fill("#cf-in", "e-mail: biuro@przewozy-test.pl"); await page.click(".modal [data-yes]");
    await page.waitForFunction(id => RIW_DEBUG.store.state.orders.find(o => o.id === id).status === "SENT", z.id, { timeout: 5000 }); await page.waitForSelector("#or-card #oc-edit");
    check("Status: wystawione → wysłane (z informacją komu)", (await S(page)).orders.find(o => o.id === z.id).status === "SENT");
    const [pop] = await Promise.all([page.waitForEvent("popup"), page.click("#oc-print")]);
    await pop.waitForLoadState();
    const printed = await pop.content();
    check("Wydruk A4: okno drukowania z dokumentem na papierze firmowym (nagłówek i stopka na każdej stronie)", /@page\{size:A4/.test(printed) && /Zlecenie nr ZLC/.test(printed) && /class="banner"/.test(printed) && /<thead><tr><td><\/td><\/tr><\/thead><tfoot>/.test(printed) && !/class="wmk"/.test(printed));
    await pop.close();
    const [pdf] = await Promise.all([page.waitForEvent("download"), page.click("#oc-pdf")]);
    check("PDF programu do pobrania", /^ZLC_ZLC-/.test(pdf.suggestedFilename()) && /\.pdf$/.test(pdf.suggestedFilename()), pdf.suggestedFilename());
    await page.click("#oc-edit"); await page.waitForSelector("#of-reason");
    await page.fill("#of-notes", "Załadunek od 7:00"); await page.click("#of-save"); await page.waitForTimeout(200);
    const noReason = await page.textContent("#of-msg");
    await page.fill("#of-reason", "zmiana godziny załadunku"); await page.click("#of-save"); await page.waitForSelector("#or-card");
    check("Zmiana po wysłaniu: wymagany powód, nowa wersja dokumentu", /powód zmiany/.test(noReason) && (await S(page)).orders.find(o => o.id === z.id).version === 2);
    await page.click("#oc-cancel"); await page.waitForSelector("#cf-in"); await page.fill("#cf-in", "rezygnacja z przewozu"); await page.click(".modal [data-yes]"); await page.waitForTimeout(300);
    check("Anulowanie z powodem (historia zachowana)", (await S(page)).orders.find(o => o.id === z.id).status === "CANCELLED");
    await closeModals(page);

    /* ---------- puste formularze ---------- */
    const [b1] = await Promise.all([page.waitForEvent("popup"), page.click("#or-blank-zam")]);
    await b1.waitForLoadState();
    const blank = await b1.content();
    check("Pusty formularz zamówienia (pola wzoru firmy, papier firmowy)", /ZAMÓWIENIE nr/.test(blank) && /Przedmiot zamówienia/.test(blank) && /Surowiec i pomiar/.test(blank) && /RESINVEST Spółka/.test(blank));
    await b1.close();
    const [b2] = await Promise.all([page.waitForEvent("popup"), page.click("#or-paper")]);
    await b2.waitForLoadState();
    check("Czysty papier firmowy", /RESINVEST Spółka/.test(await b2.content()) && !/ZAMÓWIENIE nr/.test(await b2.content()));
    await b2.close();

    /* ---------- WZ / PZ z ewidencji ---------- */
    await page.click("#or-wzpz"); await page.waitForSelector("#wz-body [data-wzp]");
    await page.selectOption("#wz-t", "WZ"); await page.waitForTimeout(100);
    const [w1] = await Promise.all([page.waitForEvent("popup"), page.click("#wz-body [data-wzp] >> nth=0")]);
    await w1.waitForLoadState();
    const wz = await w1.content();
    check("Dokument WZ z ewidencji na papierze firmowym (numer, odbiorca, towar, podpisy)", /WZ — WYDANIE ZEWNĘTRZNE/.test(wz) && /Odbiorca/.test(wz) && /Odebrał/.test(wz) && /class="banner"/.test(wz));
    await w1.close();
    await page.selectOption("#wz-t", "PZ"); await page.waitForTimeout(100);
    const [w2] = await Promise.all([page.waitForEvent("popup"), page.click("#wz-body [data-wzp] >> nth=0")]);
    await w2.waitForLoadState();
    check("Dokument PZ z ewidencji na papierze firmowym", /PZ — PRZYJĘCIE ZEWNĘTRZNE/.test(await w2.content()) && /Dostawca/.test(await w2.content()));
    await w2.close(); await closeModals(page);

    /* ---------- z dokumentu zakupu + realizacja ---------- */
    await page.click("#or-src"); await page.waitForSelector("#sr-op");
    const opId = await page.evaluate(() => { const ids = [...document.querySelectorAll("#sr-op option")].map(o => o.value).filter(Boolean); return ids.find(id => { const op = RIW_DEBUG.store.state.operations.find(x => x.id === id); return op && op.input.purchase.supplierId && op.input.purchase.productId; }); });
    await page.selectOption("#sr-op", opId); await page.click("#sr-op-ok"); await page.waitForSelector("#or-card");
    const fromOp = (await S(page)).orders.slice(-1)[0];
    check("Zamówienie z dokumentu zakupu: dostawca, ilość i cena przepisane, „Dotyczy”", fromOp.kind === "ZAM" && fromOp.sourceRef && fromOp.sourceRef.id === opId && fromOp.lines[0].qty > 0 && /na podstawie dokumentu/.test(fromOp.reference));
    await page.click('[data-st="ISSUED"]'); await page.waitForSelector("#oc-link");
    await page.click("#oc-link"); await page.waitForSelector("#ol-op"); await page.selectOption("#ol-op", opId); await page.click("#ol-ok"); await page.waitForTimeout(300);
    const done = (await S(page)).orders.find(o => o.id === fromOp.id);
    check("Realizacja z tego samego dokumentu zakupu: 100 % → „Zrealizowane”", done.status === "DONE" && done.opIds.includes(opId), done.status);
    await closeModals(page);
    await page.selectOption("#or-s", "DONE"); await page.waitForTimeout(200);
    check("Filtr statusu", (await page.$$("#or-table [data-or]")).length === 1);
    const [xl] = await Promise.all([page.waitForEvent("download"), page.click("#or-xlsx")]);
    check("Eksport Excel", /\.xlsx$/.test(xl.suggestedFilename()));

    /* ---------- telefon, rola bez uprawnień ---------- */
    const c2 = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, locale: "pl-PL" });
    await c2.addInitScript(init);
    const p2 = await c2.newPage(); watch(p2);
    await p2.goto(URL); await p2.waitForSelector("#landing", { timeout: 20000 });
    await p2.click(".land-cta [data-land=login]"); await p2.fill("#lg-login", "adrian.wojciechowski@resinvest.group"); await p2.fill("#lg-pass", "demo1234"); await p2.click("#lg-submit");
    await p2.waitForSelector("#demo-ribbon", { timeout: 20000 });
    await p2.evaluate(() => { location.hash = "#/zamowienia"; }); await p2.waitForSelector("#or-table");
    check("Telefon: rejestr bez przewijania strony w bok", await p2.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    check("Magazynier: podgląd i wydruk, bez wystawiania", !(await p2.$("#or-new")) && await p2.isVisible("#or-blank-zam"));
    check("Konsola przeglądarki bez wyjątków", errors.length === 0, errors.slice(0, 5));
  } catch (e) { check("Przebieg bez wyjątku", false, e.stack || String(e)); }
  finally { await browser.close(); }
  const ok = results.filter(Boolean).length;
  console.log(`\nWYNIK: ${ok}/${results.length} ${ok === results.length ? "OK" : "BŁĘDY"}`);
  process.exit(ok === results.length ? 0 : 1);
})();
