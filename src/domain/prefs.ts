import type { Preferences } from './types';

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
