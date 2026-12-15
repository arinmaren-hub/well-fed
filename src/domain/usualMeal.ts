// «Как обычно»: повтор настоящей привычки, а не последнего приёма пищи.
// Инцидент 2026-12-13 (1.41.1): вечером «Ужин как обычно?» предложил скопировать ужин прошлого дня из 15 блюд (≈4300 ккал).
// Аудит перед бетой (1.44.0): один раз съеденное, принятая подсказка приложения или прошлый «Как обычно» — ещё не привычка.
// Привычка — один и тот же обычный приём, выбранный самим человеком не меньше 3 разных дней за 30 дней.
import { addDays } from './dates';
import type { DiaryEntry, MealType } from './types';
import { comboKey, comboOffKey, entryKey, isHabitEvidence, occasions, singleOffKey, type HabitsOff } from '../recommend/habits';

/** Больше стольких записей — уже не «обычный» приём, а скорее проверка приложения или ошибка */
export const USUAL_MAX_ENTRIES = 4;
/** Доля дневной нормы калорий, больше которой один приём «как обычно» не предлагаем */
export const USUAL_MAX_SHARE = 0.6;
/** Сколько разных дней с самостоятельным выбором того же приёма нужно, чтобы назвать его привычкой */
export const USUAL_MIN_DAYS = 3;
/** За какой период ищем эти дни */
export const USUAL_WINDOW_DAYS = 30;
/** Последний раз — не давнее этого: давно не повторявшееся уже не «обычно» */
export const USUAL_RECENT_DAYS = 14;
/**
 * После этапа 4: запись без отметки происхождения (сделана до 1.44.0) могла быть и своим выбором, и принятой подсказкой —
 * это неизвестно, и мы этого не придумываем. Такой день считается за половину своего: «Как обычно» только из старых записей
 * появляется при 6 днях из 30, а один свой день вместе со старыми — как раньше. История не меняется.
 */
export const USUAL_UNKNOWN_WEIGHT = 0.5;

const keyOf = (e: DiaryEntry) => e.productId ?? e.name.trim().toLowerCase();

/** Набор записей одного приёма похож на обычную еду: немного блюд, без повторов, разумная калорийность (известная её часть) */
export function isOrdinaryMeal(entries: DiaryEntry[], calorieTarget: number): boolean {
  if (!entries.length || entries.length > USUAL_MAX_ENTRIES) return false;
  if (new Set(entries.map(keyOf)).size !== entries.length) return false;
  const kcal = entries.reduce((s, e) => s + (e.nutrients.kcalUnknown ? 0 : e.nutrients.kcal), 0);
  return kcal <= calorieTarget * USUAL_MAX_SHARE;
}

export interface UsualMeal {
  /** Записи последнего такого приёма: что повторить */
  entries: DiaryEntry[];
  /** В скольких разных днях за 30 дней человек сам выбирал этот приём */
  days: number;
  lastDate: string;
  /** Известная часть калорийности */
  kcal: number;
  /** У части записей калорийность неизвестна: kcal — нижняя граница, а не итог */
  kcalUnknown: boolean;
}

/** Забыта ли привычка (весь набор или любой его продукт) к дате этого приёма */
function forgotten(keys: string[], date: string, off?: HabitsOff): boolean {
  if (!off) return false;
  const marks = [keys.length > 1 ? comboOffKey(keys) : singleOffKey(keys[0]), ...keys.map(singleOffKey)];
  return marks.some((k) => off[k] != null && date <= off[k]);
}

/**
 * Привычный приём пищи для «Как обычно» или null.
 * Считаются только самостоятельные выборы: принятые подсказки приложения и повторы «Как обычно» не подтверждают привычку
 * (записи без отметки о происхождении — до 1.44.0 — считаются как раньше: их происхождение неизвестно).
 * Ничего, если сегодня этот приём уже записан, привычку «забыли» или её последний раз был давно.
 */
export function usualMeal(diary: DiaryEntry[], meal: MealType, today: string, calorieTarget: number, off?: HabitsOff): UsualMeal | null {
  if (diary.some((e) => e.date === today && e.meal === meal)) return null;
  const from = addDays(today, -(USUAL_WINDOW_DAYS - 1));
  const recent = diary.filter((e) => e.meal === meal && e.source !== 'skip' && e.date < today && e.date >= from);
  const by = new Map<string, { dates: Set<string>; own: Set<string>; last: DiaryEntry[]; lastDate: string }>();
  for (const occ of occasions(recent)) {
    if (!occ.every(isHabitEvidence) || !isOrdinaryMeal(occ, calorieTarget)) continue;
    const keys = [...new Set(occ.map(entryKey))].sort();
    const date = occ[0].date;
    if (forgotten(keys, date, off)) continue;
    const ck = comboKey(keys);
    const x = by.get(ck) ?? { dates: new Set<string>(), own: new Set<string>(), last: occ, lastDate: date };
    x.dates.add(date);
    if (occ.every((e) => e.origin != null)) x.own.add(date);
    if (date >= x.lastDate) { x.last = occ; x.lastDate = date; }
    by.set(ck, x);
  }
  const recentFrom = addDays(today, -USUAL_RECENT_DAYS);
  const best = [...by.values()]
    .filter((x) => x.own.size + (x.dates.size - x.own.size) * USUAL_UNKNOWN_WEIGHT >= USUAL_MIN_DAYS && x.lastDate >= recentFrom)
    .sort((a, b) => b.dates.size - a.dates.size || (a.lastDate < b.lastDate ? 1 : -1))[0];
  if (!best) return null;
  const entries = [...best.last].sort((a, b) => (a.time ?? '').localeCompare(b.time ?? ''));
  return {
    entries, days: best.dates.size, lastDate: best.lastDate,
    kcal: entries.reduce((s, e) => s + (e.nutrients.kcalUnknown ? 0 : e.nutrients.kcal), 0),
    kcalUnknown: entries.some((e) => e.nutrients.kcalUnknown),
  };
}

/** Совместимость: только записи привычного приёма (пусто, если привычки нет) */
export function usualMealEntries(diary: DiaryEntry[], meal: MealType, today: string, calorieTarget: number, off?: HabitsOff): DiaryEntry[] {
  return usualMeal(diary, meal, today, calorieTarget, off)?.entries ?? [];
}
