import { addDays, daysBetween, expiryRef, nowTime, uid } from './dates';
import { nutrientsFor, unitOf } from './nutrition';
import type { DiaryEntry, FridgeItem, MealType, Product } from './types';

/** Купил: продукты попадают в холодильник, но не в дневник. */
export function addToFridge(fridge: FridgeItem[], p: Product, packs: number, date: string, expiresAt: string | null = null, grams?: number): FridgeItem[] {
  const items: FridgeItem[] = [];
  for (let i = 0; i < packs; i++)
    items.push({ id: uid(), productId: p.id, name: p.name, packageWeight: p.packageWeight, remainingGrams: grams ?? p.packageWeight, purchasedAt: date, expiresAt, opened: grams != null && grams < p.packageWeight });
  return [...fridge, ...(expiresAt ? items : withApproxExpiry(items, p))];
}

/** Съел часть или всё: остаток уменьшается, в дневник добавляется запись. */
export function consumeFromFridge(fridge: FridgeItem[], itemId: string, grams: number, p: Product, date: string, meal: MealType): { fridge: FridgeItem[]; entry: DiaryEntry } {
  const item = fridge.find((f) => f.id === itemId);
  if (!item) throw new Error('Продукт не найден в холодильнике');
  const eaten = Math.min(grams, item.remainingGrams);
  const left = Math.max(0, item.remainingGrams - eaten);
  const next = left <= 1 ? fridge.filter((f) => f.id !== itemId) : fridge.map((f) => (f.id === itemId ? { ...f, remainingGrams: left, opened: true } : f));
  return { fridge: next, entry: diaryEntryFor(p, eaten, date, meal, 'fridge') };
}

export function diaryEntryFor(p: Product, grams: number, date: string, meal: MealType, source: DiaryEntry['source'] = 'catalog'): DiaryEntry {
  return {
    id: uid(), date, time: nowTime(), meal, productId: p.id, name: p.name, grams,
    ...(unitOf(p) === 'ml' ? { unit: 'ml' as const } : {}),
    nutrients: nutrientsFor(p, grams),
    approximate: p.reliability !== 'verified',
    source,
  };
}

export type ExpiryState = 'expired' | 'soon' | 'ok' | 'unknown';
export function expiryState(f: FridgeItem, today: string): ExpiryState {
  if (!f.expiresAt) return 'unknown';
  const d = daysBetween(expiryRef(today), f.expiresAt);
  if (d < 0) return 'expired';
  if (d <= 2) return 'soon';
  return 'ok';
}

/** Порядок: сначала скоро истекающие и открытые, потом остальные. Просроченные — в конце. */
export function sortFridge(items: FridgeItem[], today: string): FridgeItem[] {
  const rank = (f: FridgeItem) => {
    const s = expiryState(f, today);
    return s === 'soon' ? 0 : f.opened ? 1 : s === 'ok' ? 2 : s === 'unknown' ? 3 : 4;
  };
  return [...items].sort((a, b) => rank(a) - rank(b) || (a.expiresAt ?? '9').localeCompare(b.expiresAt ?? '9'));
}

/**
 * Примерный срок хранения после покупки — только для готовой еды и свежих продуктов,
 * у которых срок на сайте не указан. Это ориентир: точная дата — на упаковке.
 */
export function approxShelfDays(p: Product): number | null {
  if (p.role === 'treat' || p.role === 'snack' || p.role === 'drink' || p.role === 'bread') return null;
  if (p.role === 'dairy') return null; // у молочного срок короткий и разный — смотреть на упаковке
  if (p.role === 'fruit' || p.role === 'veg' && /огур|томат|морков/i.test(p.name)) return 5;
  if (p.role === 'sandwich' || p.role === 'salad') return 2;
  if (/уже готово|готов|считаем калории|taste of/i.test(p.name) || ['meal', 'main', 'side', 'soup', 'breakfast', 'veg', 'dessert'].includes(p.role)) return 3;
  return null;
}

export function withApproxExpiry(items: FridgeItem[], p: Product): FridgeItem[] {
  const days = approxShelfDays(p);
  if (days == null) return items;
  return items.map((f) => (f.expiresAt ? f : { ...f, expiresAt: addDays(f.purchasedAt, days), expiresApprox: true }));
}

/** «Выбросил» и «Этого уже нет дома»: убрать из запасов. Это не еда: дневник не меняется. */
export function removeFromFridge(fridge: FridgeItem[], itemId: string): FridgeItem[] {
  return fridge.filter((f) => f.id !== itemId);
}

/** «Изменить количество» / «Осталась часть»: остаток в пределах упаковки, ноль убирает продукт. Отрицательных остатков не бывает. */
export function setRemaining(fridge: FridgeItem[], itemId: string, grams: number, today: string): FridgeItem[] {
  return fridge.flatMap((f) => {
    if (f.id !== itemId) return [f];
    const g = Math.max(0, Math.min(f.packageWeight, Math.round(Number.isFinite(grams) ? grams : 0)));
    if (g <= 0) return [];
    return [{ ...f, remainingGrams: g, opened: f.opened || g < f.packageWeight, checkedAt: today }];
  });
}

/** Что стоит проверить: остаток не подтверждали несколько дней. Остальные продукты не трогаем. */
export function stockReviewCandidates(fridge: FridgeItem[], today: string, days = 5): FridgeItem[] {
  return fridge.filter((f) => f.remainingGrams > 0 && (Date.parse(today) - Date.parse(f.checkedAt ?? f.purchasedAt)) / 86400e3 >= days);
}

/**
 * Запасы, про которые можно уверенно сказать «есть дома»: куплены или подтверждены за последние дни,
 * либо с точным (не примерным) сроком годности. Остальное не удаляется и не считается съеденным.
 */
export function freshStock(fridge: FridgeItem[], today: string, days = 7): FridgeItem[] {
  const stale = new Set(stockReviewCandidates(fridge, today, days).map((f) => f.id));
  return fridge.filter((f) => !stale.has(f.id) || (!!f.expiresAt && !f.expiresApprox));
}

/** Срок истёк (по дате с упаковки или по примерной оценке). Такое никогда не рекомендуется. */
export const isExpired = (f: FridgeItem, today: string) => expiryState(f, today) === 'expired';

/**
 * Стоит посмотреть дату на упаковке: срок не указан, примерный срок уже прошёл,
 * или продукт с примерным сроком давно не подтверждали. Точная дата с упаковки проверки не требует.
 */
export function needsExpiryCheck(f: FridgeItem, today: string, staleDays = 5): boolean {
  if (f.remainingGrams <= 0) return false;
  if (!f.expiresAt) return true;
  if (!f.expiresApprox) return false;
  if (isExpired(f, today)) return true;
  return daysBetween(f.checkedAt ?? f.purchasedAt, today) >= staleDays;
}

/** Срок подходит к концу по дате с упаковки (не по примерной оценке): повод для подсказки на главном. */
export const verifiedSoon = (f: FridgeItem, today: string) => f.remainingGrams > 0 && !f.expiresApprox && expiryState(f, today) === 'soon';

/** «Убрать просроченное»: только из запасов, в дневник ничего не попадает и в покупки ничего не добавляется. */
export function removeExpired(fridge: FridgeItem[], today: string): FridgeItem[] {
  return fridge.filter((f) => !isExpired(f, today));
}
