import type { Product } from './types';

export const norm = (s: string) => s.toLowerCase().replace(/ё/g, 'е').replace(/[«»"(),.]/g, ' ').replace(/\s+/g, ' ').trim();

/** Разговорные названия → основы слов в каталоге. Только очевидные пары, без «умных» догадок. */
const SYNONYMS: Record<string, string[]> = {
  курица: ['кур', 'цыпл'], кура: ['кур', 'цыпл'], курочка: ['кур', 'цыпл'],
  гречка: ['гречн', 'греч'], картошка: ['картоф'], макароны: ['паста', 'спагетти', 'пенне', 'макарон'],
  творожок: ['творож'], котлетки: ['котлет'], яйца: ['яйц', 'яичн'], омлет: ['омлет', 'яичн'],
  рыба: ['лосос', 'семг', 'треск', 'тунец', 'судак', 'форел', 'рыб'], говядина: ['говяж', 'говяд'], свинина: ['свин'],
  индюшка: ['индейк'], салатик: ['салат'], супчик: ['суп'], кофе: ['кофе', 'латте', 'капучино', 'американо', 'раф', 'флэт'],
};

/** Расстояние Дамерау–Левенштейна с ранним выходом, если больше max. */
function dist(a: string, b: string, max: number): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  const d: number[][] = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    let rowMin = Infinity;
    for (let j = 1; j <= b.length; j++) {
      const c = a[i - 1] === b[j - 1] ? 0 : 1;
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + c);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
      rowMin = Math.min(rowMin, d[i][j]);
    }
    if (rowMin > max) return max + 1;
  }
  return d[a.length][b.length];
}

/**
 * Насколько слово запроса подходит к тексту: 2 — начало слова, 1 — основа или синоним,
 * 0,5 — опечатка (одна буква на 5–7 букв, две на 8+), 0 — не подходит.
 */
export function wordScore(w: string, hay: string, tokens: string[]): number {
  if (tokens.some((t) => t.startsWith(w))) return 2;
  const stem = w.length > 4 ? w.slice(0, w.length - 2) : w;
  if (hay.includes(stem)) return 1;
  if ((SYNONYMS[w] ?? []).some((x) => hay.includes(x))) return 1;
  if (w.length >= 5) {
    const max = w.length >= 8 ? 2 : 1;
    // сравниваем с началом слова той же длины (окончания у запроса и в каталоге часто разные)
    if (tokens.some((t) => t.length >= w.length - 1 && dist(w.slice(0, Math.min(w.length, 7)), t.slice(0, Math.min(w.length, 7)), max) <= max)) return 0.5;
  }
  return 0;
}

/** Поиск по словам: каждое слово запроса должно найтись в названии, категории или производителе (с учётом опечаток и синонимов). */
export function searchProducts(products: Product[], q: string): Product[] {
  const words = norm(q).split(' ').filter(Boolean);
  if (!words.length) return products;
  const scored: { p: Product; s: number }[] = [];
  for (const p of products) {
    const hay = norm(`${p.name} ${p.category} ${p.manufacturer ?? ''} ${p.brand ?? ''} ${p.synonyms?.join(' ') ?? ''}`);
    const tokens = hay.split(' ');
    let s = 0;
    let ok = true;
    for (const w of words) {
      const x = wordScore(w, hay, tokens);
      if (!x) { ok = false; break; }
      s += x;
    }
    if (ok) scored.push({ p, s: s + (norm(p.name).startsWith(words[0]) ? 2 : 0) });
  }
  return scored.sort((a, b) => b.s - a.s).map((x) => x.p);
}
