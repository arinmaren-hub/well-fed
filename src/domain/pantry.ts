// 1.27.0: «Всегда дома» — список того, что должно быть дома всегда (масло, соль, мёд…).
// Это отметки поверх холодильника, а не второй склад: убрать из списка ≠ убрать из холодильника.
// «На исходе» и «Закончилось» кладут продукт в общую корзину (без повторов); покупка возвращает «Есть».
import type { AppData, FridgeItem, PantryStatus, Product } from './types';
import { todayISO, uid } from './dates';
import { recommendableStock } from './fridge';

export const PANTRY_LABEL: Record<PantryStatus, string> = { unknown: 'Не отмечено', have: 'Есть', low: 'На исходе', out: 'Закончилось' };

export const inPantry = (d: Pick<AppData, 'pantry'>, productId: string) => (d.pantry ?? []).some((x) => x.productId === productId);

export function addToPantry(d: AppData, productId: string, today = todayISO()): AppData {
  if (inPantry(d, productId)) return d;
  // Добавить в список ≠ «есть дома»: пока человек не отметил, статус неизвестен
  return { ...d, pantry: [...(d.pantry ?? []), { productId, status: 'unknown', addedAt: today }] };
}

/** Убрать из «Всегда дома». Холодильник и корзина не меняются. */
export function removeFromPantry(d: AppData, productId: string): AppData {
  return { ...d, pantry: (d.pantry ?? []).filter((x) => x.productId !== productId) };
}

/** Строка корзины по умолчанию — как «+» в магазине: справочник ≈ 100 г, остальное — одна упаковка. */
function cartLine(p: Product | undefined) {
  if (!p) return null;
  return { key: uid(), productId: p.id, packs: 1, grams: p.refUnits ? 100 : p.packageWeight };
}

/** Сменить отметку. «На исходе»/«Закончилось» — в корзину, если там такого ещё нет. */
export function setPantryStatus(d: AppData, productId: string, status: PantryStatus, find: (id: string) => Product | undefined): AppData {
  if (!inPantry(d, productId)) return d;
  let next: AppData = { ...d, pantry: (d.pantry ?? []).map((x) => (x.productId === productId ? { ...x, status } : x)) };
  if ((status === 'low' || status === 'out') && !(d.cart ?? []).some((l) => l.productId === productId)) {
    const line = cartLine(find(productId));
    if (line) next = { ...next, cart: [...(d.cart ?? []), line] };
  }
  return next;
}

/**
 * 1.31.0: что есть дома для подбора. Холодильник без «Закончилось» плюс отметки «Есть»/«На исходе» из «Всегда дома»
 * для того, чего в холодильнике нет (долгое хранение: масло, мёд, кофе), — как партия-метка pantry: true без срока.
 * «Не отмечено» не считается наличием: добавить в список ≠ есть дома. В дневник и списания эти метки не попадают.
 */
export function homeStock(d: Pick<AppData, 'fridge' | 'pantry'>, find: (id: string) => Product | undefined, today = todayISO()): FridgeItem[] {
  const list = d.pantry ?? [];
  const out = new Set(list.filter((x) => x.status === 'out').map((x) => x.productId));
  const real = out.size ? d.fridge.filter((f) => !out.has(f.productId)) : d.fridge;
  const stocked = new Set(real.filter((f) => f.remainingGrams > 0).map((f) => f.productId));
  const marks: FridgeItem[] = [];
  for (const x of list) {
    if ((x.status !== 'have' && x.status !== 'low') || stocked.has(x.productId)) continue;
    const p = find(x.productId);
    if (!p) continue;
    const w = p.packageWeight > 0 ? p.packageWeight : 100;
    marks.push({ id: `pantry-${p.id}`, productId: p.id, name: p.name, packageWeight: w, remainingGrams: w, purchasedAt: x.addedAt || today, expiresAt: null, opened: false, pantry: true });
  }
  return marks.length ? [...real, ...marks] : real;
}

/** Покупка подтверждена (корзина «Куплено…» или любая другая покупка): снова «Есть». */
export function restorePantry(d: AppData, productId: string): AppData {
  if (!(d.pantry ?? []).some((x) => x.productId === productId && x.status !== 'have')) return d;
  return { ...d, pantry: d.pantry!.map((x) => (x.productId === productId ? { ...x, status: 'have' } : x)) };
}

/**
 * 1.44.0: запасы для всех подсказок (подбор, рацион, сборка, карточки главного): «Всегда дома» + холодильник,
 * без просроченного и без скоропортящегося с неизвестным сроком после вскрытия (см. lotSafety).
 */
export function recommendationStock(d: Pick<AppData, 'fridge' | 'pantry'>, find: (id: string) => Product | undefined, today = todayISO()): FridgeItem[] {
  return recommendableStock(homeStock(d, find, today), find, today);
}
