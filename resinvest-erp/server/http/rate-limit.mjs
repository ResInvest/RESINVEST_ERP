/* =========================================================================
   ResInvest ERP Serwer — ogranicznik zdarzeń w oknie czasu (logowania z adresu, wysyłka e-mail).
   Okno przesuwne: liczy zdarzenia z ostatnich `minutes` minut dla klucza; przekroczenie `max` → true.
   ========================================================================= */
export function createWindowLimiter() {
  const hits = new Map();
  let maxMinutes = 0;          // najdłuższe okno użyte do tej pory — czyszczenie nie skraca żadnego okna
  return {
    /** Rejestruje zdarzenie i zwraca true, gdy w oknie jest ich więcej niż `max`. */
    hit(key, max, minutes) {
      if (minutes > maxMinutes) maxMinutes = minutes;
      const now = Date.now(), win = minutes * 60000, arr = (hits.get(key) || []).filter(x => now - x < win);
      arr.push(now); hits.set(key, arr);
      return arr.length > max;
    },
    /** Liczba zdarzeń klucza w oknie — bez rejestrowania nowego. */
    count(key, minutes) { const now = Date.now(); return (hits.get(key) || []).filter(x => now - x < minutes * 60000).length; },
    /** Usuwa klucze bez zdarzeń w najdłuższym używanym oknie (wywoływane okresowo — pamięć nie rośnie z liczbą adresów). */
    prune() {
      const now = Date.now(), win = maxMinutes * 60000;
      for (const [k, arr] of hits) { const live = arr.filter(x => now - x < win); if (live.length) hits.set(k, live); else hits.delete(k); }
    },
    size() { return hits.size; }
  };
}
