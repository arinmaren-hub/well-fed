// 1.30.0: приготовленное блюдо и съеденная доля (раздел 10 спецификации).
// Приготовлено целиком, съедена часть: из холодильника списываются ингредиенты всего блюда (только то, что там есть),
// в дневник — только съеденная доля (примерно: блюдо неоднородное). Остаток кладётся в холодильник одним готовым блюдом —
// только по подтверждению; потом его доедают как обычный продукт, ингредиенты второй раз не списываются.
import { logCombo, pickLot } from '../app/actions';
import { addDays, uid } from './dates';
import { consumeFromFridge } from './fridge';
import type { AppData, FridgeItem, MealType, Product } from './types';

/** Остаток домашнего блюда в холодильнике: 48 часов — осторожная оценка для смешанных блюд с мясом, рыбой, заправкой. */
export const LEFTOVER_HOURS = 48;
export const LEFTOVER_STORAGE = 'в холодильнике, в закрытом контейнере';
export const FRACTIONS: [number, string][] = [[0.25, '¼'], [0.5, '½'], [0.75, '¾'], [1, 'Всё']];

/** КБЖУ на 100 г всего блюда; неизвестное у любого ингредиента остаётся неизвестным, а не нулём. */
export function recipePer100(items: { p: Product; grams: number }[]): Product['per100'] | null {
  const total = items.reduce((s, i) => s + i.grams, 0);
  if (total <= 0) return null;
  const sum = (k: 'kcal' | 'protein' | 'fat' | 'carbs' | 'fiber') => {
    let s = 0;
    for (const i of items) { const v = i.p.per100[k]; if (v == null || !Number.isFinite(v)) return null; s += (v * i.grams) / 100; }
    return Math.round((s / total) * 1000) / 10;
  };
  const kcal = sum('kcal');
  if (kcal == null) return null;
  return { kcal, protein: sum('protein'), fat: sum('fat'), carbs: sum('carbs'), fiber: sum('fiber') } as Product['per100'];
}

export interface PrepareOpts { fraction: number; keep?: { name: string }; at?: string }

/**
 * Записать приготовленное блюдо: съеденная доля — в дневник (со списанием из холодильника), остальное от ингредиентов —
 * списать без записи в дневник (ушло в блюдо), остаток блюда — в холодильник, если подтверждено.
 */
export function prepareDish(d: AppData, items: { productId: string; grams: number }[], meal: MealType, find: (id: string) => Product | undefined, today: string, o: PrepareOpts): AppData {
  const f = Math.min(1, Math.max(0.05, o.fraction));
  const known = items.map((i) => ({ ...i, p: find(i.productId) })).filter((i): i is { productId: string; grams: number; p: Product } => !!i.p && i.grams > 0);
  const before = d.diary.length;
  let next = logCombo(d, known.map((i) => ({ productId: i.productId, grams: Math.round(i.grams * f) })), meal, find, today);
  // Доля от неоднородного блюда — оценка
  next = { ...next, diary: next.diary.map((e, n) => (n >= before ? { ...e, approximate: true } : e)) };
  if (f >= 1) return next;
  // Ингредиенты, ушедшие в остаток блюда: списываем из холодильника то, что там есть (без записи в дневник, без «фантомов»)
  let fridge = next.fridge;
  for (const i of known) {
    let rest = Math.round(i.grams * (1 - f));
    for (let guard = 0; rest > 1 && guard < 20; guard++) {
      const lot = pickLot(fridge, i.productId, today);
      if (!lot) break;
      const r = consumeFromFridge(fridge, lot.id, rest, i.p, today, meal);
      fridge = r.fridge;
      rest -= r.entry.grams ?? rest;
    }
  }
  next = { ...next, fridge };
  if (!o.keep) return next;
  const per100 = recipePer100(known);
  const left = Math.round(known.reduce((s, i) => s + i.grams, 0) * (1 - f));
  // Неизвестна калорийность или остаток — не придумываем запас в холодильнике
  if (!per100 || left < 10) return next;
  const at = o.at ?? new Date().toISOString();
  const name = o.keep.name.trim().slice(0, 60) || 'Приготовленное блюдо';
  const p: Product = {
    id: `prep-${uid()}`, store: 'user', name, manufacturer: null, category: 'Приготовлено дома', role: 'meal', meals: ['lunch', 'dinner'], cuisine: null,
    serve: 'cold', packageWeight: left, per100, price: null, url: null, allergens: [], allergensKnown: false, heating: 'none', heatingInstructions: null,
    airfryer: 'unknown', portionable: true, source: 'Приготовлено дома', checkedAt: today, reliability: 'user',
    prepared: { at, storage: LEFTOVER_STORAGE, hours: LEFTOVER_HOURS, from: known.map((i) => i.productId) },
  };
  const item: FridgeItem = { id: uid(), productId: p.id, name, packageWeight: left, remainingGrams: left, purchasedAt: today, expiresAt: addDays(today, LEFTOVER_HOURS / 24), expiresApprox: true, opened: true, openedAt: today };
  return { ...next, userProducts: [...next.userProducts, p], fridge: [...next.fridge, item] };
}
