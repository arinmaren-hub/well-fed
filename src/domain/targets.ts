import { dayHour, isLateNight } from './dates';
import { mealAt } from './mealTiming';
import type { Activity, MealType, Profile } from './types';

const ACTIVITY_FACTOR: Record<Activity, number> = { low: 1.2, moderate: 1.375, high: 1.55, very_high: 1.725 };
export const ACTIVITY_LABEL: Record<Activity, string> = {
  low: 'Мало двигаюсь',
  moderate: 'Умеренно',
  high: 'Много хожу',
  very_high: 'Очень активно',
};

/** Основной обмен по формуле Миффлина — Сан Жеора. */
export function bmr(p: Pick<Profile, 'sex' | 'age' | 'heightCm' | 'currentWeight'>): number {
  const base = 10 * p.currentWeight + 6.25 * p.heightCm - 5 * p.age;
  return p.sex === 'male' ? base + 5 : base - 161;
}

/** Оценка суточного расхода. Если есть данные WHOOP — берём среднее между формулой и WHOOP (ни одна оценка не точна). */
export function estimateTdee(p: Pick<Profile, 'sex' | 'age' | 'heightCm' | 'currentWeight' | 'activity' | 'whoopAvgKcal'>): number {
  const formula = bmr(p) * ACTIVITY_FACTOR[p.activity];
  if (p.whoopAvgKcal && p.whoopAvgKcal > 1000) return (formula + p.whoopAvgKcal) / 2;
  return formula;
}

/**
 * Предложение стартовых целей. Пользователь всегда может их изменить.
 * Дефицит умеренный: 15–20 % от расхода и не ниже безопасного минимума.
 */
export function suggestTargets(p: Pick<Profile, 'sex' | 'age' | 'heightCm' | 'currentWeight' | 'goalWeight' | 'activity' | 'whoopAvgKcal' | 'mode'>) {
  const tdee = estimateTdee(p);
  const floor = p.sex === 'male' ? 1600 : 1300;
  const calorieTarget = p.mode === 'maintain'
    ? Math.round(tdee / 50) * 50
    : Math.max(floor, Math.round((tdee * 0.82) / 50) * 50);
  const refWeight = Math.min(p.currentWeight, Math.max(p.goalWeight, p.currentWeight * 0.8));
  const proteinMin = Math.round((refWeight * 1.6) / 5) * 5;
  const proteinMax = Math.round((refWeight * 1.9) / 5) * 5;
  const fatTarget = Math.round((refWeight * 0.8) / 5) * 5;
  const fiberTarget = 30;
  return { calorieTarget, proteinMin, proteinMax, fatTarget, fiberTarget, tdee: Math.round(tdee) };
}

export function carbsTarget(p: Pick<Profile, 'calorieTarget' | 'proteinMin' | 'proteinMax' | 'fatTarget'>): number {
  const prot = (p.proteinMin + p.proteinMax) / 2;
  return Math.max(0, Math.round((p.calorieTarget - prot * 4 - p.fatTarget * 9) / 4));
}

/** Промежуточные цели: каждые 5 кг от старта к цели (включая цель). */
export function defaultMilestones(start: number, goal: number): number[] {
  if (!(start > goal)) return [goal];
  const out: number[] = [];
  let m = Math.floor(start / 5) * 5;
  if (m >= start) m -= 5;
  for (; m > goal; m -= 5) out.push(m);
  out.push(goal);
  return out;
}

export const MEAL_LABEL: Record<MealType, string> = {
  breakfast: 'Завтрак',
  lunch: 'Обед',
  dinner: 'Ужин',
  snack: 'Перекус',
};

export const MEAL_SHARE: Record<MealType, number> = { breakfast: 0.25, lunch: 0.35, dinner: 0.3, snack: 0.1 };

/** Приёмы пищи на день с учётом выбранного количества. */
export function mealSlots(mealsPerDay: number, snacks: boolean): MealType[] {
  const base: MealType[] =
    mealsPerDay <= 1 ? ['dinner'] : mealsPerDay === 2 ? ['lunch', 'dinner'] : ['breakfast', 'lunch', 'dinner'];
  const out = [...base];
  if (snacks || mealsPerDay >= 4) out.splice(out.length - 1, 0, 'snack');
  if (mealsPerDay >= 5) out.splice(1, 0, 'snack');
  return out;
}

/** Какой приём пищи логичен сейчас. */
export function mealByTime(hour: number): MealType {
  // 1.21.1: если привычное время приёмов уже выучено по записям — по нему (поздний завтрак, ужин после полуночи)
  const learned = mealAt(dayHour(hour));
  if (learned) return learned;
  // После полуночи, но до начала новых суток — поздний перекус, а не завтрак
  if (isLateNight(hour)) return 'snack';
  if (hour < 11) return 'breakfast';
  if (hour < 16) return 'lunch';
  if (hour < 18) return 'snack';
  return 'dinner';
}
