/* =========================================================================
   ResInvest ERP Serwer 3.18 — miernik wagi RHEWA 82c (82comfort) i inne mierniki: podział strumienia na telegramy

   Miernik wysyła dane przez interfejs RS-232 (albo kartę Ethernet na interfejsie 1) jako:
     * kwit (Druckbeleg) — kilka wierszy: „Nr. 1110 15.03.2018 14:18”, „Brutto 39840 kg”, „Tara 15220 kg”, „E Netto 24620 kg”;
       miernik drukuje tylko w spoczynku (ruhelage) i zapisuje wpis w pamięci legalizacyjnej (Alibi / Lfd. Nr.),
     * telegram ciągły / na zapytanie — po jednym wierszu (np. „ST,GS,+  39840 kg”), zwykle co 100–500 ms,
     * blok poleceń ustawiony przez serwis RHEWA (Befehlsblock) — format własny; odczyt przez wyrażenie regularne
       z server.env (SCALE_REGEX z grupami nazwanymi value / unit / stable / no).
   Framer łączy bajty w telegramy: STX…ETX, znak FF, pusta linia, wiersz „Netto” (koniec kwitu) albo przerwa w transmisji.
   Interpretacja telegramu: R.Weigh.parseReading (ten sam kod w programie, w serwerze i w testach).
   ========================================================================= */

/** Wartość z server.env z sekwencjami \r \n \t \xHH albo zapisem „hex:1B 70” → bajty. */
export function decodeBytes(v) {
  const s = String(v || "");
  if (!s) return null;
  if (/^hex:/i.test(s)) return Buffer.from(s.slice(4).replace(/[^0-9a-f]/gi, ""), "hex");
  return Buffer.from(s.replace(/\\r/g, "\r").replace(/\\n/g, "\n").replace(/\\t/g, "\t").replace(/\\x([0-9a-f]{2})/gi, (m, h) => String.fromCharCode(parseInt(h, 16))), "latin1");
}

const TICKET_LINE = /^(?:[EC]\s+)?(?:Nr\.?|No\.?|Brutto|Gross|Tara|Tare|PT|Netto|Net|Alibi|Lfd\.?\s*Nr|Eichspeicher)\b/i;
const NET_LINE = /^(?:[EC]\s+)?(?:Netto|Net)\b/i;

/**
 * Framer: push(bufor) → wywołuje onFrame(tekst) dla każdego telegramu.
 * opts: { format: "auto" | "ticket" | "line" | "regex", gapMs: przerwa kończąca telegram (domyślnie 400), maxBytes }
 */
export function createFramer(onFrame, opts) {
  const o = Object.assign({ format: "auto", gapMs: 400, maxBytes: 8192 }, opts || {});
  let buf = "", ticket = [], timer = null;
  const emit = text => { const s = String(text).replace(/[\u0000-\u0008\u000b\u000e-\u001f]/g, "").trim(); if (s) onFrame(s); };
  const flushTicket = () => { if (ticket.length) { const t = ticket.join("\n"); ticket = []; emit(t); } };
  const flushAll = () => { clearTimeout(timer); timer = null; if (buf.trim()) { line(buf); buf = ""; } flushTicket(); };
  function line(L) {
    const s = L.replace(/[\u0002\u0003]/g, "").trim();
    if (!s) { flushTicket(); return; }
    if (o.format === "line") return emit(s);
    if (o.format === "ticket" || o.format === "regex" || TICKET_LINE.test(s) || ticket.length) {
      ticket.push(s);
      if (o.format !== "regex" && NET_LINE.test(s)) flushTicket();
      return;
    }
    emit(s);   // tryb auto: pojedynczy wiersz z masą (telegram ciągły)
  }
  return {
    push(chunk) {
      buf += Buffer.isBuffer(chunk) ? chunk.toString("latin1") : String(chunk);
      if (buf.length > o.maxBytes) buf = buf.slice(-o.maxBytes);
      // STX…ETX albo FF kończą blok
      let m;
      while ((m = /[\u0003\u000c]/.exec(buf))) { const part = buf.slice(0, m.index); buf = buf.slice(m.index + 1); part.split(/\r\n|\r|\n/).forEach(line); flushTicket(); }
      const parts = buf.split(/\r\n|\r|\n/);
      buf = parts.pop();
      parts.forEach(line);
      clearTimeout(timer);
      timer = setTimeout(flushAll, o.gapMs);
      if (timer.unref) timer.unref();
    },
    flush: flushAll,
    stop() { clearTimeout(timer); timer = null; buf = ""; ticket = []; }
  };
}

/**
 * Spoczynek wagi dla telegramów bez znacznika ruhelage: masa w granicach działki przez stableMs.
 * Kwit miernika (drukowany tylko w spoczynku) i znacznik ST/US z telegramu mają pierwszeństwo.
 */
export function createStability(opts) {
  const o = Object.assign({ stableMs: 1500, division: 20 }, opts || {});
  let since = 0, base = null;
  return function judge(reading, nowMs) {
    if (!reading) return reading;
    if (reading.kind === "ticket") return reading;
    const now = nowMs !== undefined ? nowMs : Date.now(), tol = Math.max(Number(o.division) || 0, 1);
    if (base === null || Math.abs(reading.kg - base) > tol || !reading.stable) { base = reading.kg; since = now; }
    return Object.assign({}, reading, { stable: !!reading.stable && now - since >= o.stableMs });
  };
}
