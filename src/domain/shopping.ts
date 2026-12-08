// Список покупок: что человек сам убрал из списка.
// Убранное не возвращается само — ни после пересборки рациона, ни после перезагрузки или офлайна.
// Вернуть можно только явно: «Вернуть» в сообщении, «Вернуть в покупки» в рационе
// или «В список покупок» у варианта. Холодильник, дневник и вкусы не меняются.
import type { AppData, ComboItem } from './types';
import type { ShoppingLine } from '../recommend/planner';

/** Сколько отметок «убрано» храним: старые отбрасываем, чтобы данные не росли бесконечно. */
export const REMOVED_KEEP = 300;

export function removedSet(d: Pick<AppData, 'shoppingRemoved'>): Set<string> {
  return new Set(d.shoppingRemoved ?? []);
}

export interface Removal {
  next: AppData;
  /** Вернуть ровно то, что убрали, не трогая сделанное после. */
  undo: (cur: AppData) => AppData;
}

/** Убрать продукт из списка покупок. */
export function removeFromShopping(d: AppData, productId: string): Removal {
  const wasRemoved = (d.shoppingRemoved ?? []).includes(productId);
  const wasChecked = d.shoppingChecked.includes(productId);
  const extras = d.shoppingExtra.filter((x) => x.productId === productId);
  const removed = wasRemoved ? d.shoppingRemoved ?? [] : [...(d.shoppingRemoved ?? []), productId].slice(-REMOVED_KEEP);
  const next: AppData = {
    ...d,
    shoppingRemoved: removed,
    shoppingChecked: wasChecked ? d.shoppingChecked.filter((x) => x !== productId) : d.shoppingChecked,
    shoppingExtra: extras.length ? d.shoppingExtra.filter((x) => x.productId !== productId) : d.shoppingExtra,
  };
  const undo = (cur: AppData): AppData => {
    const present = new Set(cur.shoppingExtra);
    return {
      ...cur,
      shoppingRemoved: wasRemoved ? cur.shoppingRemoved : (cur.shoppingRemoved ?? []).filter((x) => x !== productId),
      shoppingChecked: wasChecked && !cur.shoppingChecked.includes(productId) ? [...cur.shoppingChecked, productId] : cur.shoppingChecked,
      shoppingExtra: [...cur.shoppingExtra, ...extras.filter((x) => !present.has(x))],
    };
  };
  return { next, undo };
}

/** Явно вернуть продукт в список (например, из рациона). */
export function restoreToShopping(d: AppData, productId: string): AppData {
  if (!(d.shoppingRemoved ?? []).includes(productId)) return d;
  return { ...d, shoppingRemoved: (d.shoppingRemoved ?? []).filter((x) => x !== productId) };
}

/** «В список покупок»: добавить позиции; явное добавление снимает отметку «убрано». */
export function addToShopping(d: AppData, items: ComboItem[]): AppData {
  const ids = new Set(items.map((i) => i.productId));
  const removed = d.shoppingRemoved;
  return {
    ...d,
    shoppingExtra: [...d.shoppingExtra, ...items],
    ...(removed && removed.some((x) => ids.has(x)) ? { shoppingRemoved: removed.filter((x) => !ids.has(x)) } : {}),
  };
}

/** Итог списка: сколько осталось взять и примерная стоимость. */
export function shoppingSummary(lines: ShoppingLine[], checked: string[]) {
  const toBuy = lines.filter((l) => l.packs > 0);
  const left = toBuy.filter((l) => !checked.includes(l.productId));
  const priced = toBuy.filter((l) => l.price != null);
  return {
    total: toBuy.length,
    left: left.length,
    cost: priced.reduce((s, l) => s + (l.price ?? 0) * l.packs, 0),
    unpriced: toBuy.length - priced.length,
  };
}
