import { addDays, dayHour, daysBetween } from './dates';
import { sumNutrients } from './nutrition';
import { MEAL_SHARE, mealSlots } from './targets';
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

const SLOT_END_HOUR: Record<MealType, number> = { breakfast: 12, lunch: 16, snack: 18, dinner: 22 };

/** Приёмы пищи, время которых прошло, а записи нет. Только для внутренней логики: не считаем, что еда была, и не спрашиваем об этом. */
export function unrecordedMeals(profile: Profile, diary: DiaryEntry[], date: string, hour: number): MealType[] {
  const logged = loggedMeals(diary, date);
  return mealSlots(profile.mealsPerDay, false).filter((m) => !logged.has(m) && dayHour(hour) >= SLOT_END_HOUR[m]);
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
}

export function dayBudget(profile: Profile, diary: DiaryEntry[], date: string, hour: number): DayBudget {
  const eaten = dayTotals(diary, date);
  const logged = loggedMeals(diary, date);
  const slots = mealSlots(profile.mealsPerDay, profile.snacks);
  const unrecorded = unrecordedMeals(profile, diary, date, hour);
  const remainingSlots = slots.filter((m) => !logged.has(m) && !(dayHour(hour) >= SLOT_END_HOUR[m] && m !== 'snack'));
  const proteinMid = (profile.proteinMin + profile.proteinMax) / 2;
  return {
    target: profile.calorieTarget,
    eaten,
    kcalLeft: profile.calorieTarget - eaten.kcal,
    proteinLeft: Math.max(0, proteinMid - eaten.protein),
    remainingSlots,
    over: eaten.kcal > profile.calorieTarget,
    incomplete: unrecorded.length > 0,
  };
}

/**
 * Бюджет конкретного приёма пищи. Никогда не предлагает «пропустить» или урезать сверх меры:
 * даже если день уже превышен, приём пищи остаётся обычным, просто без излишеств.
 */
export function mealBudget(profile: Profile, b: DayBudget, meal: MealType): { kcal: number; protein: number } {
  const slots = b.remainingSlots.includes(meal) ? b.remainingSlots : [...b.remainingSlots, meal];
  const shareSum = slots.reduce((s, m) => s + MEAL_SHARE[m], 0) || 1;
  const share = MEAL_SHARE[meal] / shareSum;
  const normal = profile.calorieTarget * MEAL_SHARE[meal] / (mealSlots(profile.mealsPerDay, profile.snacks).reduce((s, m) => s + MEAL_SHARE[m], 0) || 1);
  const floor = normal * 0.65;
  const ceil = normal * 1.6;
  const kcal = Math.min(ceil, Math.max(floor, b.kcalLeft * share));
  const proteinNormal = ((profile.proteinMin + profile.proteinMax) / 2) * MEAL_SHARE[meal];
  const protein = Math.max(meal === 'snack' ? 8 : 20, Math.min(b.proteinLeft * share, proteinNormal * 1.8), proteinNormal * 0.7);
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
