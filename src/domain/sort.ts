import { displayName } from './nutrition';

/** Русская сортировка А–Я: без учёта регистра, числа по значению («2» раньше «10»). */
const collator = new Intl.Collator('ru', { sensitivity: 'base', numeric: true });

/** Ключ сортировки: отображаемое название без бренда, веса и ведущих кавычек/знаков. */
export function sortKey(p: { name: string; brand?: string | null }): string {
  return displayName({ name: p.name }).replace(/^[^\p{L}\p{N}]+/u, '');
}

/** Новый массив, отсортированный по названию А–Я (при равенстве — по названию с брендом). */
export function sortByName<T extends { name: string; brand?: string | null }>(items: readonly T[]): T[] {
  const keyed = items.map((p) => ({ p, k: sortKey(p), d: displayName(p) }));
  keyed.sort((a, b) => collator.compare(a.k, b.k) || collator.compare(a.d, b.d));
  return keyed.map((x) => x.p);
}
