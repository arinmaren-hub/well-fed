import { addDays, dayHour, daysBetween } from './dates';
import { sumNutrients } from './nutrition';
import { MEAL_SHARE, mealSlots } from './targets';
import { learnWindows } from './mealTiming';
import type { DiaryEntry, MealType, Profile } from './types';

export function entriesFor(diary: DiaryEntry[], date: string) {
  return diary.filter((e) => e.date === date);
}

export function dayTotals(diary: DiaryEntry[], date: string) {
  return sumNutrients(entriesFor(diary, date).filter((e) => e.source !== 'skip').map((e) => e.nutrients));
}

export function loggedMeals(diary: DiaryEntry[], date: string): Set<MealType> {
  return new Set(entriesFor(diary, date).map((e) => e.meal));
}


/** Приёмы пищи, время которых прошло, а записи нет. Только для внутренней логики: не считаем, что еда была, и не спрашиваем об этом. */
export function unrecordedMeals(profile: Profile, diary: DiaryEntry[], date: string, hour: number): MealType[] {
  const logged = loggedMeals(diary, date);
  const end = learnWindows(diary, date).end;
  return mealSlots(profile.mealsPerDay, false).filter((m) => !logged.has(m) && dayHour(hour) >= end[m]);
}

export interface DayBudget {
  target: number;
  eaten: ReturnType<typeof dayTotals>;
  kcalLeft: number;
  proteinLeft: number;
  remainingSlots: MealType[];
  over: boolean;
  /** Внутренний признак для подбора: прошло время приёма пищи без записи. На экране не показывается и не означает, что еда была. */
  incomplete: boolean;
  /** Приёмы с записями сегодня */
  logged?: MealType[];
}

export function dayBudget(profile: Profile, diary: DiaryEntry[], date: string, hour: number): DayBudget {
  const eaten = dayTotals(diary, date);
  const logged = loggedMeals(diary, date);
  const slots = mealSlots(profile.mealsPerDay, profile.snacks);
  const unrecorded = unrecordedMeals(profile, diary, date, hour);
  // 1.21.1: время «прошло» — по привычкам человека, если они выучены (поздний завтрак не считается пропущенным)
  const end = learnWindows(diary, date).end;
  const remainingSlots = slots.filter((m) => !logged.has(m) && !(dayHour(hour) >= end[m] && m !== 'snack'));
  const proteinMid = (profile.proteinMin + profile.proteinMax) / 2;
  return {
    target: profile.calorieTarget,
    eaten,
    kcalLeft: profile.calorieTarget - eaten.kcal,
    proteinLeft: Math.max(0, proteinMid - eaten.protein),
    remainingSlots,
    over: eaten.kcal > profile.calorieTarget,
    incomplete: unrecorded.length > 0,
    logged: [...logged],
  };
}

/**
 * Бюджет конкретного приёма пищи (1.21.0, «без долга»).
 * Незаписанный прошедший приём — неизвестность, а не голод: его обычная доля дня не переносится на оставшиеся приёмы,
 * поэтому поздний первый записанный приём остаётся обычного размера. Остаток дня не «добивается» одним приёмом,
 * а после сытного дня следующий приём не урезается: только мягкий коридор вокруг обычного размера.
 * Белок — от нижней границы настроенного диапазона (сама цель в настройках не меняется) и с реалистичной плотностью:
 * не больше ~40 % калорий приёма. Это ориентир для ранжирования, а не требование к приёму.
 */
export function mealBudget(profile: Profile, b: DayBudget, meal: MealType): { kcal: number; protein: number } {
  const all = mealSlots(profile.mealsPerDay, profile.snacks);
  const allShare = all.reduce((s, m) => s + MEAL_SHARE[m], 0) || 1;
  const slots = b.remainingSlots.includes(meal) ? b.remainingSlots : [...b.remainingSlots, meal];
  // Доли прошедших незаписанных приёмов остаются «за ними»: делим остаток так, будто они были обычного размера
  const unknown = all.filter((m) => !slots.includes(m) && !(b.logged ?? []).includes(m));
  const unknownKcal = profile.calorieTarget * unknown.reduce((s, m) => s + MEAL_SHARE[m], 0) / allShare;
  const shareSum = slots.reduce((s, m) => s + MEAL_SHARE[m], 0) || 1;
  const share = MEAL_SHARE[meal] / shareSum;
  const normal = profile.calorieTarget * MEAL_SHARE[meal] / allShare;
  // Сколько дня реально «свободно»: цель минус записанное и минус обычные доли прошедших незаписанных приёмов
  const free = profile.calorieTarget - b.eaten.kcal - unknownKcal;
  const kcal = Math.min(normal * 1.2, Math.max(normal * 0.8, free * share));
  const proteinNormal = profile.proteinMin * MEAL_SHARE[meal] / allShare;
  const unknownProtein = profile.proteinMin * unknown.reduce((s, m) => s + MEAL_SHARE[m], 0) / allShare;
  const proteinFree = Math.max(0, profile.proteinMin - b.eaten.protein - unknownProtein);
  let protein = Math.min(proteinNormal * 1.2, Math.max(proteinNormal * 0.7, proteinFree * share));
  protein = Math.min(protein, (kcal * 0.4) / 4);
  protein = Math.max(meal === 'snack' ? 8 : 20, protein);
  return { kcal: Math.round(kcal), protein: Math.round(protein) };
}

/** Дни без записей в периоде — для сообщения после перерыва. */
export function daysWithoutRecords(diary: DiaryEntry[], today: string): number {
  if (!diary.length) return 0;
  const last = diary.reduce((m, e) => (e.date > m && e.date < today ? e.date : m), '');
  if (!last) return 0;
  return Math.max(0, daysBetween(last, today) - 1);
}

export function recentProductIds(diary: DiaryEntry[], today: string, days: number): Map<string, number> {
  const from = addDays(today, -days);
  const map = new Map<string, number>();
  for (const e of diary) {
    if (!e.productId || e.date < from || e.date > today) continue;
    const age = daysBetween(e.date, today);
    const prev = map.get(e.productId);
    if (prev == null || age < prev) map.set(e.productId, age);
  }
  return map;
}
