// «Что есть дома»: категории как в магазине, поиск по тому, что лежит дома, порядок внутри категории.
import { expiryState, isExpired } from './fridge';
import { produceModel, produceUnit } from './naturalUnits';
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
  // Считаем карточки (одинаковые продукты разных покупок — одна карточка), а не партии
  for (const g of groupStock(items.filter((f) => !isExpired(f, today)), find)) {
    const c = fridgeCategoryOf(find(g.lead.productId));
    counts.set(c, (counts.get(c) ?? 0) + 1);
  }
  const order = [...FRIDGE_CATEGORIES.map((c) => c.name), OTHER_CATEGORY];
  return order.filter((n) => counts.has(n)).map((name) => ({ name, count: counts.get(name)! }));
}

/** Показывать ли выбор категорий: достаточно продуктов и хотя бы две категории. */
export function showCategories(items: FridgeItem[], find: Find, today: string): boolean {
  const active = groupStock(items.filter((f) => !isExpired(f, today)), find);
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

// ---- 1.21.7: одна карточка на продукт, партии внутри

/** Карточка холодильника: несколько партий (покупок) одного продукта. Партии не сливаются, у каждой свои дата, срок, вскрытие. */
export interface StockGroup {
  key: string;
  /** Партии в порядке списания: сначала с ближайшим сроком, потом более ранние покупки */
  items: FridgeItem[];
  /** Первая партия к списанию: по ней название, единицы и ближайший срок */
  lead: FridgeItem;
  remainingGrams: number;
}

/**
 * Ключ объединения. Обычно — тот же товар каталога. Простые свежие фрукты и овощи, которые считаются штуками или горстями
 * («Мандарины, 500 г» и «Мандарины отборные в сетке»), объединяются по виду продукта. Рецепты, готовая еда, разные творожки
 * и любые другие варианты с похожими названиями — нет: у них разный состав и КБЖУ.
 */
export function stockKey(f: FridgeItem, find: Find): string {
  const p = find(f.productId);
  if (p) {
    const u = produceUnit(p);
    const m = produceModel(p);
    if (u && m && (m.kind === 'piece' || m.kind === 'handful') && !/смес|микс|(^|\s)и\s/i.test(p.name)) return `produce:${u.forms[0]}:${m.kind}`;
  }
  return `p:${f.productId}`;
}

/** Порядок списания внутри карточки: ближайший срок, без срока — в конце; при равенстве — раньше купленное. */
export const lotOrder = (a: FridgeItem, b: FridgeItem) =>
  (a.expiresAt ?? '9999').localeCompare(b.expiresAt ?? '9999') || a.purchasedAt.localeCompare(b.purchasedAt);

/** Группирует партии в карточки, сохраняя порядок первой встречи (то есть порядок списка). */
export function groupStock(items: FridgeItem[], find: Find): StockGroup[] {
  const map = new Map<string, FridgeItem[]>();
  for (const f of items) {
    const k = stockKey(f, find);
    const arr = map.get(k);
    if (arr) arr.push(f); else map.set(k, [f]);
  }
  return [...map.entries()].map(([key, arr]) => {
    const sorted = [...arr].sort(lotOrder);
    return { key, items: sorted, lead: sorted[0], remainingGrams: sorted.reduce((s, f) => s + f.remainingGrams, 0) };
  });
}

/** Сколько всего штук (горстей) в карточке свежего продукта: у вариантов может быть разный справочный вес штуки. */
export function groupUnits(g: StockGroup, find: Find): number | null {
  let units = 0;
  for (const f of g.items) {
    const p = find(f.productId);
    const m = p && produceModel(p);
    if (!m) return null;
    units += f.remainingGrams / m.unitGrams;
  }
  return units;
}
