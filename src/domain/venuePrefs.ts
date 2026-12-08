// Избранные и недавние заведения: порядок списка «Я в кафе».
import type { VenuePrefs } from './types';

const empty = (): VenuePrefs => ({ favorites: [], recent: {} });

export function toggleVenueFavorite(v: VenuePrefs | undefined, id: string): VenuePrefs {
  const p = v ?? empty();
  return { ...p, favorites: p.favorites.includes(id) ? p.favorites.filter((x) => x !== id) : [...p.favorites, id] };
}

/** Отметить посещение. Храним 10 последних заведений. */
export function touchVenue(v: VenuePrefs | undefined, id: string, at: string): VenuePrefs {
  const p = v ?? empty();
  const recent = Object.fromEntries(Object.entries({ ...p.recent, [id]: at }).sort((a, b) => b[1].localeCompare(a[1])).slice(0, 10));
  const visits: Record<string, number> = {};
  for (const k of Object.keys(recent)) visits[k] = (p.visits?.[k] ?? 0) + (k === id ? 1 : 0);
  return { ...p, recent, visits };
}

/** Сначала любимые (в порядке добавления), потом посещённые (чаще и свежее выше), потом остальные в исходном порядке. */
export function orderVenues<T extends { id: string }>(list: T[], v: VenuePrefs | undefined): T[] {
  if (!v) return list;
  const rank = (x: T) => {
    const f = v.favorites.indexOf(x.id);
    if (f >= 0) return [0, f, ''] as const;
    const r = v.recent[x.id];
    return r ? ([1, 0, r] as const) : ([2, list.indexOf(x), ''] as const);
  };
  return [...list].sort((a, b) => {
    const ra = rank(a), rb = rank(b);
    if (ra[0] !== rb[0]) return ra[0] - rb[0];
    if (ra[0] === 1) return (v.visits?.[b.id] ?? 1) - (v.visits?.[a.id] ?? 1) || rb[2].localeCompare(ra[2]);
    return ra[1] - rb[1];
  });
}
