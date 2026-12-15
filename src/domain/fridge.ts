import { addDays, daysBetween, expiryRef, nowTime, uid } from './dates';
import { nutrientsFor, unitOf } from './nutrition';
import type { DiaryEntry, FridgeItem, MealType, Product } from './types';
import { edibleFromGross } from './naturalUnits';

/** Купил: продукты попадают в холодильник, но не в дневник. */
export function addToFridge(fridge: FridgeItem[], p: Product, packs: number, date: string, expiresAt: string | null = null, grams?: number): FridgeItem[] {
  const items: FridgeItem[] = [];
  for (let i = 0; i < packs; i++)
    // Весовой товар (лосось на развес): фактический вес покупки — это и есть упаковка, она не «открыта»
    items.push(p.weightBasis === 'variable' && grams != null
      ? { id: uid(), productId: p.id, name: p.name, packageWeight: grams, remainingGrams: grams, purchasedAt: date, expiresAt, opened: false }
      : { id: uid(), productId: p.id, name: p.name, packageWeight: p.packageWeight, remainingGrams: grams ?? p.packageWeight, purchasedAt: date, expiresAt, opened: grams != null && grams < p.packageWeight });
  return [...fridge, ...(expiresAt ? items : withApproxExpiry(items, p))];
}

/**
 * 1.20.0: купил свежие фрукты или овощи. Штуками («4 мандарина») — остаток считается штуками через справочный вес штуки;
 * весом покупки (с кожурой) — переводится в съедобную часть один раз. Подтверждать точный вес не нужно.
 */
export function addProduce(fridge: FridgeItem[], p: Product, date: string, amount: { pieces: number } | { grossGrams: number }, expiresAt: string | null = null): FridgeItem[] {
  const edible = 'pieces' in amount ? amount.pieces * (p.piece?.grams ?? p.packageWeight) : edibleFromGross(p, amount.grossGrams);
  const item: FridgeItem = { id: uid(), productId: p.id, name: p.name, packageWeight: edible, remainingGrams: edible, purchasedAt: date, expiresAt, opened: false };
  return [...fridge, ...(expiresAt ? [item] : withApproxExpiry([item], p))];
}

/** Съел часть или всё: остаток уменьшается, в дневник добавляется запись. */
export function consumeFromFridge(fridge: FridgeItem[], itemId: string, grams: number, p: Product, date: string, meal: MealType): { fridge: FridgeItem[]; entry: DiaryEntry } {
  const item = fridge.find((f) => f.id === itemId);
  if (!item) throw new Error('Продукт не найден в холодильнике');
  const eaten = Math.min(grams, item.remainingGrams);
  const left = Math.max(0, item.remainingGrams - eaten);
  const next = left <= 1 ? fridge.filter((f) => f.id !== itemId) : fridge.map((f) => (f.id === itemId ? openPackage({ ...f, remainingGrams: left }, p, date) : f));
  return { fridge: next, entry: diaryEntryFor(p, eaten, date, meal, 'fridge') };
}

/**
 * 1.19.5: упаковку открыли (частично съели). Отмечаем только эту упаковку; если у товара известен срок после вскрытия,
 * срок сокращается, но никогда не становится позже исходного. Неизвестный исходный срок остаётся неизвестным.
 */
export function openPackage(f: FridgeItem, p: Product | undefined, date: string): FridgeItem {
  if (f.opened) return { ...f, opened: true };
  const opened: FridgeItem = { ...f, opened: true, openedAt: date };
  const h = p?.shelfLife?.openedHours;
  if (h == null || !f.expiresAt) return opened;
  const afterOpen = addDays(date, Math.floor(h / 24));
  if (afterOpen >= f.expiresAt) return opened;
  return { ...opened, expiresOriginal: f.expiresAt, expiresAt: afterOpen };
}

