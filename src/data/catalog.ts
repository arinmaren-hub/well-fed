// Подключение каталогов магазинов. Чтобы добавить магазин (например, «ВкусВилл»),
// положите JSON в src/data/stores/ и добавьте его в BASE_STORES ниже.
import azbuka from './stores/azbuka.json';
import generic from './stores/generic.json';
import type { Product, StoreCatalog } from '../domain/types';
import { venueData } from './venueRegistry';
import { FIBER_REFERENCE } from './fiberReference';
import { withIntegrity } from './catalogIntegrity';

/** Магазины — в основном бандле; каталоги заведений подгружаются отдельно (см. venueRegistry). */
// 1.19.0: справочная клетчатка для простых продуктов (фрукты, черри, отварные чечевица и гречка, орехи) — src/data/fiberReference.ts.
// Значение с карточки товара, если оно есть, не заменяем.
// 1.19.5: состав, сроки, наличие и проверка по полям — src/data/catalogIntegrity.ts.
const withFiber = (c: StoreCatalog): StoreCatalog => ({
  ...c,
  products: c.products.map((p) => withIntegrity(p.per100.fiber == null && FIBER_REFERENCE[p.id] ? { ...p, per100: { ...p.per100, fiber: FIBER_REFERENCE[p.id].per100 } } : p)),
});
const BASE_STORES: StoreCatalog[] = [withFiber(azbuka as StoreCatalog), generic as StoreCatalog];
export const allStores = (): StoreCatalog[] => [...BASE_STORES, ...(venueData()?.stores ?? [])];

/** Кафе и рестораны: их блюда участвуют в подборе и рационах, но не в «Магазине». */
export const isVenueProduct = (p: { venue?: boolean }) => p.venue === true;

export const catalogVersion = () => allStores().map((s) => `${s.store.id}@${s.catalogVersion}`).join(',');

export function catalogProducts(): Product[] {
  return allStores().flatMap((s) => s.products).filter((p) => !p.needsCooking);
}

export function storeName(id: string): string {
  if (id === 'user') return 'Мои продукты';
  if (id === 'reference') return 'Общий справочник';
  return allStores().find((s) => s.store.id === id)?.store.name ?? id;
}

export const CATEGORIES = [
  'Завтраки', 'Каши', 'Сырники', 'Омлеты', 'Сэндвичи', 'Салаты', 'Супы', 'Птица', 'Мясо', 'Рыба',
  'Морепродукты', 'Гарниры', 'Готовые комплексные блюда', 'Горячие блюда', 'Овощи', 'Фрукты и ягоды',
  'Молочные продукты', 'Сыры', 'Хлеб', 'Орехи', 'Закуски', 'Хумус', 'Протеиновые продукты', 'Десерты', 'Чипсы и снеки', 'Напитки',
];
