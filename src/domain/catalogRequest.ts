// Текст запроса на пополнение каталога. Содержит только названия продуктов
// и пищевую ценность своих продуктов — без веса, целей и истории питания.
import type { AppData, Product } from './types';

export function frequentProducts(d: AppData, find: (id: string) => Product | undefined, limit = 10): Product[] {
  const cnt = new Map<string, number>();
  for (const e of d.diary) if (e.productId) cnt.set(e.productId, (cnt.get(e.productId) ?? 0) + 1);
  for (const p of d.purchases) cnt.set(p.productId, (cnt.get(p.productId) ?? 0) + p.packs);
  return [...cnt.entries()].sort((a, b) => b[1] - a[1]).map(([id]) => find(id)).filter((p): p is Product => !!p).slice(0, limit);
}

export function buildCatalogRequest(opts: { wishes: string; frequent: Product[]; own: Product[]; includeFrequent: boolean; includeOwn: boolean }): string {
  const lines: string[] = ['Well Fed: запрос на пополнение каталога', ''];
  if (opts.wishes.trim()) lines.push('Хочу, чтобы добавили:', ...opts.wishes.trim().split('\n').map((l) => `- ${l.trim()}`).filter((l) => l.length > 2), '');
  if (opts.includeOwn && opts.own.length) {
    lines.push('Продукты, которые я внёс сам (нужны официальные данные):');
    for (const p of opts.own) lines.push(`- ${p.name}, ${p.packageWeight} г, ${p.per100.kcal ?? '?'} ккал/100 г`);
    lines.push('');
  }
  if (opts.includeFrequent && opts.frequent.length) {
    lines.push('Чаще всего беру (для похожих товаров):');
    for (const p of opts.frequent) lines.push(`- ${p.name}${p.url ? ` (${p.url})` : ''}`);
    lines.push('');
  }
  if (lines.length <= 2) lines.push('(пока пусто)');
  return lines.join('\n').trim();
}
