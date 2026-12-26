/* PostgreSQL 17 z instalatora (server/pg-local.mjs): nowy klaster, przeniesienie danych, ponowna instalacja, wycofanie po błędzie.
   Prawdziwy initdb i postgres 17 z systemu; usługę Windows zastępuje pg_ctl. Wymaga konta root i /usr/lib/postgresql/17
   (postgres nie działa jako root — programy uruchamiane są na koncie „postgres”). Usługę Windows sprawdza test instalatora. */
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, writeFileSync, readFileSync, chmodSync, readdirSync, symlinkSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { createServer } from "node:net";
import { join } from "node:path";
import { tmp, startServer, client, dropAll, runNode } from "./support/helpers.mjs";
import { pgSetup, clusterConfig, freePort, HBA } from "../server/pg-local.mjs";
import { loadConfig, parseEnv, ROOT } from "../server/core.mjs";
import { wanted } from "../tools/fetch-runtime.mjs";

const PG = "/usr/lib/postgresql/17", skip = process.platform !== "linux" || process.getuid() !== 0 || !existsSync(PG + "/bin/initdb") ? "wymaga root i PostgreSQL 17" : false;
const ADMIN = "magazyn@resinvest.group", START = "Admin1234", INIT = { initialAdmin: { email: ADMIN, name: "Administrator", password: START } };
const as = (file, args) => spawnSync("setpriv", ["--reuid=postgres", "--regid=postgres", "--clear-groups", file, ...args], { encoding: "utf8", cwd: "/", stdio: ["ignore", "ignore", "pipe"] });
/** Folder programów bazy, w którym initdb przechodzi na konto postgres. */
function pgRoot(dir) {
  const r = join(dir, "pgsql"); mkdirSync(join(r, "bin"), { recursive: true });
  writeFileSync(join(r, "bin", "initdb"), `#!/bin/sh\nchown -R postgres "$PWD"\nexec setpriv --reuid=postgres --regid=postgres --clear-groups ${PG}/bin/initdb "$@"\n`); chmodSync(join(r, "bin", "initdb"), 0o755);
  symlinkSync(PG + "/bin/postgres", join(r, "bin", "postgres")); return r;
}
const running = [];
function service(calls) {
  let data = "";
  const s = { install: d => { data = d; calls.push("install"); }, protect: () => calls.push("protect"), remove: () => calls.push("remove"),
    start: () => { calls.push("start"); spawnSync("chown", ["-R", "postgres", join(data, "..")]); const r = as(PG + "/bin/pg_ctl", ["-D", data, "-w", "-l", join(data, "start.log"), "-o", "-k ''", "start"]); if (r.status !== 0 && !existsSync(join(data, "postmaster.pid"))) throw new Error("start: " + r.stderr); },
    stop: () => { calls.push("stop"); if (data) as(PG + "/bin/pg_ctl", ["-D", data, "-m", "fast", "-w", "stop"]); } };
  running.push(s); return s;
}
after(async () => { for (const s of running) s.stop(); await dropAll(); });
const cfgOf = dir => Object.assign(loadConfig({ dataDir: join(dir, "dane") }));

