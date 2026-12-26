/* Bezpieczeństwo danych 1.0.0: kopie (kontrola, szyfrowanie), przywracanie, blokada folderu danych, logowanie dwuetapowe,
   hasło startowe tylko na komputerze serwera, serwer pośredniczący, HTTPS, zamykanie połączeń po wylogowaniu. */
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, writeFileSync, readdirSync, copyFileSync, statSync, utimesSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { createRequire } from "node:module";
import { networkInterfaces } from "node:os";
import { X509Certificate } from "node:crypto";
import https from "node:https";
import http from "node:http";
import { DatabaseSync } from "node:sqlite";
import { tmp, runNode, startServer, client, dropAll } from "./support/helpers.mjs";
import { codeAt, verifyCode, base32, fromBase32, STEP_SECONDS } from "../server/totp.mjs";
import { encryptFile, decryptFile, isEncrypted, ENC_OVERHEAD } from "../server/backup-crypto.mjs";
import { createClientInfo, parseProxies } from "../server/http/client-info.mjs";
import { serverNames } from "../server/tls-setup.mjs";

const require = createRequire(import.meta.url);
const ADMIN = "magazyn@resinvest.group", START = "Admin1234", OWN = "Biomasa-2026-xyz";
const INIT = { initialAdmin: { email: ADMIN, name: "Administrator", password: START } };
after(dropAll);
const lanIp = () => (Object.values(networkInterfaces()).flat().find(n => n && n.family === "IPv4" && !n.internal) || {}).address;
/** Serwer z kontem startowym i ustawionym własnym hasłem; zwraca zalogowanego klienta. */
async function ready(env = {}, over = {}) {
  const dir = tmp("sec"), srv = await startServer(dir, env, Object.assign({}, INIT, over)); assert.ok(srv.up, srv.logs());
  const c = client(srv.base);
  assert.equal((await c.login(ADMIN, START)).data.mustChange, true);
  assert.equal((await c.post("/api/auth/password", { old: START, new: OWN })).status, 200);
  return { dir, srv, c };
}
const now = () => Math.floor(Date.now() / 1000 / STEP_SECONDS);

