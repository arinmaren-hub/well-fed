// Гибкий план (сводная спецификация §9): меняются только затронутые приёмы пищи,
// записи о съеденном и запасы не трогаются, в плане ничего не списывается.
import { addDays } from '../domain/dates';
import { expiryState } from '../domain/fridge';
import type { FridgeItem, Plan } from '../domain/types';

/** «Сегодня поем вне дома» и обратно. Купленное остаётся дома. */
export function toggleAway(plan: Plan, dayIndex: number, mealIndex: number): Plan {
  return { ...plan, days: plan.days.map((d, di) => di !== dayIndex ? d : { ...d, meals: d.meals.map((m, mi) => mi !== mealIndex ? m : { ...m, away: !m.away }) }) };
}

/** «Не сегодня» / «Оставлю на завтра»: перенести приём на следующий день. Тот же приём завтра заменяется, остальное не меняется. */
export function moveToNextDay(plan: Plan, dayIndex: number, mealIndex: number): Plan {
  const day = plan.days[dayIndex];
  const meal = day.meals[mealIndex];
  const nextDate = addDays(day.date, 1);
  const days = plan.days.map((d, di) => di !== dayIndex ? d : { ...d, meals: d.meals.filter((_, mi) => mi !== mealIndex) });
  const ni = days.findIndex((d) => d.date === nextDate);
  const moved = { ...meal, away: false };
  if (ni < 0) days.splice(dayIndex + 1, 0, { date: nextDate, meals: [moved] });
  else {
    const nd = days[ni];
    const same = nd.meals.findIndex((m) => m.meal === meal.meal);
    days[ni] = { ...nd, meals: same < 0 ? [...nd.meals, moved] : nd.meals.map((m, k) => (k === same ? moved : m)) };
  }
  return { ...plan, days };
}

/** Что из приёма испортится к новой дате. Не подменяем молча: только предупреждаем. */
export function spoilsBy(plan: Plan, dayIndex: number, mealIndex: number, fridge: FridgeItem[]): string[] {
  const day = plan.days[dayIndex];
  const until = addDays(day.date, 1);
  const ids = new Set(day.meals[mealIndex].items.map((i) => i.productId));
  return fridge.filter((f) => ids.has(f.productId) && f.remainingGrams > 0 && (expiryState(f, until) === 'expired')).map((f) => f.name);
}
