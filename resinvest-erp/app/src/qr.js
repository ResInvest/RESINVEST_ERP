/* =========================================================================
   ResInvest ERP — koder QR (tryb bajtowy, korekcja M, wersje 1–10: do 213 bajtów) — bez bibliotek i bez Internetu.
   Używany przy włączaniu logowania dwuetapowego (klucz do aplikacji uwierzytelniającej). ISO/IEC 18004.
   ========================================================================= */
(function (root) {
  "use strict";
  // korekcja M: [bajty korekcji na blok, [liczba bloków, bajty danych w bloku]…]
  const EC = [null, [10, [1, 16]], [16, [1, 28]], [26, [1, 44]], [18, [2, 32]], [24, [2, 43]], [16, [4, 27]], [18, [4, 31]], [22, [2, 38], [2, 39]], [22, [3, 36], [2, 37]], [26, [4, 43], [1, 44]]];
  const ALIGN = [null, [], [6, 18], [6, 22], [6, 26], [6, 30], [6, 34], [6, 22, 38], [6, 24, 42], [6, 26, 46], [6, 28, 50]];
  const EXP = new Uint8Array(512), LOG = new Uint8Array(256);
  for (let i = 0, x = 1; i < 255; i++) { EXP[i] = EXP[i + 255] = x; LOG[x] = i; x <<= 1; if (x & 256) x ^= 0x11d; }
  const mul = (a, b) => a && b ? EXP[LOG[a] + LOG[b]] : 0;

  function ecBytes(data, n) {
    let gen = [1];
    for (let i = 0; i < n; i++) { const g = new Array(gen.length + 1).fill(0); gen.forEach((c, k) => { g[k] ^= c; g[k + 1] ^= mul(c, EXP[i]); }); gen = g; }
    const rem = data.concat(new Array(n).fill(0));
    for (let i = 0; i < data.length; i++) { const f = rem[i]; if (f) for (let k = 0; k < gen.length; k++) rem[i + k] ^= mul(gen[k], f); }
    return rem.slice(data.length);
  }
  function codewords(bytes, ver) {
    const [ecLen, ...groups] = EC[ver], total = groups.reduce((s, [n, d]) => s + n * d, 0), bits = [];
    const put = (v, n) => { for (let i = n - 1; i >= 0; i--) bits.push((v >>> i) & 1); };
    put(4, 4); put(bytes.length, ver < 10 ? 8 : 16); bytes.forEach(b => put(b, 8));
    put(0, Math.min(4, total * 8 - bits.length)); while (bits.length % 8) bits.push(0);
    const data = []; for (let i = 0; i < bits.length; i += 8) data.push(parseInt(bits.slice(i, i + 8).join(""), 2));
    for (let p = 0; data.length < total; p ^= 1) data.push(p ? 0x11 : 0xec);
    const blocks = []; let at = 0;
    for (const [n, d] of groups) for (let i = 0; i < n; i++) { const part = data.slice(at, at += d); blocks.push([part, ecBytes(part, ecLen)]); }
    const out = [];
    for (const side of [0, 1]) for (let i = 0; i < Math.max(...blocks.map(b => b[side].length)); i++) for (const b of blocks) if (i < b[side].length) out.push(b[side][i]);
    return out;
  }
  const MASK = [(r, c) => (r + c) % 2, r => r % 2, (r, c) => c % 3, (r, c) => (r + c) % 3, (r, c) => (Math.floor(r / 2) + Math.floor(c / 3)) % 2,
    (r, c) => (r * c) % 2 + (r * c) % 3, (r, c) => ((r * c) % 2 + (r * c) % 3) % 2, (r, c) => ((r + c) % 2 + (r * c) % 3) % 2];
  const bch = (v, poly, len) => { let d = v << len; for (let i = 31 - Math.clz32(d); i >= len; i--) if ((d >>> i) & 1) d ^= poly << (i - len); return (v << len) | d; };

  function build(words, ver, mask) {
    const n = 17 + 4 * ver, m = Array.from({ length: n }, () => new Array(n).fill(null));
    const finder = (r, c) => { for (let y = -1; y < 8; y++) for (let x = -1; x < 8; x++) if (m[r + y] && m[r + y][c + x] !== undefined) { const d = Math.max(Math.abs(y - 3), Math.abs(x - 3)); m[r + y][c + x] = d === 2 || d > 3 ? 0 : 1; } };
    finder(0, 0); finder(0, n - 7); finder(n - 7, 0);
    const a = ALIGN[ver];
    for (const r of a) for (const c of a) if (m[r][c] === null) for (let y = -2; y < 3; y++) for (let x = -2; x < 3; x++) m[r + y][c + x] = Math.max(Math.abs(y), Math.abs(x)) === 1 ? 0 : 1;
    for (let i = 8; i < n - 8; i++) m[6][i] = m[i][6] = i % 2 ? 0 : 1;
    const fmt = bch(mask, 0x537, 10) ^ 0x5412;          // korekcja M = 00
    for (let i = 0; i < 15; i++) {
      const b = (fmt >>> i) & 1;
      if (i < 6) m[i][8] = b; else if (i < 8) m[i + 1][8] = b; else m[n - 15 + i][8] = b;
      if (i < 8) m[8][n - 1 - i] = b; else if (i === 8) m[8][7] = b; else m[8][14 - i] = b;
    }
    m[n - 8][8] = 1;
    if (ver > 6) { const v = bch(ver, 0x1f25, 12); for (let i = 0; i < 18; i++) m[Math.floor(i / 3)][n - 11 + i % 3] = m[n - 11 + i % 3][Math.floor(i / 3)] = (v >>> i) & 1; }
    let k = 0;
    for (let c = n - 1, up = true; c > 0; c -= 2, up = !up) {
      if (c === 6) c--;
      for (let i = 0; i < n; i++) for (const x of [c, c - 1]) {
        const r = up ? n - 1 - i : i;
        if (m[r][x] === null) { const b = (words[k >> 3] >>> (7 - (k & 7))) & 1; k++; m[r][x] = MASK[mask](r, x) === 0 ? (b || 0) ^ 1 : (b || 0); }
      }
    }
    return m;
  }
  function penalty(m) {
    const n = m.length; let p = 0, dark = 0;
    const lines = m.concat(m.map((_, c) => m.map(r => r[c])));
    for (const l of lines) {
      const s = l.join("");
      for (const run of s.match(/0{5,}|1{5,}/g) || []) p += run.length - 2;
      for (let i = 0; i + 11 <= n; i++) { const w = s.slice(i, i + 11); if (w === "10111010000" || w === "00001011101") p += 40; }
    }
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) { dark += m[r][c]; if (r && c && m[r][c] === m[r - 1][c] && m[r][c] === m[r][c - 1] && m[r][c] === m[r - 1][c - 1]) p += 3; }
    return p + Math.floor(Math.abs(dark * 20 - n * n * 10) / (n * n)) * 10;
  }
  /** Tekst → macierz 0/1 (wiersze × kolumny). */
  function matrix(text) {
    const bytes = Array.from(new TextEncoder().encode(String(text)));
    let ver = 1; while (ver <= 10 && bytes.length + (ver < 10 ? 2 : 3) > EC[ver].slice(1).reduce((s, [n, d]) => s + n * d, 0)) ver++;
    if (ver > 10) throw new Error("QR: tekst za długi");
    const words = codewords(bytes, ver);
    let best = null, score = Infinity;
    for (let k = 0; k < 8; k++) { const m = build(words, ver, k), s = penalty(m); if (s < score) { best = m; score = s; } }
    return best;
  }
  /** Obraz SVG — zawsze ciemne pola na białym tle z marginesem (czytelny także w ciemnym motywie). */
  function svg(text, size, label) {
    const m = matrix(text), n = m.length + 8;
    const d = m.map((row, r) => row.map((v, c) => v ? `M${c + 4} ${r + 4}h1v1h-1z` : "").join("")).join("");
    return `<svg viewBox="0 0 ${n} ${n}" width="${size}" height="${size}" role="img" aria-label="${String(label || "QR").replace(/[&<>"]/g, "")}" shape-rendering="crispEdges"><path fill="#fff" d="M0 0h${n}v${n}H0z"/><path fill="#000" d="${d}"/></svg>`;
  }
  root.RIWQr = { matrix, svg };
  if (typeof module !== "undefined" && module.exports) module.exports = root.RIWQr;
})(typeof globalThis !== "undefined" ? globalThis : this);
