// Привычки (сводная спецификация §4): только подтверждённые записи «съел», не покупки и не планы.
// Привычка — не меньше 3 разных дней за последние 30. В любимое ничего само не добавляется.
import { dayMinutes, dayTimeKey, daysBetween } from '../domain/dates';
import type { DiaryEntry } from '../domain/types';

export const HABIT_MIN_DAYS = 3;
export const HABIT_WINDOW_DAYS = 30;

/** Ключ записи: товар каталога или название (для оценок без товара). */
export const entryKey = (e: Pick<DiaryEntry, 'productId' | 'name'>) => e.productId ?? `name:${e.name}`;

/** 1.36.0: забытые привычки (AppData.habitsOff). Записи до даты «Забыть» включительно не считаются — привычка может сложиться заново. */
export type HabitsOff = Record<string, string>;
export const singleOffKey = (key: string) => `p:${key}`;
export const comboOffKey = (keys: string[]) => `c:${comboKey(keys)}`;

export interface Habit { key: string; days: number; lastDate: string; last: DiaryEntry }

/**
 * 1.44.0: что может подтверждать привычку. Принятое предложение приложения (recommended) и повтор «Как обычно» (usual) —
 * не самостоятельный выбор: иначе приложение учится на своих же подсказках. Записи без origin (до 1.44.0) —
 * происхождение неизвестно; их не переименовываем и считаем как раньше.
 */
export const isHabitEvidence = (e: Pick<DiaryEntry, 'origin' | 'source'>) => e.source !== 'skip' && e.origin !== 'recommended' && e.origin !== 'usual';

/** Записи одного приёма дальше этого по времени — разные поводы (перекус в 11:00 и в 17:00), а не одна трапеза */
export const OCCASION_GAP_MIN = 90;

/**
 * 1.44.0: трапезы (поводы) из записей: один день и один приём пищи, записанные одним действием или близко по времени.
 * Совпадения даты и названия приёма недостаточно, чтобы объединять несвязанные записи.
 */
export function occasions(entries: DiaryEntry[]): DiaryEntry[][] {
  const by = new Map<string, DiaryEntry[]>();
  for (const e of entries) {
    if (e.source === 'skip') continue;
    const k = `${e.date}|${e.meal}`;
    const list = by.get(k);
    if (list) list.push(e); else by.set(k, [e]);
  }
  const out: DiaryEntry[][] = [];
  for (const list of by.values()) {
    const sorted = [...list].sort((a, b) => (dayMinutes(a.time) ?? 0) - (dayMinutes(b.time) ?? 0));
    let cur: DiaryEntry[] = [];
    let lastMin: number | null = null;
    for (const e of sorted) {
      const m = dayMinutes(e.time);
      const sameTx = !!e.txId && cur.some((x) => x.txId === e.txId);
      if (cur.length && !sameTx && m != null && lastMin != null && m - lastMin > OCCASION_GAP_MIN) { out.push(cur); cur = []; }
      cur.push(e);
      if (m != null) lastMin = m;
    }
    if (cur.length) out.push(cur);
  }
  return out;
}

export function habits(diary: DiaryEntry[], today: string, filter: (e: DiaryEntry) => boolean = () => true,
  minDays = HABIT_MIN_DAYS, windowDays = HABIT_WINDOW_DAYS, off?: HabitsOff): Habit[] {
  const by = new Map<string, { days: Set<string>; last: DiaryEntry }>();
  for (const e of diary) {
    if (!isHabitEvidence(e) || e.date > today || daysBetween(e.date, today) >= windowDays || !filter(e)) continue;
    const k = entryKey(e);
    const o = off?.[singleOffKey(k)];
    if (o && e.date <= o) continue;
    const x = by.get(k) ?? { days: new Set<string>(), last: e };
    x.days.add(e.date);
    if (dayTimeKey(e.date, e.time) >= dayTimeKey(x.last.date, x.last.time)) x.last = e;
    by.set(k, x);
  }
  return [...by.entries()]
    .filter(([, x]) => x.days.size >= minDays)
    .map(([key, x]) => ({ key, days: x.days.size, lastDate: x.last.date, last: x.last }))
    // чаще и недавнее — выше
    .sort((a, b) => b.days - a.days || (a.lastDate < b.lastDate ? 1 : -1));
}

/** Привычное сочетание: один и тот же набор продуктов в одном приёме пищи, не меньше 3 разных дней за 30. */
export interface ComboHabit { keys: string[]; days: number; lastDate: string; meal: DiaryEntry['meal']; entries: DiaryEntry[] }

export const comboKey = (keys: string[]) => [...new Set(keys)].sort().join('|');

const comboCache = new WeakMap<DiaryEntry[], Map<string, ComboHabit[]>>();

export function comboHabits(diary: DiaryEntry[], today: string, filter?: (e: DiaryEntry) => boolean,
  minDays = HABIT_MIN_DAYS, windowDays = HABIT_WINDOW_DAYS, off?: HabitsOff): ComboHabit[] {
  // Один и тот же дневник за день спрашивают много раз: кэшируем (только без фильтра)
  const cacheKey = `${today}:${minDays}:${windowDays}`;
  const useCache = !filter && !(off && Object.keys(off).length);
  if (useCache) { const c = comboCache.get(diary)?.get(cacheKey); if (c) return c; }
  const recent = diary.filter((e) => e.source !== 'skip' && e.date <= today && daysBetween(e.date, today) < windowDays && (!filter || filter(e)));
  const by = new Map<string, { days: Set<string>; last: DiaryEntry[]; lastDate: string; meal: DiaryEntry['meal']; keys: string[] }>();
  for (const es of occasions(recent)) {
    // 1.44.0: трапеза, где есть принятое предложение или повтор «Как обычно», сочетание как привычку не подтверждает
    if (!es.every(isHabitEvidence)) continue;
    const keys = [...new Set(es.map(entryKey))];
    if (keys.length < 2) continue;
    const ck = comboKey(keys);
    const date = es[0].date;
    const o = off?.[`c:${ck}`];
    if (o && date <= o) continue;
    const x = by.get(ck) ?? { days: new Set<string>(), last: es, lastDate: date, meal: es[0].meal, keys: keys.sort() };
    x.days.add(date);
    if (date >= x.lastDate) { x.last = es; x.lastDate = date; x.meal = es[0].meal; }
    by.set(ck, x);
  }
  // 1.21.3: привычка — повтор в разные поводы. Три дня подряд одного набора (обычно одна покупка, доедание) ещё не привычка:
  // нужен ещё один день или разброс дат шире трёх дней подряд
  const spread = (days: Set<string>) => { const d = [...days].sort(); return daysBetween(d[0], d[d.length - 1]); };
  const out = [...by.values()].filter((x) => x.days.size >= minDays + 1 || (x.days.size >= minDays && spread(x.days) >= minDays))
    .map((x) => ({ keys: x.keys, days: x.days.size, lastDate: x.lastDate, meal: x.meal, entries: x.last }))
    .sort((a, b) => b.days - a.days || (a.lastDate < b.lastDate ? 1 : -1));
  if (useCache) { const m = comboCache.get(diary) ?? new Map(); m.set(cacheKey, out); comboCache.set(diary, m); }
  return out;
}
