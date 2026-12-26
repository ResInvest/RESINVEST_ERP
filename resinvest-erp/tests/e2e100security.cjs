/* Testy E2E logowania dwuetapowego (serwer + Chromium): włączenie w „Mój profil” z odczytem kodu QR z ekranu,
   kody zapasowe, logowanie z kodem i bez, telefon, reset przez administratora na liście użytkowników.
   Dane testowe zostają w folderze tymczasowym systemu (riw-e2e-2fa-…).
   Uruchomienie (po npm run build):  node tests/e2e100security.cjs */
"use strict";
const path = require("path"), fs = require("fs"), os = require("os"), net = require("net");
const { spawn } = require("child_process");
const { pathToFileURL } = require("url");
const { chromium } = require("playwright");
const ROOT = path.resolve(__dirname, ".."), jsQR = require("../app/vendor/jsQR.js");
const ADMIN = "magazyn@resinvest.group", PW = "Biomasa-2026-xyz";
const results = [], errors = [];
const check = (name, cond, detail) => { results.push(!!cond); console.log(`${cond ? "✔" : "✘"} ${name}${!cond && detail !== undefined ? "  → " + JSON.stringify(detail) : ""}`); };

(async () => {
  const { codeAt, STEP_SECONDS } = await import(pathToFileURL(path.join(ROOT, "server", "totp.mjs")).href);
  const step = () => Math.floor(Date.now() / 1000 / STEP_SECONDS);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "riw-e2e-2fa-"));
  const port = await new Promise(ok => { const s = net.createServer(); s.listen(0, "127.0.0.1", () => { const p = s.address().port; s.close(() => ok(p)); }); }), BASE = `http://127.0.0.1:${port}`;
  const cfg = path.join(dir, "server.config.json"); fs.writeFileSync(cfg, JSON.stringify({ port, host: "127.0.0.1", dataDir: path.join(dir, "data") }));
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(EMAIL_|SMTP_|APP_URL|RIW_|DB_|DATABASE_)/.test(k)));
  const proc = spawn(process.execPath, ["--disable-warning=ExperimentalWarning", path.join(ROOT, "server", "riw-server.mjs")], { env: Object.assign(env, { RIW_CONFIG: cfg, EMAIL_TRANSPORT: "file", APP_URL: BASE }), stdio: "ignore" });
  const browser = await chromium.launch();
  try {
    for (let i = 0; i < 100; i++) { try { if ((await fetch(BASE + "/api/health")).ok) break; } catch (e) { /* start */ } await new Promise(r => setTimeout(r, 100)); }
    const post = (p, b, cookie) => fetch(BASE + p, { method: "POST", headers: Object.assign({ "Content-Type": "application/json", "X-RIW": "1" }, cookie ? { cookie } : {}), body: JSON.stringify(b) });
    check("Serwer skonfigurowany", (await post("/api/setup", { name: "Administrator", email: ADMIN, password: PW, sample: true })).ok);
    const open = async (opts = {}) => {
      const ctx = await browser.newContext(Object.assign({ viewport: { width: 1366, height: 900 }, locale: "pl-PL" }, opts));
      await ctx.addInitScript(() => { try { localStorage.setItem("riw.lang", "pl"); localStorage.setItem("riw.intro", "0"); } catch (e) { /* tryb prywatny */ } });
      const page = await ctx.newPage(); page.on("pageerror", e => errors.push(e.message));
      page.on("console", m => { if (m.type() === "error" && !/40[013]|Failed to load resource/.test(m.text())) errors.push(m.text()); });
      await page.goto(BASE); await page.waitForTimeout(300); await page.keyboard.press("Escape").catch(() => {}); await page.waitForSelector("#lg-login", { timeout: 20000 }); return page;
    };
    const login = async (page, pw = PW) => { await page.fill("#lg-login", ADMIN); await page.fill("#lg-pass", pw); await page.click("#lg-submit"); };
    const inside = page => page.waitForSelector("#lg-login", { state: "detached", timeout: 15000 }).then(() => page.waitForSelector(".nav-item", { state: "attached", timeout: 5000 })).then(() => true, () => false);

    const page = await open(); check("Pole kodu ukryte przed podaniem hasła", !(await page.isVisible("#lg-otp")));
    await login(page); check("Bez logowania dwuetapowego — samo hasło", await inside(page));
    await page.goto(BASE + "/#/profil"); await page.waitForSelector("#pf-2fa-on"); check("Profil: stan „wyłączone”", /wyłączone/.test(await page.textContent("#pf-2fa-state")));
    await page.click("#pf-2fa-on"); await page.fill("#tfa-pw", "zle-haslo"); await page.click("[data-yes]"); await page.waitForSelector("#tfa-msg:not(.hidden)");
    check("Złe hasło — komunikat, okno zostaje", (await page.textContent("#tfa-msg")).trim().length > 5);
    await page.fill("#tfa-pw", PW); await page.click("[data-yes]"); await page.waitForSelector("#tfa-qr svg");
    // odczyt kodu QR z obrazu na ekranie — tak jak telefon
    const px = await page.evaluate(async () => {
      const svg = document.querySelector("#tfa-qr svg"), img = new Image(), c = document.createElement("canvas"); c.width = c.height = 520;
      await new Promise((ok, no) => { img.onload = ok; img.onerror = no; img.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(new XMLSerializer().serializeToString(svg)); });
      const g = c.getContext("2d"); g.fillStyle = "#fff"; g.fillRect(0, 0, 520, 520); g.drawImage(img, 10, 10, 500, 500); return Array.from(g.getImageData(0, 0, 520, 520).data);
    });
    const qr = jsQR(new Uint8ClampedArray(px), 520, 520), secret = qr && new URL(qr.data).searchParams.get("secret");
    check("Kod QR z ekranu daje ten sam klucz co tekst", secret && secret === (await page.textContent("#tfa-secret")).replace(/\s/g, ""), qr && qr.data);
    if (process.env.SHOT) await page.screenshot({ path: path.join(process.env.SHOT, "2fa-qr.png") });
    await page.fill("#tfa-code", codeAt(secret, step() - 1)); await page.click("[data-yes]"); await page.waitForSelector("pre.tfa-codes");
    const codes = (await page.textContent("pre.tfa-codes")).trim().split(/\s+/); check("Osiem kodów zapasowych", codes.length === 8, codes.length);
    await page.click("[data-yes]"); await page.waitForSelector("#pf-2fa-off"); check("Profil: stan „włączone”", /włączone/.test(await page.textContent("#pf-2fa-state")));

    const phone = await open({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    await login(phone); await phone.waitForSelector("#lg-otp", { state: "visible" }); check("Telefon: po haśle prośba o kod", true);
    check("Telefon: bez przewijania w bok", await phone.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    if (process.env.SHOT) await phone.screenshot({ path: path.join(process.env.SHOT, "2fa-telefon.png") });
    await phone.fill("#lg-otp", "000000"); await phone.click("#lg-submit"); await phone.waitForTimeout(800); check("Zły kod — brak wejścia", await phone.isVisible("#lg-otp"));
    await phone.fill("#lg-otp", codeAt(secret, step())); await phone.click("#lg-submit"); check("Dobry kod — wejście do programu", await inside(phone));
    const spare = await open(); await login(spare); await spare.waitForSelector("#lg-otp", { state: "visible" }); await spare.fill("#lg-otp", codes[0]); await spare.click("#lg-submit"); check("Kod zapasowy — wejście do programu", await inside(spare));

    // drugi administrator resetuje logowanie dwuetapowe
    const lg = await post("/api/auth/login", { login: ADMIN, password: PW, otp: codes[1] }), ck = lg.headers.get("set-cookie").split(";")[0];
    const whId = (await (await fetch(BASE + "/api/state", { headers: { cookie: ck } })).json()).state.warehouses[0].id;
    const nu = await (await post("/api/users", { rec: { name: "Drugi Administrator", email: "drugi@resinvest.group", role: "admin", whId }, password: "Tymczasowe-77" }, ck)).json(); check("Konto drugiego administratora", nu.res && nu.res.ok, nu);
    const l2 = await post("/api/auth/login", { login: "drugi@resinvest.group", password: "Tymczasowe-77" }), c2 = l2.headers.get("set-cookie").split(";")[0]; await post("/api/auth/password", { old: "Tymczasowe-77", new: "Wlasne-Haslo-88" }, c2);
    const adm = await open(); await adm.fill("#lg-login", "drugi@resinvest.group"); await adm.fill("#lg-pass", "Wlasne-Haslo-88"); await adm.click("#lg-submit"); await inside(adm);
    const id = (await (await fetch(BASE + "/api/state", { headers: { cookie: c2 } })).json()).state.users.find(u => u.login === ADMIN || u.email === ADMIN).id;
    await adm.goto(BASE + "/#/uzytkownicy"); await adm.waitForSelector(`[data-u2fa="${id}"]:not(.hidden)`, { timeout: 10000 });
    check("Lista użytkowników: przycisk resetu tylko przy koncie z włączonym drugim etapem", (await adm.$$("[data-u2fa]:not(.hidden)")).length === 1);
    await adm.click(`[data-u2fa="${id}"]`); await adm.waitForSelector(".modal [data-yes]"); await adm.click(".modal [data-yes]"); await adm.waitForSelector(`[data-u2fa="${id}"].hidden`, { state: "attached", timeout: 10000 });
    const again = await open(); await login(again); check("Po resecie — samo hasło wystarcza", await inside(again));

    check("Konsola bez błędów", !errors.length, errors.slice(0, 4));
  } catch (e) { check("Przebieg testu", false, e.message); }
  await browser.close(); proc.kill(); await new Promise(r => proc.once("exit", r));
  const bad = results.filter(x => !x).length; console.log(`\n${results.length - bad}/${results.length} OK`); process.exit(bad ? 1 : 0);
})();
