// Общие действия с данными: съел, купил, оставил на потом и т. д.
import { addToFridge, consumeFromFridge, diaryEntryFor } from '../domain/fridge';
import { nowTime, todayISO, uid } from '../domain/dates';
import { chosen, hotLearning } from '../domain/prefs';
import { mealByTime } from '../domain/targets';
import type { AppData, ComboItem, DiaryEntry, MealType, Product } from '../domain/types';

export const currentMeal = (): MealType => mealByTime(new Date().getHours());

export function logEaten(d: AppData, p: Product, grams: number, meal: MealType, date = todayISO()): AppData {
  const entry = diaryEntryFor(p, grams, date, meal);
  return { ...d, diary: [...d.diary, entry], prefs: hotLearning(chosen(d.prefs, [p.id]), p.serve === 'hot') };
}

export function logCombo(d: AppData, items: ComboItem[], meal: MealType, find: (id: string) => Product | undefined): AppData {
  let next = d;
  for (const i of items) {
    const p = find(i.productId);
    if (!p) continue;
    // Если продукт есть дома — списываем из холодильника
    const f = next.fridge.find((x) => x.productId === p.id && x.remainingGrams > 0);
    if (f) {
      const r = consumeFromFridge(next.fridge, f.id, i.grams, p, todayISO(), meal);
      next = { ...next, fridge: r.fridge, diary: [...next.diary, r.entry], prefs: chosen(next.prefs, [p.id]) };
      const rest = i.grams - (r.entry.grams ?? 0);
      if (rest > 1) next = logEaten(next, p, rest, meal);
    } else next = logEaten(next, p, i.grams, meal);
  }
  return next;
}

export function recordPurchase(d: AppData, p: Product, packs: number): AppData {
  return { ...d, purchases: [...d.purchases, { id: uid(), date: todayISO(), productId: p.id, packs }] };
}

/** Купил: в холодильник, в дневник ничего не пишем. */
export function buy(d: AppData, p: Product, packs: number): AppData {
  return recordPurchase({ ...d, fridge: addToFridge(d.fridge, p, packs, todayISO()) }, p, packs);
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