/* ---------------- moduły ---------------- */
test("TOTP: wektory testowe RFC 6238, okno ±30 s, kod jednorazowy", () => {
  const s = base32(Buffer.from("12345678901234567890"));
  for (const [t, code] of [[59, "287082"], [1111111109, "081804"], [1111111111, "050471"], [1234567890, "005924"], [2000000000, "279037"], [20000000000, "353130"]]) assert.equal(codeAt(s, Math.floor(t / 30)), code);
  assert.equal(fromBase32(s).toString(), "12345678901234567890");
  const T = 1234567890000, step = Math.floor(T / 30000);
  assert.equal(verifyCode(s, codeAt(s, step - 1), -1, T), step - 1); assert.equal(verifyCode(s, codeAt(s, step + 1), -1, T), step + 1);
  assert.equal(verifyCode(s, codeAt(s, step - 2), -1, T), null); assert.equal(verifyCode(s, codeAt(s, step), step, T), null, "drugi raz ten sam kod");
  for (const x of ["", null, "12345", "abcdef", "1234567"]) assert.equal(verifyCode(s, x, -1, T), null);
});
test("koder QR: niezależny dekoder odczytuje klucz logowania dwuetapowego", () => {
  const Q = require("../app/src/qr.js"), jsQR = require("../app/vendor/jsQR.js");
  for (const text of ["RIC", "otpauth://totp/ResInvest%20ERP:magazyn%40resinvest.group?secret=JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP&issuer=ResInvest%20ERP&algorithm=SHA1&digits=6&period=30", "x".repeat(213)]) {
    const m = Q.matrix(text), k = 4, n = (m.length + 8) * k, d = new Uint8ClampedArray(n * n * 4).fill(255);
    m.forEach((row, r) => row.forEach((v, c) => { if (v) for (let a = 0; a < k; a++) for (let b = 0; b < k; b++) d.fill(0, (((r + 4) * k + a) * n + (c + 4) * k + b) * 4, (((r + 4) * k + a) * n + (c + 4) * k + b) * 4 + 3); }));
    assert.equal(jsQR(d, n, n).data, text);
  }
  assert.throws(() => Q.matrix("x".repeat(214)));
});
test("szyfrowanie kopii: odczyt tym samym kluczem, zmieniony plik i zły klucz odrzucone", () => {
  const d = tmp("enc"), a = join(d, "a"), e = join(d, "a.enc"), o = join(d, "o"), body = Buffer.from("zawartość ".repeat(5000));
  writeFileSync(a, body); encryptFile(a, e, "klucz-1");
  assert.equal(statSync(e).size, body.length + ENC_OVERHEAD); assert.ok(isEncrypted(e)); assert.ok(!isEncrypted(a));
  assert.ok(!readFileSync(e).includes(Buffer.from("zawartość")));
  decryptFile(e, o, "klucz-1"); assert.deepEqual(readFileSync(o), body);
  assert.throws(() => decryptFile(e, join(d, "x"), "klucz-2"), /błędny klucz/); assert.throws(() => decryptFile(e, join(d, "x"), ""), /BACKUP_KEY/);
  const b = readFileSync(e); b[b.length >> 1] ^= 1; writeFileSync(e, b);
  assert.throws(() => decryptFile(e, join(d, "x"), "klucz-1"), /zmieniony lub uszkodzony/); assert.ok(!existsSync(join(d, "x")));
});
test("serwer pośredniczący: nagłówki X-Forwarded-* tylko od zaufanego adresu", () => {
  const req = (remote, headers) => ({ socket: { remoteAddress: remote }, headers: Object.assign({ host: "wew:8080" }, headers) });
  const H = { "x-forwarded-for": "8.8.8.8, 10.1.1.7", "x-forwarded-proto": "https", "x-forwarded-host": "erp.firma.pl" };
  const none = createClientInfo({}), px = createClientInfo({ proxies: parseProxies("127.0.0.1, 10.0.0.5") });
  assert.equal(none.ipOf(req("::ffff:10.0.0.9", H)), "10.0.0.9"); assert.equal(none.originOf(req("10.0.0.9", H)), "http://wew:8080");
  assert.equal(px.ipOf(req("10.0.0.9", H)), "10.0.0.9", "adres spoza listy — nagłówki ignorowane");
  assert.equal(px.ipOf(req("::ffff:127.0.0.1", H)), "10.1.1.7", "wpis dodany przez pośrednika, nie przez klienta");
  assert.equal(px.originOf(req("127.0.0.1", H)), "https://erp.firma.pl");
  assert.equal(px.isLocal(req("127.0.0.1", H)), false); assert.equal(px.isLocal(req("127.0.0.1", {})), false, "pośrednik bez X-Forwarded-For nie udaje komputera serwera");
  assert.equal(none.isLocal(req("127.0.0.1", {})), true); assert.equal(none.isLocal(req("192.0.2.4", {})), false);
  assert.equal(px.ipOf(req("127.0.0.1", { "x-forwarded-for": "10.1.1.7:51000" })), "10.1.1.7");
  assert.throws(() => parseProxies("proxy.firma.pl"), /adresy IP/);
});

