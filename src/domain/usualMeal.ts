// «Как обычно» (1.41.1): повторяем только то, что похоже на один обычный приём пищи.
// Инцидент 2026-12-13: вечером «Ужин как обычно?» предложил скопировать ужин прошлого дня из 15 блюд
// (≈4300 ккал, с повторами), и одно нажатие записало всё это в сегодня. Теперь такой «ужин» не считается обычным.
import { addDays } from './dates';
import type { DiaryEntry, MealType } from './types';

/** Больше стольких записей — уже не «обычный» приём, а скорее проверка приложения или ошибка */
export const USUAL_MAX_ENTRIES = 4;
/** Доля дневной нормы калорий, больше которой один приём «как обычно» не предлагаем */
export const USUAL_MAX_SHARE = 0.6;

const keyOf = (e: DiaryEntry) => e.productId ?? e.name.trim().toLowerCase();

/** Набор записей одного приёма похож на обычную еду: немного блюд, без повторов, разумная калорийность */
export function isOrdinaryMeal(entries: DiaryEntry[], calorieTarget: number): boolean {
  if (!entries.length || entries.length > USUAL_MAX_ENTRIES) return false;
  if (new Set(entries.map(keyOf)).size !== entries.length) return false;
  const kcal = entries.reduce((s, e) => s + (e.nutrients.kcalUnknown ? 0 : e.nutrients.kcal), 0);
  return kcal <= calorieTarget * USUAL_MAX_SHARE;
}

/** Последний за 7 дней обычный такой же приём пищи; ничего, если сегодня он уже записан */
export function usualMealEntries(diary: DiaryEntry[], meal: MealType, today: string, calorieTarget: number): DiaryEntry[] {
  if (diary.some((e) => e.date === today && e.meal === meal)) return [];
  const from = addDays(today, -7);
  const days = [...new Set(diary.filter((e) => e.meal === meal && e.source !== 'skip' && e.date < today && e.date >= from).map((e) => e.date))].sort().reverse();
  for (const d of days) {
    const list = diary.filter((e) => e.date === d && e.meal === meal && e.source !== 'skip');
    if (isOrdinaryMeal(list, calorieTarget)) return list;
  }
  return [];
}
