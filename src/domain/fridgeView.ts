// «Что есть дома»: категории как в магазине, поиск по тому, что лежит дома, порядок внутри категории.
import { expiryState, isExpired } from './fridge';
import { searchProducts } from './search';
import { sortByName } from './sort';
import type { FridgeItem, Product } from './types';

/** Категории холодильника — из категорий каталога (те же, что в магазине), крупнее, чем полки сайта. */
export const FRIDGE_CATEGORIES: { name: string; cats: string[] }[] = [
  { name: 'Готовые блюда', cats: ['Горячие блюда', 'Готовые комплексные блюда', 'Омлеты'] },
  { name: 'Мясо и птица', cats: ['Мясо', 'Птица'] },
  { name: 'Рыба и морепродукты', cats: ['Рыба', 'Морепродукты'] },
  { name: 'Супы', cats: ['Супы'] },
  { name: 'Гарниры', cats: ['Гарниры'] },
  { name: 'Салаты и закуски', cats: ['Салаты', 'Закуски', 'Хумус'] },
  { name: 'Завтраки', cats: ['Завтраки', 'Сырники', 'Каши'] },
  { name: 'Сэндвичи и выпечка', cats: ['Сэндвичи', 'Хлеб', 'Выпечка'] },
  { name: 'Молочные продукты', cats: ['Молочные продукты', 'Протеиновые продукты'] },
  { name: 'Сыры', cats: ['Сыры'] },
  { name: 'Овощи', cats: ['Овощи'] },
  { name: 'Фрукты и ягоды', cats: ['Фрукты и ягоды'] },
  { name: 'Перекусы', cats: ['Орехи', 'Чипсы и снеки'] },
  { name: 'Десерты', cats: ['Десерты'] },
  { name: 'Напитки', cats: ['Напитки'] },
];
export const OTHER_CATEGORY = 'Другое';

/** Категории показываем, когда дома достаточно продуктов: при паре упаковок они только мешают. */
export const MIN_ITEMS_FOR_CATEGORIES = 6;

export function fridgeCategoryOf(p: Product | undefined): string {
  if (!p) return OTHER_CATEGORY;
  return FRIDGE_CATEGORIES.find((c) => c.cats.includes(p.category))?.name ?? OTHER_CATEGORY;
}

type Find = (id: string) => Product | undefined;

/** Отображаемое имя упаковки для сортировки: из каталога или как записано. */
const asNamed = (f: FridgeItem, find: Find) => ({ f, name: find(f.productId)?.name ?? f.name, brand: find(f.productId)?.brand });

/** Внутри списка: сначала то, что скоро истекает, потом по алфавиту (несколько упаковок одного товара — по сроку). */
export function orderItems(items: FridgeItem[], find: Find, today: string): FridgeItem[] {
  const soon = items.filter((f) => expiryState(f, today) === 'soon').sort((a, b) => (a.expiresAt ?? '').localeCompare(b.expiresAt ?? ''));
  const rest = items.filter((f) => expiryState(f, today) !== 'soon');
  const sorted = sortByName(rest.map((f) => asNamed(f, find))).map((x) => x.f);
  // одинаковые товары рядом — раньше та упаковка, что раньше истекает
  const pos = new Map<string, number>();
  sorted.forEach((f, i) => { if (!pos.has(f.productId)) pos.set(f.productId, i); });
  const grouped = [...sorted].sort((a, b) => pos.get(a.productId)! - pos.get(b.productId)! || (a.expiresAt ?? '9').localeCompare(b.expiresAt ?? '9'));
  return [...soon, ...grouped];
}

/** Категории с тем, что реально лежит дома (без просроченного), и сколько в каждой. Пустых нет. */
export function fridgeCategories(items: FridgeItem[], find: Find, today: string): { name: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const f of items) {
    if (isExpired(f, today)) continue;
    const c = fridgeCategoryOf(find(f.productId));
    counts.set(c, (counts.get(c) ?? 0) + 1);
  }
  const order = [...FRIDGE_CATEGORIES.map((c) => c.name), OTHER_CATEGORY];
  return order.filter((n) => counts.has(n)).map((name) => ({ name, count: counts.get(name)! }));
}

/** Показывать ли выбор категорий: достаточно продуктов и хотя бы две категории. */
export function showCategories(items: FridgeItem[], find: Find, today: string): boolean {
  const active = items.filter((f) => !isExpired(f, today));
  return active.length >= MIN_ITEMS_FOR_CATEGORIES && fridgeCategories(items, find, today).length >= 2;
}

/**
 * Поиск по тому, что есть дома: те же правила, что в магазине (синонимы, опечатки, часть слова, бренд).
 * Ищет по всему холодильнику, независимо от выбранной категории. Порядок — по релевантности.
 */
export function searchFridge(items: FridgeItem[], q: string, find: Find): FridgeItem[] {
  if (!q.trim()) return items;
  // Своё (не из каталога) — ищем по записанному названию как по продукту без категории
  const asProduct = new Map<string, Product>();
  for (const f of items) {
    const p = find(f.productId) ?? ({ id: f.productId, name: f.name, category: '', brand: null, manufacturer: null } as unknown as Product);
    if (!asProduct.has(f.productId)) asProduct.set(f.productId, p);
  }
  const ranked = searchProducts([...asProduct.values()], q).map((p) => p.id);
  const rank = new Map(ranked.map((id, i) => [id, i]));
  return items.filter((f) => rank.has(f.productId)).sort((a, b) => rank.get(a.productId)! - rank.get(b.productId)! || (a.expiresAt ?? '9').localeCompare(b.expiresAt ?? '9'));
}