/* ---------------- kopie i przywracanie ---------------- */
test("--restore (SQLite): zły plik odrzucony bez zmian, dobra kopia przywrócona razem z zachowaniem bieżącej bazy", async () => {
  const { dir, srv, c } = await ready(); const env = { RIW_DATA: dir };
  const bk = (await c.post("/api/backups")).data; assert.ok(bk.ok); const file = join(dir, "backups", bk.name);
  assert.deepEqual(readdirSync(join(dir, "backups")).filter(f => /-(wal|shm)$/.test(f)), [], "kontrola kopii nie zostawia plików pomocniczych");
  assert.equal((await c.cmd("master.save", { kind: "partners", rec: { name: "Tartak po kopii", role: "supplier", kind: "firma", active: true } })).data.res.ok, true);
  const rev = (await c.get("/api/state")).data.state.rev;
  const busy = runNode(["server/riw-server.mjs", "--restore", file], { env });
  assert.equal(busy.code, 1); assert.match(busy.err, /pracuje na tym folderze/);
  await srv.stop("SIGKILL");                                      // awaria: część danych tylko w pliku -wal
  const check = () => JSON.parse(runNode(["server/riw-server.mjs", "--check"], { env }).out);
  const junk = join(dir, "smiec.sqlite"); writeFileSync(junk, "to nie jest baza".repeat(500));
  const other = join(dir, "inna.sqlite"); { const x = new DatabaseSync(other); x.exec("CREATE TABLE x(a)"); x.close(); }
  const cut = join(dir, "uciety.sqlite"); writeFileSync(cut, readFileSync(file).subarray(0, 60000));
  const forged = join(dir, "zmieniona.sqlite"); copyFileSync(file, forged); { const x = new DatabaseSync(forged); x.exec("UPDATE state SET json = replace(json, 'Zabrze', 'Zabrzy')"); x.close(); }
  for (const bad of [junk, other, cut, forged, join(dir, "brak.sqlite")]) {
    const r = runNode(["server/riw-server.mjs", "--restore", bad], { env });
    assert.equal(r.code, 1, bad); assert.match(r.err, /baza bez zmian/); assert.equal(check().rev, rev, bad); assert.equal(check().ok, true);
  }
  const ok = runNode(["server/riw-server.mjs", "--restore", file], { env }); assert.equal(ok.code, 0, ok.err + ok.out);
  assert.ok(check().rev < rev);
  const kept = readdirSync(join(dir, "backups")).find(f => /pre-restore\.sqlite$/.test(f)), k = new DatabaseSync(join(dir, "backups", kept), { readOnly: true });
  assert.equal(k.prepare("SELECT rev FROM state").get().rev, rev, "zachowana baza zawiera także zmiany z pliku -wal"); k.close();
  const l = new DatabaseSync(join(dir, "resinvest.sqlite")); assert.equal(l.prepare("SELECT COUNT(*) AS n FROM sessions").get().n, 0, "sesje z dnia kopii nie ożywają"); l.close();
  assert.deepEqual(readdirSync(dir).filter(f => /restore-check|\.nowa$/.test(f)), []);
  // powrót: zachowaną bazę też da się przywrócić
  assert.equal(runNode(["server/riw-server.mjs", "--restore", join(dir, "backups", kept)], { env }).code, 0); assert.equal(check().rev, rev);
});
test("uszkodzona bieżąca baza: kopię nadal da się przywrócić, uszkodzony plik zostaje zachowany", async () => {
  const { dir, srv, c } = await ready(); const file = join(dir, "backups", (await c.post("/api/backups")).data.name); await srv.stop();
  const f = join(dir, "resinvest.sqlite"), b = readFileSync(f); b.fill(0xff, 0, 8192); writeFileSync(f, b);
  const r = runNode(["server/riw-server.mjs", "--restore", file], { env: { RIW_DATA: dir } }); assert.equal(r.code, 0, r.err + r.out);
  assert.deepEqual(readFileSync(join(dir, "backups", readdirSync(join(dir, "backups")).find(x => /pre-restore/.test(x)))), b);
});
test("druga kopia w folderze firmy: zaszyfrowana kluczem BACKUP_KEY, odczyt i przywrócenie; ponowne ustawienie klucza odrzucone", async () => {
  const share = tmp("share"), { dir, srv, c } = await ready(); await srv.stop();
  const k = runNode(["server/riw-server.mjs", "--backup-key"], { env: { RIW_DATA: dir } }); assert.equal(k.code, 0, k.err); assert.match(k.out, /RIWK-[\w-]{43}/);
  assert.equal(runNode(["server/riw-server.mjs", "--backup-key"], { env: { RIW_DATA: dir } }).code, 1);
  mkdirSync(join(dir, "skany", "SKANY MAJ 2026"), { recursive: true }); writeFileSync(join(dir, "skany", "SKANY MAJ 2026", "wz.jpg"), "obraz dokumentu");
  const env = { RIW_DATA: dir, BACKUP_COPY_TO: share };
  assert.equal(runNode(["server/riw-server.mjs", "--backup-now"], { env }).code, 0);
  const enc = readdirSync(share).find(f => /\.sqlite\.enc$/.test(f)); assert.ok(enc); assert.ok(!readdirSync(share).some(f => /\.sqlite$/.test(f)));
  assert.ok(!readFileSync(join(share, enc)).includes(Buffer.from("SQLite format")));
  assert.deepEqual(readdirSync(join(share, "skany", "SKANY MAJ 2026")), ["wz.jpg.enc"]);
  assert.equal(runNode(["server/riw-server.mjs", "--decrypt", join(share, "skany", "SKANY MAJ 2026", "wz.jpg.enc"), join(share, "wz.jpg")], { env }).code, 0);
  assert.equal(readFileSync(join(share, "wz.jpg"), "utf8"), "obraz dokumentu");
  assert.equal(runNode(["server/riw-server.mjs", "--restore", join(share, enc)], { env }).code, 0);
  const bad = runNode(["server/riw-server.mjs", "--restore", join(share, enc)], { env: Object.assign({}, env, { BACKUP_KEY: "inny" }) }); assert.equal(bad.code, 1); assert.match(bad.err, /błędny klucz/);
  void c;
});
test("jeden serwer na folder danych — drugi (na innym porcie) nie startuje; po awarii pierwszego blokada znika", async () => {
  const dir = tmp("lock"), a = await startServer(dir, {}, INIT); assert.ok(a.up);
  const b = await startServer(dir, {}, INIT); assert.equal(b.up, false); assert.equal(await b.exited, 2);
  await a.stop("SIGKILL");
  const d = await startServer(dir, {}, INIT); assert.ok(d.up, d.logs()); await d.stop();
});
test("dzienniki tekstowe starsze niż rok są usuwane, audyt nie", async () => {
  const { Store, loadConfig } = await import("../server/core.mjs"); const dir = tmp("logs"); mkdirSync(join(dir, "logs"));
  for (const n of ["server-2020-01-01.log", "server-2099-01-01.log", "inny.log"]) writeFileSync(join(dir, "logs", n), "x");
  const s = new Store(Object.assign(loadConfig({ dataDir: dir }), { database: { driver: "sqlite" } })); s.pruneLogs(); s.close();
  assert.deepEqual(readdirSync(join(dir, "logs")).sort(), ["inny.log", "server-2099-01-01.log"]);
});

