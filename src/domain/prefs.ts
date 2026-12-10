import type { Preferences } from './types';
import { addDays, daysBetween, todayISO } from './dates';

export const emptyPrefs = (): Preferences => ({ scores: {}, favorites: [], disliked: [], hotPreference: 0 });

const clamp = (n: number) => Math.max(-6, Math.min(10, n));

/** Период полураспада оценки, дней: через месяц без подтверждений прежний выбор весит вдвое меньше. */
export const PREF_HALF_LIFE_DAYS = 30;

/** Оценка продукта на сегодня с учётом давности (без даты — как есть: старые данные до 1.16). */
export function prefScore(p: Preferences, id: string, today: string): number {
  const s = p.scores[id] ?? 0;
  const at = p.scoreAt?.[id];
  if (!s || !at) return s;
  const age = Math.max(0, daysBetween(at, today));
  return s * Math.pow(0.5, age / PREF_HALF_LIFE_DAYS);
}

export function bump(p: Preferences, ids: string[], delta: number, today = todayISO()): Preferences {
  const scores = { ...p.scores };
  const scoreAt = { ...(p.scoreAt ?? {}) };
  for (const id of ids) {
    // Сначала «состарить» прежнюю оценку до сегодняшнего дня, потом добавить новое наблюдение
    const cur = Math.round(prefScore(p, id, today) * 100) / 100;
    scores[id] = clamp(cur + delta);
    scoreAt[id] = today;
  }
  return { ...p, scores, scoreAt };
}

/**
 * 1.21.3: откуда известно, что человек это съел. Сам выбрал (магазин, поиск, меню кафе) — сильный сигнал вкуса;
 * съел предложенное приложением — слабее (иначе подбор раскручивает сам себя); доедал открытую упаковку — почти не сигнал.
 */
export type LearnSource = 'independent' | 'accepted' | 'leftover';
const SOURCE_WEIGHT: Record<LearnSource, number> = { independent: 1, accepted: 0.4, leftover: 0.15 };

/**
 * Съедено: обучение вкусу с убывающей отдачей. Один день — одно наблюдение (несколько записей за день не складываются),
 * два дня подряд — почти одно и то же (одна покупка), и чем выше уже оценка, тем меньше добавляет каждый новый раз.
 * Избранное — отдельный явный сигнал, здесь не трогается.
 */
export function learnEaten(p: Preferences, ids: string[], source: LearnSource, today = todayISO()): Preferences {
  const scores = { ...p.scores };
  const scoreAt = { ...(p.scoreAt ?? {}) };
  let changed = false;
  for (const id of new Set(ids)) {
    const last = p.scoreAt?.[id];
    if (last === today && (p.scores[id] ?? 0) > 0) continue;
    const cur = Math.round(prefScore(p, id, today) * 100) / 100;
    let w = SOURCE_WEIGHT[source];
    if (last === addDays(today, -1)) w *= 0.5;
    if (cur > 0) w /= 1 + cur / 2;
    scores[id] = clamp(Math.round((cur + w) * 100) / 100);
    scoreAt[id] = today;
    changed = true;
  }
  return changed ? { ...p, scores, scoreAt } : p;
}

/** Выбор варианта или съеденное: +1; повторные отказы: −1. Явное «не люблю» — исключение. */
export const chosen = (p: Preferences, ids: string[], today?: string) => bump(p, ids, 1, today);
export const rejected = (p: Preferences, ids: string[], today?: string) => bump(p, ids, -0.5, today);

export function toggleFavorite(p: Preferences, id: string): Preferences {
  return { ...p, favorites: p.favorites.includes(id) ? p.favorites.filter((x) => x !== id) : [...p.favorites, id] };
}

export function dislike(p: Preferences, id: string): Preferences {
  return { ...p, disliked: p.disliked.includes(id) ? p.disliked : [...p.disliked, id], favorites: p.favorites.filter((x) => x !== id) };
}

export function undislike(p: Preferences, id: string): Preferences {
  return { ...p, disliked: p.disliked.filter((x) => x !== id) };
}

export function hotLearning(p: Preferences, hot: boolean): Preferences {
  const v = Math.max(-1, Math.min(1, p.hotPreference + (hot ? 0.05 : -0.05)));
  return { ...p, hotPreference: Math.round(v * 100) / 100 };
}

/** Запоминаем, что показывали в подборе сегодня, чтобы в следующий раз предложить другое. Храним 3 дня. */
export function markShown(p: Preferences, ids: string[], today: string): Preferences {
  const shown: NonNullable<Preferences['shown']> = {};
  for (const [id, r] of Object.entries(p.shown ?? {})) if (r.d >= addDays(today, -3)) shown[id] = r;
  for (const id of new Set(ids)) {
    const r = shown[id];
    shown[id] = r && r.d === today ? { d: today, n: r.n + 1 } : { d: today, n: 1 };
  }
  return { ...p, shown };
}

/** «Сегодня не хочется»: временное исключение до конца дня. Старые отметки убираем. */
export function notToday(p: Preferences, id: string, today: string): Preferences {
  const nt: Record<string, string> = {};
  for (const [k, d] of Object.entries(p.notToday ?? {})) if (d === today) nt[k] = d;
  nt[id] = today;
  return { ...p, notToday: nt };
}
export const isNotToday = (p: Preferences, id: string, today: string) => p.notToday?.[id] === today;

/** Сбросить обучение (оценки, показанное, тёплое/холодное), но не любимое и не постоянные исключения. */
export function resetLearning(p: Preferences): Preferences {
  return { ...p, scores: {}, scoreAt: {}, shown: {}, hotPreference: 0, notToday: {} };
}