test("ustawienia klastra: tylko ten komputer, SCRAM, wybór wolnego portu, dobór plików archiwum", async () => {
  assert.match(clusterConfig(5433), /listen_addresses = '127\.0\.0\.1'/); assert.match(clusterConfig(5433), /port = 5433/); assert.ok(!/trust|0\.0\.0\.0/.test(HBA));
  const s = createServer(); await new Promise(r => s.listen(0, "127.0.0.1", r)); const p = s.address().port;
  assert.notEqual(await freePort(p, p + 20), p); await assert.rejects(freePort(p, p), /Brak wolnego portu/); s.close();
  for (const [f, ok] of [["pgsql/bin/postgres.exe", 1], ["pgsql/bin/icudt67.dll", 1], ["pgsql/bin/wxbase3212u_net_vc_x64_custom.dll", 0], ["pgsql/bin/stackbuilder.exe", 0], ["pgsql/pgAdmin 4/python/x.dll", 0], ["pgsql/lib/plpgsql.dll", 1], ["pgsql/lib/libpq.a", 0], ["pgsql/share/timezone/Europe/Warsaw", 1], ["pgsql/share/locale/de/x.mo", 0], ["pgsql/share/locale/pl/LC_MESSAGES/postgres-17.mo", 1], ["../zly", 0]]) assert.equal(!!wanted(f), !!ok, f);
});
test("instalacja obok istniejących danych SQLite: klaster, przeniesienie danych, ponowna instalacja bez zmian", { skip }, async () => {
  const dir = tmp("pgl"), cfg = cfgOf(dir), calls = []; chmodSync(dir, 0o755); mkdirSync(cfg.dataDir);
  const a = await startServer(cfg.dataDir, { DB_DRIVER: null, DATABASE_URL: null }, INIT), c = client(a.base); assert.ok(a.up, a.logs());
  await c.login(ADMIN, START); await c.post("/api/auth/password", { old: START, new: "Biomasa-2026-xyz" });
  assert.equal((await c.cmd("master.save", { kind: "partners", rec: { name: "Tartak Zabrze", role: "supplier", kind: "firma", active: true } })).data.res.ok, true);
  const rev = (await c.get("/api/state")).data.state.rev; await a.stop();
  const opt = { pgRoot: pgRoot(dir), service: service(calls) };
  const r = await pgSetup(cfg, {}, () => {}, opt); assert.equal(r.code, 0, r.lines.join("\n"));
  const env = parseEnv(readFileSync(join(cfg.dataDir, "server.env"), "utf8")), adm = parseEnv(readFileSync(join(cfg.dataDir + "-DB", "administrator-bazy.env"), "utf8"));
  assert.equal(env.DB_DRIVER, "postgres"); assert.equal(env.DB_HOST, "127.0.0.1"); assert.equal(env.DB_USER, "resinvest_app"); assert.notEqual(env.DB_PASSWORD, adm.PG_ADMIN_PASSWORD);
  for (const secret of [env.DB_PASSWORD, adm.PG_ADMIN_PASSWORD]) { assert.ok(secret.length > 30); assert.ok(!r.lines.join().includes(secret), "hasła nie ma w komunikatach"); }
  assert.deepEqual(readdirSync(cfg.dataDir + "-DB").filter(f => /\.tmp$/.test(f)), [], "plik z hasłem usunięty");
  const b = await startServer(cfg.dataDir, { DB_DRIVER: null, DATABASE_URL: null }, INIT), d = client(b.base); assert.ok(b.up, b.logs());
  assert.equal((await d.get("/api/health")).data.db, "postgres"); assert.equal((await d.login(ADMIN, "Biomasa-2026-xyz")).status, 200);
  const st = (await d.get("/api/state")).data.state; assert.equal(st.rev, rev); assert.ok(st.partners.some(p => p.name === "Tartak Zabrze")); await b.stop();
  // aktualizacja programu: te same hasła i port, usługa odświeżona
  calls.length = 0; const again = await pgSetup(cfg, {}, () => {}, opt); assert.equal(again.code, 0, again.lines.join()); assert.deepEqual(calls, ["install", "protect", "start"]);
  assert.deepEqual(parseEnv(readFileSync(join(cfg.dataDir, "server.env"), "utf8")), env);
  assert.equal(runNode(["server/riw-server.mjs", "--data", cfg.dataDir, "--check"], { env: { DB_DRIVER: null, DATABASE_URL: null } }).code, 0);
});
test("błąd usługi: klaster usunięty, program zostaje na SQLite; druga próba przechodzi na konto NetworkService", { skip }, async () => {
  const dir = tmp("pgf"), cfg = cfgOf(dir), calls = []; chmodSync(dir, 0o755); mkdirSync(cfg.dataDir);
  const bad = { install: (d, ns) => calls.push(ns ? "ns" : "konto"), start: () => { throw new Error("odmowa"); }, stop: () => {}, remove: () => calls.push("remove") };
  const r = await pgSetup(cfg, {}, () => {}, { pgRoot: pgRoot(dir), service: bad });
  assert.equal(r.code, 2); assert.match(r.lines.join(), /odmowa.*dotychczasowej bazie/); assert.deepEqual(calls, ["konto", "ns", "remove"]);
  assert.ok(!existsSync(cfg.dataDir + "-DB")); assert.ok(!existsSync(join(cfg.dataDir, "server.env")));
});
test("PostgreSQL wskazany przez administratora i obcy folder bazy pozostają nietknięte", async () => {
  const dir = tmp("pgx"), cfg = cfgOf(dir); mkdirSync(cfg.dataDir); const env = "DB_DRIVER=postgres\r\nDB_HOST=baza.firma.pl\r\n"; writeFileSync(join(cfg.dataDir, "server.env"), env);
  const r = await pgSetup(cfg, {}, () => {}, { pgRoot: dir, service: {} }); assert.equal(r.code, 0); assert.match(r.lines[0], /bez zmian/); assert.equal(readFileSync(join(cfg.dataDir, "server.env"), "utf8"), env);
  const d2 = tmp("pgy"), c2 = cfgOf(d2); mkdirSync(join(c2.dataDir + "-DB", "17"), { recursive: true }); writeFileSync(join(c2.dataDir + "-DB", "17", "cudzy.txt"), "x"); mkdirSync(join(d2, "bin")); writeFileSync(join(d2, "bin", "initdb"), "");
  const r2 = await pgSetup(c2, {}, () => {}, { pgRoot: d2, service: {} }); assert.equal(r2.code, 2); assert.equal(readFileSync(join(c2.dataDir + "-DB", "17", "cudzy.txt"), "utf8"), "x"); void ROOT;
});
