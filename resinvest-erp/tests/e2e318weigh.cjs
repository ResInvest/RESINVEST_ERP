/* Testy E2E modułu „Waga i kwity wagowe” (ResInvest_ERP_Demo2.html, tryb bez serwera, Chromium):
   menu, kwity przykładowe i pojazd na placu, wyświetlacz bez połączenia z miernikiem (przycisk ważenia zablokowany),
   symulator (oznaczony), pierwsze ważenie z danymi pojazdu, drugie ważenie z listy pojazdów na placu z zapamiętaniem tary,
   karta kwitu (brutto / tara / netto), wydruk kwitu na papierze firmowym, dokument PZ z kwitu (tonaż z wagi w formularzu)
   i automatyczne powiązanie po zatwierdzeniu, ważenie z tarą z pamięci, wpis ręczny z powodem, anulowanie z powodem,
   Excel, telefon bez przewijania w bok, menu po angielsku i czesku, konsola bez błędów.
   Wymaga:  node tools/build.mjs --edition demo2        Uruchomienie:  node tests/e2e318weigh.cjs */
"use strict";
const path = require("path");
const { chromium } = require("playwright");

const URL = "file://" + path.join(path.resolve(__dirname, ".."), "ResInvest_ERP_Demo2.html");
const results = [], errors = [];
const check = (name, cond, detail) => { results.push(!!cond); console.log(`${cond ? "✔" : "✘"} ${name}${!cond && detail !== undefined ? "  → " + JSON.stringify(detail) : ""}`); };
const watch = page => { page.on("pageerror", e => errors.push(e.message)); page.on("console", m => { if (m.type() === "error" && !/favicon|Failed to load resource/.test(m.text())) errors.push(m.text()); }); };
const init = () => { try { sessionStorage.setItem("riw.today", "2026-12-04"); if (!localStorage.getItem("riw.demo2v1.lang")) localStorage.setItem("riw.demo2v1.lang", "pl"); localStorage.setItem("riw.demo2v1.intro", "0"); } catch (e) {} };
async function login(page, user = "magazyn@resinvest.group") {
  await page.goto(URL); await page.waitForSelector("#landing", { timeout: 20000 });
  await page.click('.land-hs[aria-label="Zaloguj się"] >> nth=1');
  await page.fill("#lg-login", user); await page.fill("#lg-pass", "demo1234"); await page.click("#lg-submit");
  await page.waitForSelector("#demo-ribbon", { timeout: 20000 });
}
const S = page => page.evaluate(() => RIW_DEBUG.store.state);
const closeModals = page => page.evaluate(() => document.querySelectorAll(".scrim").forEach(s => s.remove()));
/** Symulator: pojazd stoi na wadze, masa ustabilizowana. */
const simHold = (page, kg) => page.evaluate(k => { const s = RIWUI.Weigh.SIM; s.phase = 2; s.t0 = Date.now() - 4000; s.target = k; }, kg);