/* ---------------- logowanie ---------------- */
test("hasło startowe i pierwsza konfiguracja tylko z komputera serwera; po zmianie hasła logowanie z sieci działa", async () => {
  const dir = tmp("first"), srv = await startServer(dir, { TRUSTED_PROXIES: "127.0.0.1" }, INIT), c = client(srv.base), lan = { "x-forwarded-for": "192.0.2.10" };
  const try1 = await c.post("/api/auth/login", { login: ADMIN, password: START }, lan);
  assert.equal(try1.status, 401); assert.equal(try1.data.code, "LOCAL_ONLY"); assert.equal(c.cookie(), "");
  const local = { "x-forwarded-for": "127.0.0.2" };
  assert.equal((await c.post("/api/auth/login", { login: ADMIN, password: START }, local)).status, 200);
  assert.equal((await c.post("/api/auth/password", { old: START, new: OWN }, local)).status, 200);
  assert.equal((await client(srv.base).post("/api/auth/login", { login: ADMIN, password: OWN }, lan)).status, 200);
  assert.equal((await client(srv.base).post("/api/auth/login", { login: ADMIN, password: START }, lan)).data.code, "BAD");
  await srv.stop();
  const e = await startServer(tmp("setup"), { TRUSTED_PROXIES: "127.0.0.1" }), body = { name: "Jan Testowy", email: "jan@resinvest.group", password: OWN };
  assert.equal((await client(e.base).post("/api/setup", body, lan)).data.code, "LOCAL_ONLY");
  assert.equal((await client(e.base).post("/api/setup", body, local)).status, 200); await e.stop();
});
test("adres własny serwera w sieci też jest „komputerem serwera”", { skip: !lanIp() }, async () => {
  const srv = await startServer(tmp("own"), { RIW_HOST: "0.0.0.0" }, INIT);
  assert.equal((await client(`http://${lanIp()}:${srv.port}`).login(ADMIN, START)).status, 200);
  const ready = () => runNode(["server/riw-server.mjs", "--data", srv.dir || tmp("wr"), "--port", String(srv.port), "--wait-ready", "1"]).code;
  assert.equal(ready(), 0); await srv.stop(); assert.equal(ready(), 1, "--wait-ready: serwer nie odpowiada");
});
test("logowanie dwuetapowe: włączenie, kod, powtórka, kod zapasowy, blokada, reset przez administratora i z konsoli", async () => {
  const { dir, srv, c } = await ready();
  assert.equal((await c.post("/api/auth/2fa/start", { password: "zle" })).status, 400);
  const st = (await c.post("/api/auth/2fa/start", { password: OWN })).data; assert.match(st.uri, /^otpauth:\/\/totp\/ResInvest/);
  assert.equal((await c.get("/api/auth/2fa")).data.on, false, "samo pobranie klucza niczego nie włącza");
  assert.equal((await client(srv.base).login(ADMIN, OWN)).status, 200);
  assert.equal((await c.post("/api/auth/2fa/enable", { code: "000000" })).status, 400);
  const en = (await c.post("/api/auth/2fa/enable", { code: codeAt(st.secret, now() - 1) })).data; assert.equal(en.recovery.length, 8);
  const d = client(srv.base), log = (otp, pw = OWN) => d.post("/api/auth/login", { login: ADMIN, password: pw, otp });
  let r = await log(); assert.equal(r.status, 401); assert.equal(r.data.code, "TOTP"); assert.equal(d.cookie(), "", "bez kodu nie ma sesji");
  assert.equal((await log(undefined, "zle-haslo")).data.code, "BAD", "złe hasło nie ujawnia drugiego etapu");
  const code = codeAt(st.secret, now()); assert.equal((await log(code)).status, 200); assert.equal((await log(code)).status, 401, "podejrzany kod nie zadziała drugi raz");
  assert.equal((await log(en.recovery[0].toLowerCase())).status, 200); assert.equal((await log(en.recovery[0])).status, 401, "kod zapasowy jednorazowy");
  assert.equal((await c.get("/api/auth/2fa")).data.recoveryLeft, 7);
  for (let i = 0; i < 4; i++) await log("111111"); assert.equal((await log(codeAt(st.secret, now() + 1))).data.code, "LOCKED", "zgadywanie kodu blokuje konto");
  const secret = JSON.stringify((await c.get("/api/state")).data) + JSON.stringify((await c.get("/api/users/accounts")).data); assert.ok(!secret.includes(st.secret));
  // drugie konto: reset przez administratora
  const nu = (await c.post("/api/users", { rec: { name: "Ewa Test", email: "ewa@resinvest.group", role: "obserwator", whId: (await c.get("/api/state")).data.state.warehouses[0].id }, password: "Tymczasowe-77" })).data.res; assert.ok(nu.ok, JSON.stringify(nu));
  const e = client(srv.base); await e.login("ewa@resinvest.group", "Tymczasowe-77"); await e.post("/api/auth/password", { old: "Tymczasowe-77", new: "Wlasne-Haslo-88" });
  const es = (await e.post("/api/auth/2fa/start", { password: "Wlasne-Haslo-88" })).data; assert.equal((await e.post("/api/auth/2fa/enable", { code: codeAt(es.secret, now()) })).status, 200);
  assert.equal((await e.post("/api/users/2fa-reset", { userId: "u_admin" })).status, 403);
  assert.equal((await c.get("/api/users/accounts")).data.accounts[nu.rec.id].twoFactor, true);
  assert.equal((await c.post("/api/users/2fa-reset", { userId: nu.rec.id })).status, 200);
  assert.equal((await e.get("/api/state")).status, 401, "reset kończy sesje"); assert.equal((await e.login("ewa@resinvest.group", "Wlasne-Haslo-88")).status, 200);
  const codes = (await c.get("/api/state")).data.state.audit.map(a => a.code); for (const x of ["TWO_FACTOR_ENABLED", "TWO_FACTOR_RESET"]) assert.ok(codes.includes(x), x);
  await srv.stop();
  assert.equal(runNode(["server/riw-server.mjs", "--reset-2fa", ADMIN], { env: { RIW_DATA: dir } }).code, 0);
  assert.equal(runNode(["server/riw-server.mjs", "--reset-password", ADMIN], { env: { RIW_DATA: dir } }).code, 0);
});
test("zgadywanie obecnego hasła w otwartej sesji jest ograniczone; pobranie kopii trafia do audytu", async () => {
  const { srv, c } = await ready();
  const n = (await c.post("/api/backups")).data.name; assert.equal((await c.get("/api/backups/" + n)).status, 200);
  assert.ok((await c.get("/api/state")).data.state.audit.some(a => a.code === "BACKUP_DOWNLOADED"));
  for (let i = 0; i < 5; i++) assert.equal((await c.post("/api/auth/password", { old: "zle" + i, new: "Nowe-Haslo-99" })).status, 400);
  assert.equal((await c.post("/api/auth/password", { old: OWN, new: "Nowe-Haslo-99" })).status, 429); await srv.stop();
});
test("połączenie na żywo (SSE) kończy się po wylogowaniu, zmianie hasła i wygaśnięciu sesji — bez przedłużania jej", async () => {
  const { srv, c } = await ready();
  const open = cookie => new Promise((ok, no) => { const q = http.get(srv.base + "/api/events", { headers: { cookie } }, res => { const p = { ended: false }; res.on("data", () => {}); res.on("close", () => { p.ended = true; }); ok(p); }); q.on("error", no); });
  const wait = async f => { for (let i = 0; i < 40 && !f(); i++) await new Promise(r => setTimeout(r, 50)); return f(); };
  const d = client(srv.base); await d.login(ADMIN, OWN);
  const mine = await open(c.cookie()), other = await open(d.cookie());
  assert.equal((await c.post("/api/auth/password", { old: OWN, new: "Nowe-Haslo-99" })).status, 200);
  assert.ok(await wait(() => other.ended), "inne sesje po zmianie hasła"); assert.equal(mine.ended, false);
  const ck = c.cookie(); await c.post("/api/auth/logout"); assert.ok(await wait(() => mine.ended), "po wylogowaniu"); void ck; await srv.stop();
});

