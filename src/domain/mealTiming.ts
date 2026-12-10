// 1.21.1: время приёмов пищи по привычкам. Начало суток приложения (5:00) — отдельно; здесь только «когда он обычно ест».
// Учимся только на подтверждённых записях и только когда наблюдений достаточно. По редким записям ничего не выводим:
// ни время подъёма, ни пропущенные приёмы. Без данных — гибкие значения по умолчанию.
import { addDays, dayMinutes } from './dates';
import type { DiaryEntry, MealType } from './types';

export interface MealWindows {
  /** Обычное время приёма (часы внутри суток приложения, 25 = 1:00 ночи), если выучено */
  usual: Partial<Record<MealType, number>>;
  /** Не раньше какого часа время приёма считается прошедшим (без записи — просто неизвестно, см. day.ts) */
  end: Record<MealType, number>;
}

export const DEFAULT_END: Record<MealType, number> = { breakfast: 12, lunch: 16, snack: 18, dinner: 22 };
/** Сколько записей и разных дней нужно, чтобы считать время привычкой */
export const MIN_ENTRIES = 6;
export const MIN_DAYS = 4;

const cache = new WeakMap<DiaryEntry[], { today: string; w: MealWindows }>();

export function learnWindows(diary: DiaryEntry[], today: string): MealWindows {
  const c = cache.get(diary);
  if (c && c.today === today) return c.w;
  const from = addDays(today, -28);
  const by = new Map<MealType, { mins: number[]; days: Set<string> }>();
  for (const e of diary) {
    if (e.date < from || e.date > today || e.source === 'skip') continue;
    const m = dayMinutes(e.time);
    if (m == null) continue;
    const r = by.get(e.meal) ?? { mins: [], days: new Set<string>() };
    r.mins.push(m); r.days.add(e.date);
    by.set(e.meal, r);
  }
  const usual: MealWindows['usual'] = {};
  for (const [meal, r] of by) {
    if (r.mins.length < MIN_ENTRIES || r.days.size < MIN_DAYS) continue;
    const s = [...r.mins].sort((a, b) => a - b);
    usual[meal] = s[Math.floor(s.length / 2)] / 60;
  }
  // Окно только расширяется к позднему времени (поздний завтрак, ужин после полуночи), но не сужается:
  // раннее «время прошло» по редким данным было бы выводом о пропуске
  const end = { ...DEFAULT_END };
  for (const meal of Object.keys(DEFAULT_END) as MealType[]) {
    const u = usual[meal];
    if (u != null) end[meal] = Math.min(DEFAULT_END[meal] + 6, Math.max(DEFAULT_END[meal], u + 3));
  }
  const w = { usual, end };
  cache.set(diary, { today, w });
  return w;
}

let active: MealWindows | null = null;
/** Привычки текущего человека — задаются хранилищем при каждой отрисовке, как начало суток */
export function setActiveWindows(w: MealWindows | null) { active = w; }
export const activeWindows = () => active;

/**
 * Какой приём сейчас по времени (h — час внутри суток приложения, 25 = 1:00 ночи).
 * С выученными привычками границы сдвигаются к середине между обычными временами приёмов.
 */
export function mealAt(h: number, w: MealWindows | null = active): MealType | null {
  const u = w?.usual;
  if (!u || u.breakfast == null || u.lunch == null || u.dinner == null) return null;
  const bEnd = (u.breakfast + u.lunch) / 2;
  if (h < bEnd) return 'breakfast';
  const lEnd = Math.min(u.lunch + 2, (u.lunch + u.dinner) / 2);
  if (h < lEnd) return 'lunch';
  if (h < u.dinner - 1.5) return 'snack';
  // Поздний ужин после полуночи — ужин, а не «ночной перекус», если это его обычное время
  if (h <= u.dinner + 2.5) return 'dinner';
  return 'snack';
}