export function diaryEntryFor(p: Product, grams: number, date: string, meal: MealType, source: DiaryEntry['source'] = 'catalog'): DiaryEntry {
  return {
    id: uid(), date, time: nowTime(), meal, productId: p.id, name: p.name, grams,
    ...(unitOf(p) === 'ml' ? { unit: 'ml' as const } : {}),
    nutrients: nutrientsFor(p, grams),
    // Вес с костью или с жидкостью: запись примерная. 1.44.0: у рыбы и мяса на кости КБЖУ — по оценке съедобной части (Product.edibleShare)
    approximate: p.reliability !== 'verified' || p.weightBasis === 'bone_in' || p.weightBasis === 'with_liquid',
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
  // Срок из карточки считается от даты изготовления: от даты покупки это верхняя оценка, поэтому дата остаётся примерной
  if (p.shelfLife?.unopenedHours != null) return Math.max(0, Math.floor(p.shelfLife.unopenedHours / 24));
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
    const next = { ...f, remainingGrams: g, checkedAt: today };
    return [g < f.packageWeight && !f.opened ? { ...next, opened: true, openedAt: today } : next];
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

// ---------- 1.44.0: безопасность запасов для подсказок ----------

/** Скоропортящееся с высоким риском: готовая еда, молочное, мясо, рыба, птица, приготовленные крупы и гарниры. */
const RISK_CATEGORY = /Молочн|Мяс|Птиц|Рыба|Морепродукт|Горячие|Салат|Суп|Сэндвич|Завтрак|Гарнир|Каши|Сырники|Омлет|Готовые комплекс|Хумус|Протеинов|Закуски/;
const SOFT_CHEESE = /моцарел|рикотт|буррат|страчат|творожн|маскарпоне|фет[аы]|брынз|сулугуни|адыгейск|халлум/i;
const COOKED = /вар[её]н|отварн|запеч|жарен|тушен|приготовл|готов/i;
const SHELF_STABLE_ROLE = new Set(['fruit', 'veg', 'bread', 'treat', 'drink', 'snack']);

export function highRiskPerishable(p: Product): boolean {
  if (p.category === 'Сыры') return SOFT_CHEESE.test(p.name);
  if (RISK_CATEGORY.test(p.category)) return true;
  if (p.needsCooking) return true;
  if (['meal', 'main', 'soup', 'salad', 'sandwich', 'breakfast', 'dairy'].includes(p.role)) return true;
  if (p.role === 'dessert') return p.store !== 'reference';
  if (SHELF_STABLE_ROLE.has(p.role)) return false;
  // Справочник: крупы, макароны, бобовые — сухие хранятся, приготовленные — нет
  return COOKED.test(p.name);
}

/**
 * Можно ли предлагать эту партию в подсказках («есть дома»):
 * expired — срок истёк (по дате с упаковки, по сроку после вскрытия от производителя или по примерной оценке);
 * uncertain — скоропортящееся, а когда открыли или до какого числа хранить — неизвестно: нужно подтверждение человека
 *   («Сохранить срок» в холодильнике). Единого срока «для молочного» нет: опираемся на данные производителя или на человека;
 * ok — можно предлагать. Есть продукт вручную можно всегда: это только про автоматические подсказки.
 */
export type LotSafety = 'ok' | 'expired' | 'uncertain';
export const UNDATED_FRESH_DAYS = 2;

export function lotSafety(f: FridgeItem, p: Product | undefined, today: string): LotSafety {
  if (f.pantry) return 'ok';
  const ref = expiryRef(today);
  if (f.expiresAt && f.expiresAt < ref) return 'expired';
  if (!p || !highRiskPerishable(p)) return 'ok';
  const userDate = !!f.expiresAt && !f.expiresApprox;
  // 1.47.0: еда без заводской упаковки (общий справочник: сваренная каша, запечённая курица, голубцы) — «вскрытие» ничего
  // не меняет: срок считается от приготовления или покупки, и дата на партии и есть этот срок
  if (f.opened && p.homeCooked) return f.expiresAt ? 'ok' : f.purchasedAt && daysBetween(f.purchasedAt, today) <= UNDATED_FRESH_DAYS ? 'ok' : 'uncertain';
  if (f.opened) {
    const h = p.shelfLife?.openedHours;
    // Срок после вскрытия от производителя (сайт, приложение, этикетка): считаем от даты вскрытия
    if (h != null && f.openedAt) return addDays(f.openedAt, Math.floor(h / 24)) < ref ? 'expired' : 'ok';
    // Иначе — только если человек сам указал срок после того, как открыл
    const confirmed = !!f.expiryCheckedAt && userDate && (!f.openedAt || f.expiryCheckedAt >= f.openedAt);
    return confirmed ? 'ok' : 'uncertain';
  }
  if (f.expiresAt) return 'ok';
  // Закрытое без даты: только что купленное считаем свежим, дальше — спросить дату с упаковки
  return f.purchasedAt && daysBetween(f.purchasedAt, today) <= UNDATED_FRESH_DAYS ? 'ok' : 'uncertain';
}

/** Запасы для подсказок (подбор, рацион, сборка, «есть дома»): без просроченного и без неподтверждённого скоропортящегося. */
export function recommendableStock(items: FridgeItem[], find: (id: string) => Product | undefined, today: string): FridgeItem[] {
  return items.filter((f) => lotSafety(f, find(f.productId), today) === 'ok');
}