/* ---------------- HTTPS i serwer pośredniczący ---------------- */
test("serwer za pośrednikiem HTTPS: zapis działa, ciasteczko Secure, obce pochodzenie odrzucone", async () => {
  const srv = await startServer(tmp("px"), { TRUSTED_PROXIES: "127.0.0.1" }, INIT), c = client(srv.base);
  const H = { "x-forwarded-for": "127.0.0.2", "x-forwarded-proto": "https", "x-forwarded-host": "erp.firma.pl" };
  const post = (origin, h = H) => fetch(srv.base + "/api/auth/login", { method: "POST", headers: Object.assign({ "x-riw": "1", "content-type": "application/json", origin }, h), body: JSON.stringify({ login: ADMIN, password: START }) });
  const r = await post("https://erp.firma.pl"); assert.equal(r.status, 200); assert.match(r.headers.get("set-cookie"), /; Secure/);
  assert.equal((await post("https://zla-strona.pl")).status, 403); await srv.stop(); void c;
  const plain = await startServer(tmp("npx"), {}, INIT);
  const f = await fetch(plain.base + "/api/auth/login", { method: "POST", headers: Object.assign({ "x-riw": "1", "content-type": "application/json", origin: "https://erp.firma.pl" }, H), body: "{}" });
  assert.equal(f.status, 403, "bez TRUSTED_PROXIES nagłówki są ignorowane"); await plain.stop();
});
test("--tls-setup: urząd firmy i certyfikat serwera, HTTPS na tym samym porcie, stare adresy http:// przekierowane", async () => {
  const dir = tmp("tls"), env = { RIW_DATA: dir };
  assert.equal(runNode(["server/riw-server.mjs", "--data", dir, "--tls-setup", "zła nazwa!"]).code, 1);
  const r = runNode(["server/riw-server.mjs", "--data", dir, "--tls-setup", "erp.firma.pl", "192.0.2.77"], { env }); assert.equal(r.code, 0, r.err);
  const caPem = readFileSync(join(dir, "tls", "urzad-ca.crt")), ca = new X509Certificate(caPem), leaf = new X509Certificate(readFileSync(join(dir, "tls", "serwer.crt")));
  assert.ok(ca.ca); assert.ok(!leaf.ca); assert.ok(leaf.verify(ca.publicKey)); assert.ok(leaf.checkIssued(ca)); assert.ok(leaf.checkHost("erp.firma.pl")); assert.ok(leaf.checkIP("192.0.2.77")); assert.equal(leaf.checkHost("bank.pl"), undefined);
  // odnowienie: ten sam urząd, nowy certyfikat serwera
  assert.equal(runNode(["server/riw-server.mjs", "--data", dir, "--tls-setup", "erp.firma.pl"], { env }).code, 0);
  assert.deepEqual(readFileSync(join(dir, "tls", "urzad-ca.crt")), caPem); assert.notEqual(new X509Certificate(readFileSync(join(dir, "tls", "serwer.crt"))).serialNumber, leaf.serialNumber);
  assert.ok(serverNames(["ERP.firma.pl"]).includes("erp.firma.pl"));
  const srv = await startServer(dir, { DB_DRIVER: null }, INIT);
  const call = (path, { method = "GET", body, headers = {}, trust = caPem, servername = "erp.firma.pl" } = {}) => new Promise((ok, no) => { const q = https.request({ host: "127.0.0.1", port: srv.port, servername, ca: trust || undefined, path, method, agent: false, headers: Object.assign({ host: "erp.firma.pl:" + srv.port, "x-riw": "1", "content-type": "application/json" }, headers) }, res => { let t = ""; res.on("data", x => { t += x; }); res.on("end", () => ok({ status: res.statusCode, headers: res.headers, text: t, proto: q.socket.getProtocol && q.socket.getProtocol() })); }); q.on("error", no); q.end(body && JSON.stringify(body)); });
  let h = null; for (let i = 0; i < 50 && !h; i++) { try { h = await call("/api/health"); } catch (e) { await new Promise(x => setTimeout(x, 100)); } }
  assert.ok(h, srv.logs()); assert.equal(h.status, 200); assert.match(h.headers["strict-transport-security"], /max-age/);
  const l = await call("/api/auth/login", { method: "POST", body: { login: ADMIN, password: START }, headers: { origin: "https://erp.firma.pl:" + srv.port } }); assert.equal(l.status, 200, l.text); assert.match(l.headers["set-cookie"][0], /; Secure/);
  const big = await call("/"); assert.equal(big.status, 200); assert.ok(big.text.length > 1e6, "duża strona przez HTTPS");
  await assert.rejects(call("/api/health", { trust: null }), /certificate|self-signed|verify/i);
  const red = await fetch(srv.base + "/#/x", { redirect: "manual" }); assert.equal(red.status, 308); assert.equal(red.headers.get("location"), `https://127.0.0.1:${srv.port}/`);
  assert.equal((await fetch(srv.base + "/api/auth/login", { method: "POST", redirect: "manual", body: "{}" })).status, 308, "hasło nie jest przyjmowane bez szyfrowania");
  await srv.stop();
});