(async () => {
  const browser = await chromium.launch();
  try {
    const ctx = await browser.newContext({ viewport: { width: 1500, height: 950 }, locale: "pl-PL", acceptDownloads: true });
    await ctx.addInitScript(init);
    const page = await ctx.newPage(); watch(page);
    await login(page);
    check("Menu: pozycja „Waga i kwity wagowe”", await page.isVisible('.nav-item[data-nav="wagi"]'));
    await page.click('.nav-item[data-nav="wagi"]'); await page.waitForSelector("#wg-display");
    check("Rejestr: kwity przykładowe KW/0001 (zamknięty) i KW/0002 (na placu)", (await page.$$("#wg-table [data-kw]")).length === 2 && /KW\/0001\/12\/2026/.test(await page.textContent("#wg-table")) && /24\s620/.test(await page.textContent("#wg-table")));
    check("Pojazdy na placu: ESI 18734", /ESI 18734/.test(await page.textContent(".wg-open")));
    await page.waitForTimeout(300);
    check("Bez serwera: wyświetlacz „brak połączenia”, ważenie zablokowane, podgląd kamer tylko w trybie serwera", /Tryb bez serwera/.test(await page.textContent("#wg-state")) && await page.isDisabled("#wg-first") && /w trybie serwera/.test(await page.textContent(".wg-cams")));

    /* ---------- symulator: pierwsze ważenie ---------- */
    await page.check("#wg-sim"); await simHold(page, 39840); await page.waitForTimeout(700);
    check("Symulator: masa stabilna oznaczona „SYMULACJA”", /SYMULACJA · Masa stabilna/.test(await page.textContent("#wg-state")) && /39\s840/.test(await page.textContent("#wg-kg")) && !(await page.isDisabled("#wg-first")), await page.textContent("#wg-state"));
    await page.fill("#wg-plate", "sk 12345"); await page.selectOption("#wg-partner", "pa_lander"); await page.selectOption("#wg-product", "pr_zr_tow"); await page.fill("#wg-driver", "Jan Testowy");
    await page.waitForTimeout(600);
    await page.click("#wg-first"); await page.waitForTimeout(400);
    let st = await S(page), w = st.weighings.find(x => x.plate === "SK 12345");
    check("Pierwsze ważenie: kwit KW/0003 otwarty, masa z symulatora, kontrahent i kierowca", w && w.no === "KW/0003/12/2026" && w.status === "OPEN" && w.w1.kg === 39840 && w.w1.src === "sim" && w.partnerId === "pa_lander" && w.driver === "Jan Testowy", w);
    check("Formularz wyczyszczony, pojazd na liście „na placu”", (await page.inputValue("#wg-plate")) === "" && /SK 12345/.test(await page.textContent(".wg-open")));

    /* ---------- drugie ważenie z listy, zapamiętanie tary ---------- */
    await simHold(page, 15000);
    await page.click(`[data-open="${w.id}"]`); await page.waitForSelector("#wg-second");
    check("Tryb drugiego ważenia: numer kwitu, pierwsze ważenie, pole numeru tylko do odczytu", /Drugie ważenie: KW\/0003\/12\/2026 · SK 12345/.test(await page.textContent(".wg-form h3")) && await page.$eval("#wg-plate", e => e.readOnly));
    await page.check("#wg-savetare"); await page.waitForTimeout(700);
    await page.click("#wg-second"); await page.waitForSelector("#wg-card");
    st = await S(page); w = st.weighings.find(x => x.id === w.id);
    check("Drugie ważenie: brutto 39 840, tara 15 000, netto 24 840, kwit zamknięty, tara zapamiętana", w.status === "CLOSED" && w.gross === 39840 && w.tare === 15000 && w.net === 24840 && st.config.weigh.tares.SK12345.kg === 15000, w);
    check("Karta kwitu otwiera się sama: netto 24 840", /24\s840/.test(await page.textContent("#wg-card .wg-netv")));

    /* ---------- wydruk kwitu ---------- */
    const [pop] = await Promise.all([page.waitForEvent("popup"), page.click("#kc-print")]);
    await pop.waitForLoadState(); const ph = await pop.content(), ptxt = await pop.evaluate(() => document.body.innerText);
    check("Wydruk kwitu na papierze firmowym: nagłówek, numer, netto, podpisy, oznaczenie symulacji", /class="banner"/.test(ph) && /KWIT WAGOWY nr KW\/0003\/12\/2026/.test(ptxt) && /24\s840 kg/.test(ptxt) && /kierowca \(podpis\)/.test(ptxt) && /SYMULACJA/.test(ptxt) && /KRS: 0000411384/.test(ptxt));
    await pop.close();

    /* ---------- dokument PZ z kwitu ---------- */
    await page.click("#kc-doc"); await page.waitForFunction(() => location.hash.startsWith("#/nowa"));
    const d = await page.evaluate(() => RIWUI.Form.draft);
    check("PZ z kwitu: zakup, dostawca, towar, tonaż z wagi (24,840 t, wpis ręczny masy)", d.type === "ZAKUP" && d.purchase.supplierId === "pa_lander" && d.purchase.productId === "pr_zr_tow" && d.purchase.weightMode === "manual" && d.purchase.weightManual === "24,840", d.purchase);
    const commit = await page.evaluate(async () => { const F = RIWUI.Form; const dr = JSON.parse(JSON.stringify(F.draft)); dr.purchase.qty = "60"; dr.purchase.price = "95"; dr.purchase.unit = "MP"; dr.transport.mode = "none"; return RIWUI.Store.exec("op.commit", { draft: dr }, "test"); });
    if (commit.ok) {
      await page.evaluate(() => { location.hash = "#/wagi"; }); await page.waitForSelector("#wg-display"); await page.waitForTimeout(500);
      st = await S(page); w = st.weighings.find(x => x.id === w.id);
      check("Po zatwierdzeniu PZ i powrocie na ekran wagi kwit jest powiązany z dokumentem", !!w.opId && !!w.opNo && /PZ|ZAK|\//.test(w.opNo), { opNo: w.opNo });
    } else {
      check("Zatwierdzenie dokumentu z kwitu (dane testowe)", false, commit.error || commit.errors);
      await page.evaluate(() => { location.hash = "#/wagi"; }); await page.waitForSelector("#wg-display");
    }
    await closeModals(page);

    /* ---------- tara z pamięci ---------- */
    await simHold(page, 40200); await page.waitForTimeout(300);
    await page.fill("#wg-plate", "SK 12345"); await page.waitForTimeout(900);
    check("Numer z zapamiętaną tarą: opcja ważenia jednorazowego", await page.isVisible("#wg-tare"));
    await page.check("#wg-tare"); await page.waitForTimeout(700);
    await page.click("#wg-first"); await page.waitForSelector("#wg-card");
    st = await S(page);
    const t2 = st.weighings.find(x => x.plate === "SK 12345" && x.id !== w.id);
    check("Ważenie z tarą z pamięci: kwit od razu zamknięty, netto 25 200", t2 && t2.status === "CLOSED" && t2.net === 25200 && t2.w2.src === "tare", t2);
    await closeModals(page);

    /* ---------- wpis ręczny z powodem, anulowanie ---------- */
    await page.fill("#wg-plate", "ESI 55555"); await page.selectOption("#wg-dir", "OUT"); await page.waitForTimeout(300);
    await page.click("#wg-manual"); await page.waitForSelector("#wm-kg");
    await page.fill("#wm-kg", "14 700"); await page.fill("#wm-why", "x"); await page.click("#wm-ok");
    check("Wpis ręczny: powód wymagany", /powód/.test(await page.textContent("#wm-msg")));
    await page.fill("#wm-why", "awaria miernika — test"); await page.click("#wm-ok"); await page.waitForTimeout(400);
    st = await S(page);
    const mn = st.weighings.find(x => x.plate === "ESI 55555");
    check("Wpis ręczny zapisany (wydanie, źródło „wpis ręczny”, powód), oznaczenie R w rejestrze", mn && mn.direction === "OUT" && mn.w1.src === "manual" && mn.w1.kg === 14700 && /awaria/.test(mn.w1.reason) && /R/.test(await page.textContent(`[data-kw="${mn.id}"] td`)), mn);
    await page.click(`[data-kw="${mn.id}"]`); await page.waitForSelector("#kc-cancel");
    await page.click("#kc-cancel"); await page.waitForSelector(".scrim input, .scrim textarea");
    const inpSel = (await page.$(".scrim:last-child input.ctrl")) ? ".scrim:last-child input.ctrl" : ".scrim:last-child textarea";
    await page.fill(inpSel, "pomyłka w numerze"); await page.click(".scrim:last-child .btn.danger");
    await page.waitForTimeout(400);
    st = await S(page);
    check("Anulowanie z powodem: kwit zostaje w rejestrze ze statusem „Anulowany”", st.weighings.find(x => x.id === mn.id).status === "CANCELLED" && st.audit.some(a => a.entity === "weighing" && a.entityId === mn.id && /anulowanie/.test(a.action)));
    await closeModals(page);

    /* ---------- Excel ---------- */
    const [xl] = await Promise.all([page.waitForEvent("download"), page.click("#wg-xlsx")]);
    check("Excel: plik kwitów", /kwity_wagowe_2026-12-04\.xls/.test(xl.suggestedFilename()), xl.suggestedFilename());

    /* ---------- telefon ---------- */
    const c2 = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, locale: "pl-PL" });
    await c2.addInitScript(init);
    const p2 = await c2.newPage(); watch(p2);
    await p2.goto(URL); await p2.waitForSelector("#landing", { timeout: 20000 });
    await p2.click(".land-cta [data-land=login]"); await p2.fill("#lg-login", "adrian.wojciechowski@resinvest.group"); await p2.fill("#lg-pass", "demo1234"); await p2.click("#lg-submit");
    await p2.waitForSelector("#demo-ribbon", { timeout: 20000 });
    await p2.evaluate(() => { location.hash = "#/wagi"; }); await p2.waitForSelector("#wg-display");
    check("Telefon: ekran wagi bez przewijania strony w bok", await p2.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    check("Magazynier: ważenie tak, wpis ręczny i konfiguracja wag nie", await p2.isVisible("#wg-first") && !(await p2.$("#wg-manual")) && !(await p2.$("#wg-cfg")));
    await c2.close();

    /* ---------- języki ---------- */
    for (const [lang, label] of [["en", "Weighbridge and weighing slips"], ["cs", "Váha a vážní lístky"]]) {
      await page.evaluate(l => localStorage.setItem("riw.demo2v1.lang", l), lang);
      await page.reload(); await page.waitForTimeout(1500);
      if (await page.$("#landing")) { await page.evaluate(() => document.querySelector('[data-land="login"]').click()); await page.waitForSelector("#lg-login", { state: "visible", timeout: 5000 }); }
      if (await page.$("#lg-login")) { await page.fill("#lg-login", "magazyn@resinvest.group"); await page.fill("#lg-pass", "demo1234"); await page.click("#lg-submit"); await page.waitForTimeout(1500); }
      const navTxt = await page.evaluate(() => { const n = document.querySelector('.nav-item[data-nav="wagi"]'); return n ? n.textContent : ""; });
      check(`Menu po ${lang === "en" ? "angielsku" : "czesku"}: „${label}”`, navTxt.includes(label), navTxt);
    }
    await page.evaluate(() => localStorage.setItem("riw.demo2v1.lang", "pl"));
    check("Konsola bez błędów", errors.length === 0, errors.slice(0, 5));
  } catch (e) {
    console.error(e); results.push(false);
  } finally { await browser.close(); }
  const failed = results.filter(x => !x).length;
  console.log(`\n${results.length - failed}/${results.length} testów zaliczonych`);
  process.exit(failed ? 1 : 0);
})();
