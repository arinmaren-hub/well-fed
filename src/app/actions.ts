// Общие действия с данными: съел, купил, оставил на потом и т. д.
import { addProduce, addToFridge, consumeFromFridge, diaryEntryFor } from '../domain/fridge';
import { produceModel } from '../domain/naturalUnits';
import { expiryRef, nowTime, todayISO, uid } from '../domain/dates';
import { chosen, hotLearning } from '../domain/prefs';
import { mealByTime } from '../domain/targets';
import type { AppData, ComboItem, DiaryEntry, MealType, Product } from '../domain/types';

export const currentMeal = (): MealType => mealByTime(new Date().getHours());

export function logEaten(d: AppData, p: Product, grams: number, meal: MealType, date = todayISO()): AppData {
  const entry = diaryEntryFor(p, grams, date, meal);
  return { ...d, diary: [...d.diary, entry], prefs: hotLearning(chosen(d.prefs, [p.id], date), p.serve === 'hot') };
}

/** Партия для списания: непросроченная, с ближайшим сроком (FIFO по сроку годности). */
export function pickLot(fridge: AppData['fridge'], productId: string, today: string) {
  const ref = expiryRef(today);
  return fridge
    .filter((x) => x.productId === productId && x.remainingGrams > 0 && !(x.expiresAt && x.expiresAt < ref))
    .sort((a, b) => (a.expiresAt ?? '9999').localeCompare(b.expiresAt ?? '9999') || a.purchasedAt.localeCompare(b.purchasedAt))[0];
}

export function logCombo(d: AppData, items: ComboItem[], meal: MealType, find: (id: string) => Product | undefined, today = todayISO()): AppData {
  let next = d;
  for (const i of items) {
    const p = find(i.productId);
    if (!p) continue;
    // Если продукт есть дома — списываем из холодильника, начиная с партии с ближайшим сроком
    let rest = i.grams;
    for (let guard = 0; rest > 1 && guard < 20; guard++) {
      const f = pickLot(next.fridge, p.id, today);
      if (!f) break;
      const r = consumeFromFridge(next.fridge, f.id, rest, p, today, meal);
      next = { ...next, fridge: r.fridge, diary: [...next.diary, r.entry], prefs: chosen(next.prefs, [p.id], today) };
      rest -= r.entry.grams ?? rest;
    }
    if (rest > 1) next = logEaten(next, p, rest, meal, today);
  }
  return next;
}

export function recordPurchase(d: AppData, p: Product, packs: number): AppData {
  // Купили — значит, продукт есть: отметки «не было в прошлые визиты» сбрасываются
  let missingHistory = d.missingHistory;
  if (missingHistory?.[p.id]) { missingHistory = { ...missingHistory }; delete missingHistory[p.id]; }
  return { ...d, missingHistory, purchases: [...d.purchases, { id: uid(), date: todayISO(), productId: p.id, packs }] };
}

/** Купил: в холодильник, в дневник ничего не пишем. */
export function buy(d: AppData, p: Product, packs: number): AppData {
  return recordPurchase({ ...d, fridge: addToFridge(d.fridge, p, packs, todayISO()) }, p, packs);
}

/**
 * 1.21.0: покупка в естественных единицах. Свежие овощи и фрукты россыпью (общие продукты, весовой товар) — штуками
 * или примерным весом, без выдуманной «упаковки»: 4 мандарина и съеденный один дают около 3 мандаринов дома, а не остаток пачки.
 * Остальное — упаковками, как раньше.
 */
export function buyNatural(d: AppData, p: Product, edibleGrams: number, packs: number): AppData {
  const m = produceModel(p);
  if (!m || !m.loose) return buy(d, p, packs);
  const amount = m.kind === 'piece' ? { pieces: Math.max(1, Math.ceil(edibleGrams / m.unitGrams - 0.05)) } : { grossGrams: Math.max(50, Math.round(edibleGrams / 50) * 50) };
  return recordPurchase({ ...d, fridge: addProduce(d.fridge, p, todayISO(), amount) }, p, 1);
}

/** Купил и съел часть сейчас — с учётом свежих продуктов россыпью. */
export function buyAndEatNatural(d: AppData, p: Product, edibleGrams: number, packs: number, eatGrams: number, meal: MealType): AppData {
  const m = produceModel(p);
  if (!m || !m.loose) return buyAndEat(d, p, packs, eatGrams, meal);
  return logCombo(buyNatural(d, p, Math.max(edibleGrams, eatGrams), packs), [{ productId: p.id, grams: eatGrams }], meal, (id) => (id === p.id ? p : undefined));
}

/**
 * Купил и съел часть сейчас: съеденное — в дневник, остаток упаковок — в холодильник.
 * eatGrams может быть меньше упаковки («съел половину») — тогда открытая упаковка с остатком уходит в холодильник.
 */
export function buyAndEat(d: AppData, p: Product, packs: number, eatGrams: number, meal: MealType): AppData {
  let next = recordPurchase(logEaten(d, p, eatGrams, meal), p, packs);
  const total = packs * p.packageWeight;
  let left = total - eatGrams;
  const fullPacks = Math.floor(left / p.packageWeight + 1e-6);
  const partial = left - fullPacks * p.packageWeight;
  if (fullPacks > 0) next = { ...next, fridge: addToFridge(next.fridge, p, fullPacks, todayISO()) };
  if (partial > 1) next = { ...next, fridge: addToFridge(next.fridge, p, 1, todayISO(), null, Math.round(partial)) };
  left = 0;
  return next;
}

export function quickEstimate(d: AppData, meal: MealType, kcal: number, label: string): AppData {
  const entry: DiaryEntry = {
    id: uid(), date: todayISO(), time: nowTime(), meal, productId: null, name: label, grams: null,
    nutrients: { kcal, protein: Math.round(kcal * 0.05), fat: null, carbs: null, fiber: null },
    approximate: true, source: 'estimate',
  };
  return { ...d, diary: [...d.diary, entry] };
}

export function markSkipped(d: AppData, meal: MealType, date = todayISO()): AppData {
  const entry: DiaryEntry = {
    id: uid(), date, time: nowTime(), meal, productId: null, name: 'Пропущено', grams: null,
    nutrients: { kcal: 0, protein: 0, fat: 0, carbs: 0, fiber: null }, approximate: false, source: 'skip',
  };
  return { ...d, diary: [...d.diary, entry] };
}
