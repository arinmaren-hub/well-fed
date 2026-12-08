import type { Preferences } from './types';
import { addDays } from './dates';

export const emptyPrefs = (): Preferences => ({ scores: {}, favorites: [], disliked: [], hotPreference: 0 });

const clamp = (n: number) => Math.max(-6, Math.min(10, n));

export function bump(p: Preferences, ids: string[], delta: number): Preferences {
  const scores = { ...p.scores };
  for (const id of ids) scores[id] = clamp((scores[id] ?? 0) + delta);
  return { ...p, scores };
}

/** Выбор варианта или съеденное: +1; повторные отказы: −1. Явное «не люблю» — исключение. */
export const chosen = (p: Preferences, ids: string[]) => bump(p, ids, 1);
export const rejected = (p: Preferences, ids: string[]) => bump(p, ids, -0.5);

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
  return { ...p, scores: {}, shown: {}, hotPreference: 0, notToday: {} };
}
