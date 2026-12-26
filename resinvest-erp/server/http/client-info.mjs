/* =========================================================================
   ResInvest ERP Serwer — adres, protokół i nazwa hosta widziane przez użytkownika.

   Bez serwera pośredniczącego: dane połączenia, nagłówki X-Forwarded-* są ignorowane (każdy może je wpisać).
   TRUSTED_PROXIES=127.0.0.1,10.0.0.5 (server.env): gdy połączenie przychodzi z wymienionego adresu (IIS / nginx
   z certyfikatem HTTPS), adres klienta, protokół i host pochodzą z X-Forwarded-For / -Proto / -Host.
   ========================================================================= */
import { isIP } from "node:net";
import { networkInterfaces } from "node:os";

const plain = a => String(a || "").trim().replace(/^::ffff:/i, "").replace(/^\[(.*)\]$/, "$1");
const first = v => String(v || "").split(",")[0].trim();
export function parseProxies(v) {
  const list = String(v || "").split(/[\s,;]+/).map(plain).filter(Boolean), bad = list.filter(x => !isIP(x));
  if (bad.length) throw new Error("TRUSTED_PROXIES: dozwolone są adresy IP serwera pośredniczącego, nieprawidłowe: " + bad.join(", "));
  return list;
}
export function createClientInfo({ proxies = [], tls = false } = {}) {
  const trusted = new Set(proxies);
  const viaProxy = req => trusted.has(plain(req.socket.remoteAddress));
  /** Adres klienta: pierwszy od prawej wpis X-Forwarded-For, który nie jest zaufanym pośrednikiem. */
  const ipOf = req => {
    const direct = plain(req.socket.remoteAddress);
    if (!trusted.has(direct)) return direct;
    const chain = String(req.headers["x-forwarded-for"] || "").split(",").map(x => { const p = plain(x); return isIP(p) ? p : plain(p.replace(/:\d+$/, "")); }).filter(x => isIP(x));
    for (let i = chain.length - 1; i >= 0; i--) if (!trusted.has(chain[i])) return chain[i];
    return direct;
  };
  const protoOf = req => viaProxy(req) && /^https?$/i.test(first(req.headers["x-forwarded-proto"])) ? first(req.headers["x-forwarded-proto"]).toLowerCase() : tls ? "https" : "http";
  const hostOf = req => (viaProxy(req) && first(req.headers["x-forwarded-host"])) || req.headers.host;
  /** Czy żądanie pochodzi z komputera serwera (localhost albo jego własny adres w sieci). */
  const isLocal = req => {
    const ip = ipOf(req);
    if (viaProxy(req) && !req.headers["x-forwarded-for"]) return false;      // pośrednik bez X-Forwarded-For: nie wiadomo, kto pyta
    return ip === "::1" || /^127\./.test(ip) || Object.values(networkInterfaces()).flat().some(n => n && n.address === ip);
  };
  return { ipOf, protoOf, hostOf, isLocal, originOf: req => `${protoOf(req)}://${hostOf(req)}` };
}
