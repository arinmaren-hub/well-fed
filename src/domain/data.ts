import { RETIRED_PRODUCT_IDS } from '../data/retired';
import { emptyPrefs } from './prefs';
import type { AppData, Equipment } from './types';

export const SCHEMA_VERSION = 2;

export const defaultEquipment = (): Equipment => ({ fridge: true, airfryer: true, microwave: false, stove: false, oven: false, freezer: false });

export function emptyData(): AppData {
  return {
    schemaVersion: SCHEMA_VERSION,
    settings: { theme: 'system', onboarded: false },
    profile: null,
    diary: [],
    fridge: [],
    weights: [],
    whoop: [],
    prefs: emptyPrefs(),
    userProducts: [],
    plan: null,
    savedDays: [],
    shoppingChecked: [],
    shoppingExtra: [],
    purchases: [],
    recLog: [],
  };
}

/**
 * Миграции структуры данных. Каждая функция переводит данные с версии N на N+1.
 * Старые данные никогда не удаляются: недостающие поля заполняются значениями по умолчанию.
 */
const MIGRATIONS: Record<number, (d: any) => any> = {
  1: (d) => ({ ...d, purchases: d.purchases ?? [], recLog: d.recLog ?? [], schemaVersion: 2 }),
};

export function migrate(raw: any): AppData {
  let d = { ...raw };
  let v = Number(d.schemaVersion ?? 1);
  while (v < SCHEMA_VERSION) {
    const m = MIGRATIONS[v];
    if (!m) break;
    d = m(d);
    v = d.schemaVersion;
  }
  const base = emptyData();
  return {
    ...base,
    ...d,
    settings: { ...base.settings, ...(d.settings ?? {}) },
    prefs: { ...base.prefs, ...(d.prefs ?? {}) },
    profile: d.profile ? { ...d.profile, equipment: { ...defaultEquipment(), ...(d.profile.equipment ?? {}) } } : null,
    // Старое название категории с оценкой еды заменено нейтральным
    userProducts: Array.isArray(d.userProducts) ? d.userProducts.map((p: any) => (p && p.category === 'Вредности' ? { ...p, category: 'Чипсы и снеки' } : p)) : base.userProducts,
    // Убранное из списка покупок: только строки (повреждённое значение не ломает загрузку)
    ...(d.shoppingRemoved !== undefined ? { shoppingRemoved: Array.isArray(d.shoppingRemoved) ? d.shoppingRemoved.filter((x: unknown) => typeof x === 'string') : [] } : {}),
    // Товары, убранные из каталога из-за неверных данных источника, не должны ломать корзину и план
    ...(Array.isArray(d.cart) ? { cart: d.cart.filter((l: any) => l && !RETIRED_PRODUCT_IDS.has(l.productId)) } : {}),
    ...(d.plan && Array.isArray(d.plan.days) ? { plan: { ...d.plan, days: d.plan.days.map((day: any) => ({ ...day, meals: Array.isArray(day?.meals) ? day.meals.map((m: any) => ({ ...m, items: Array.isArray(m?.items) ? m.items.filter((i: any) => i && !RETIRED_PRODUCT_IDS.has(i.productId)) : [] })) : [] })) } } : {}),
    schemaVersion: SCHEMA_VERSION,
  };
}
