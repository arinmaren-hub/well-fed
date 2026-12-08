import type { Product } from './types';

export const norm = (s: string) => s.toLowerCase().replace(/ё/g, 'е').replace(/[«»"(),.]/g, ' ').replace(/\s+/g, ' ').trim();

/** Поиск по словам: каждое слово запроса должно встречаться в названии, категории или производителе (по началу слова). */
export function searchProducts(products: Product[], q: string): Product[] {
  const words = norm(q).split(' ').filter(Boolean);
  if (!words.length) return products;
  const scored: { p: Product; s: number }[] = [];
  for (const p of products) {
    const hay = norm(`${p.name} ${p.category} ${p.manufacturer ?? ''}`);
    const tokens = hay.split(' ');
    let s = 0;
    let ok = true;
    for (const w of words) {
      const stem = w.length > 4 ? w.slice(0, w.length - 2) : w;
      if (tokens.some((t) => t.startsWith(w))) s += 2;
      else if (hay.includes(stem)) s += 1;
      else { ok = false; break; }
    }
    if (ok) scored.push({ p, s: s + (norm(p.name).startsWith(words[0]) ? 2 : 0) });
  }
  return scored.sort((a, b) => b.s - a.s).map((x) => x.p);
}
