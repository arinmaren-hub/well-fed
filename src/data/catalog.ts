// Подключение каталогов магазинов. Чтобы добавить магазин (например, «ВкусВилл»),
// положите JSON в src/data/stores/ и добавьте его в массив STORES ниже.
import azbuka from './stores/azbuka.json';
import generic from './stores/generic.json';
import karavaevy from './stores/karavaevy.json';
import vkusnoitochka from './stores/vkusnoitochka.json';
import type { Product, StoreCatalog } from '../domain/types';

export const STORES: StoreCatalog[] = [azbuka as StoreCatalog, generic as StoreCatalog, vkusnoitochka as StoreCatalog, karavaevy as StoreCatalog];

/** Кафе и рестораны: их блюда участвуют в подборе и рационах, но не в «Магазине». */
export const isVenueProduct = (p: { venue?: boolean }) => p.venue === true;

export const CATALOG_VERSION = STORES.map((s) => `${s.store.id}@${s.catalogVersion}`).join(',');

export function catalogProducts(): Product[] {
  return STORES.flatMap((s) => s.products).filter((p) => !p.needsCooking);
}

export function storeName(id: string): string {
  if (id === 'user') return 'Мои продукты';
  return STORES.find((s) => s.store.id === id)?.store.name ?? id;
}

export const CATEGORIES = [
  'Завтраки', 'Каши', 'Сырники', 'Омлеты', 'Сэндвичи', 'Салаты', 'Супы', 'Птица', 'Мясо', 'Рыба',
  'Морепродукты', 'Гарниры', 'Готовые комплексные блюда', 'Горячие блюда', 'Овощи', 'Фрукты и ягоды',
  'Молочные продукты', 'Сыры', 'Хлеб', 'Орехи', 'Закуски', 'Хумус', 'Протеиновые продукты', 'Десерты', 'Вредности', 'Напитки',
];
