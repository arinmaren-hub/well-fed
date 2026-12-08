// Привычки (сводная спецификация §4): только подтверждённые записи «съел», не покупки и не планы.
// Привычка — не меньше 3 разных дней за последние 30. В любимое ничего само не добавляется.
import { daysBetween } from '../domain/dates';
import type { DiaryEntry } from '../domain/types';

export const HABIT_MIN_DAYS = 3;
export const HABIT_WINDOW_DAYS = 30;

/** Ключ записи: товар каталога или название (для оценок без товара). */
export const entryKey = (e: Pick<DiaryEntry, 'productId' | 'name'>) => e.productId ?? `name:${e.name}`;

export interface Habit { key: string; days: number; lastDate: string; last: DiaryEntry }

export function habits(diary: DiaryEntry[], today: string, filter: (e: DiaryEntry) => boolean = () => true,
  minDays = HABIT_MIN_DAYS, windowDays = HABIT_WINDOW_DAYS): Habit[] {
  const by = new Map<string, { days: Set<string>; last: DiaryEntry }>();
  for (const e of diary) {
    if (e.source === 'skip' || e.date > today || daysBetween(e.date, today) >= windowDays || !filter(e)) continue;
    const k = entryKey(e);
    const x = by.get(k) ?? { days: new Set<string>(), last: e };
    x.days.add(e.date);
    if (`${e.date} ${e.time}` >= `${x.last.date} ${x.last.time}`) x.last = e;
    by.set(k, x);
  }
  return [...by.entries()]
    .filter(([, x]) => x.days.size >= minDays)
    .map(([key, x]) => ({ key, days: x.days.size, lastDate: x.last.date, last: x.last }))
    // чаще и недавнее — выше
    .sort((a, b) => b.days - a.days || (a.lastDate < b.lastDate ? 1 : -1));
}
