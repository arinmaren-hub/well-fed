// Подключение каталогов магазинов. Чтобы добавить магазин (например, «ВкусВилл»),
// положите JSON в src/data/stores/ и добавьте его в BASE_STORES ниже.
import azbuka from './stores/azbuka.json';
import generic from './stores/generic.json';
import type { Product, StoreCatalog } from '../domain/types';
import { venueData } from './venueRegistry';

/** Магазины — в основном бандле; каталоги заведений подгружаются отдельно (см. venueRegistry). */
const BASE_STORES: StoreCatalog[] = [azbuka as StoreCatalog, generic as StoreCatalog];
export const allStores = (): StoreCatalog[] => [...BASE_STORES, ...(venueData()?.stores ?? [])];

/** Кафе и рестораны: их блюда участвуют в подборе и рационах, но не в «Магазине». */
export const isVenueProduct = (p: { venue?: boolean }) => p.venue === true;

export const catalogVersion = () => allStores().map((s) => `${s.store.id}@${s.catalogVersion}`).join(',');

export function catalogProducts(): Product[] {
  return allStores().flatMap((s) => s.products).filter((p) => !p.needsCooking);
}

export function storeName(id: string): string {
  if (id === 'user') return 'Мои продукты';
  return allStores().find((s) => s.store.id === id)?.store.name ?? id;
}

export const CATEGORIES = [
  'Завтраки', 'Каши', 'Сырники', 'Омлеты', 'Сэндвичи', 'Салаты', 'Супы', 'Птица', 'Мясо', 'Рыба',
  'Морепродукты', 'Гарниры', 'Готовые комплексные блюда', 'Горячие блюда', 'Овощи', 'Фрукты и ягоды',
  'Молочные продукты', 'Сыры', 'Хлеб', 'Орехи', 'Закуски', 'Хумус', 'Протеиновые продукты', 'Десерты', 'Чипсы и снеки', 'Напитки',
];
