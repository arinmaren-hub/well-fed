import { sanitizePersonal } from './personal';
import { sanitizeMappings } from './barcodes';
import { RETIRED_PRODUCT_IDS } from '../data/retired';
import { addDays, DEFAULT_DAY_START } from './dates';
import { emptyPrefs } from './prefs';
import type { AppData, Equipment } from './types';

export const SCHEMA_VERSION = 2;

/** 1.27.2: отметить, какая версия записала данные. Версию новее своей не понижаем: пометка остаётся до открытия новой версией. */
export function stampVersion<T extends { writtenBy?: string }>(d: T, version: string): T {
  return version !== 'dev' && !isNewerVersion(d.writtenBy, version) && d.writtenBy !== version ? { ...d, writtenBy: version } : d;
}

/** 1.27.2: версия a новее версии b («1.28.0» > «1.27.2»). Нечисловые версии ('dev') не сравниваем. */
export function isNewerVersion(a: unknown, b: unknown): boolean {
  const parse = (v: unknown) => (typeof v === 'string' && /^\d+(\.\d+)*$/.test(v) ? v.split('.').map(Number) : null);
  const x = parse(a), y = parse(b);
  if (!x || !y) return false;
  for (let i = 0; i < Math.max(x.length, y.length); i++) { const d = (x[i] ?? 0) - (y[i] ?? 0); if (d) return d > 0; }
  return false;
}

export const defaultEquipment = (): Equipment => ({ fridge: true, airfryer: true, microwave: false, stove: false, oven: false, freezer: false });

export function emptyData(): AppData {
  return {
    schemaVersion: SCHEMA_VERSION,
    settings: { theme: 'system', onboarded: false, dayStartHour: DEFAULT_DAY_START },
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

const hourOf = (t: unknown) => { const m = /^(\d{1,2}):/.exec(typeof t === 'string' ? t : ''); return m ? Number(m[1]) : null; };

/**
 * Переносит записи дневника при смене начала суток: запись в 2:00 при начале в 0:00 стоит в своём
 * календарном дне, а при начале в 5:00 относится к предыдущему дню (и наоборот).
 */
export function rebaseDayStart<T extends { date: string; time?: string }>(diary: T[], from: number, to: number): T[] {
  if (from === to) return diary;
  const lo = Math.min(from, to), hi = Math.max(from, to), shift = to > from ? -1 : 1;
  return diary.map((e) => {
    const h = hourOf(e?.time);
    return h != null && h >= lo && h < hi && typeof e.date === 'string' ? { ...e, date: addDays(e.date, shift) } : e;
  });
}

function cleanMap<T>(m: unknown, ok: (v: unknown) => boolean): Record<string, T> {
  if (!m || typeof m !== 'object' || Array.isArray(m)) return {};
  return Object.fromEntries(Object.entries(m as Record<string, unknown>).filter(([, v]) => ok(v))) as Record<string, T>;
}

/** Черновик быстрого ввода: повреждённый — выбрасываем целиком, повреждённые строки — по одной. */
function cleanDraft(x: any): AppData['quickDraft'] {
  if (!x || typeof x !== 'object' || typeof x.text !== 'string' || typeof x.at !== 'string') return undefined;
  const meal = ['breakfast', 'lunch', 'dinner', 'snack'].includes(x.meal) ? x.meal : 'snack';
  const items = Array.isArray(x.items) ? x.items.filter((i: any) => i && typeof i.raw === 'string' && (i.productId === null || typeof i.productId === 'string') && typeof i.optId === 'string' && Number.isFinite(i.count) && i.count >= 0) : undefined;
  // Лишние поля (из более новой версии) сохраняем: откат не должен их стирать
  return { ...x, text: x.text.slice(0, 2000), meal, at: x.at, ...(items ? { items } : {}) };
}

/**
 * 1.45: новые необязательные поля профиля. Битое значение отбрасываем (профиль тогда считается настроенным раньше,
 * цели не меняются), остальные поля, включая неизвестные из более новой версии, сохраняем.
 */
function cleanProfile(p: any) {
  const out = { ...p, equipment: { ...defaultEquipment(), ...(p.equipment ?? {}) } };
  if (out.targetsFormula !== undefined && !(Number.isInteger(out.targetsFormula) && out.targetsFormula >= 1)) delete out.targetsFormula;
  if (out.specialNutrition !== undefined && typeof out.specialNutrition !== 'boolean') delete out.specialNutrition;
  return out;
}

export function migrate(raw: any): AppData {
  let d = { ...raw };
  // Данные до появления настройки жили по календарным суткам (начало в 0:00): ночные записи переносим во вчерашний день
  if (d.settings?.dayStartHour === undefined) {
    d = { ...d, settings: { ...(d.settings ?? {}), dayStartHour: DEFAULT_DAY_START }, ...(Array.isArray(d.diary) ? { diary: rebaseDayStart(d.diary, 0, DEFAULT_DAY_START) } : {}) };
  }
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
    profile: d.profile ? cleanProfile(d.profile) : null,
    // Старое название категории с оценкой еды заменено нейтральным
    userProducts: Array.isArray(d.userProducts) ? d.userProducts.map((p: any) => (p && p.category === 'Вредности' ? { ...p, category: 'Чипсы и снеки' } : p)) : base.userProducts,
    // Убранное из списка покупок: только строки (повреждённое значение не ломает загрузку)
    ...(d.shoppingRemoved !== undefined ? { shoppingRemoved: Array.isArray(d.shoppingRemoved) ? d.shoppingRemoved.filter((x: unknown) => typeof x === 'string') : [] } : {}),
    // Товары, убранные из каталога из-за неверных данных источника, не должны ломать корзину и план
    ...(Array.isArray(d.cart) ? { cart: d.cart.filter((l: any) => l && !RETIRED_PRODUCT_IDS.has(l.productId)) } : {}),
    ...(d.plan && Array.isArray(d.plan.days) ? { plan: { ...d.plan, days: d.plan.days.map((day: any) => ({ ...day, meals: Array.isArray(day?.meals) ? day.meals.map((m: any) => ({ ...m, items: Array.isArray(m?.items) ? m.items.filter((i: any) => i && !RETIRED_PRODUCT_IDS.has(i.productId)) : [] })) : [] })) } } : {}),
    // Штрихкоды: повреждённые записи отбрасываются, остальное сохраняется как есть (связи с убранными товарами тоже)
    ...(d.barcodes !== undefined ? { barcodes: sanitizeMappings(d.barcodes) } : {}),
    ...(d.personal !== undefined ? { personal: sanitizePersonal(d.personal) } : {}),
    // 1.25.1: память быстрого ввода — повреждённые значения отбрасываются, не ломая загрузку
    ...(d.quickMap !== undefined ? { quickMap: cleanMap(d.quickMap, (v) => typeof v === 'string') } : {}),
    ...(d.portionPrefs !== undefined ? { portionPrefs: cleanMap(d.portionPrefs, (v: any) => v && typeof v.optId === 'string' && Number.isFinite(v.count) && v.count > 0) } : {}),
    ...(d.pantry !== undefined && !Array.isArray(d.pantry) ? { pantry: [] } : {}),
    // Статус, которого эта версия не знает (появился в более новой), сохраняем как есть: старая версия не должна молча терять записи
    // (так 1.27.0 теряла «не отмечено» из 1.27.1). Интерфейс показывает такой статус как «не отмечено». Лишние поля тоже сохраняются.
    ...(Array.isArray(d.pantry) ? { pantry: d.pantry.filter((x: any, i: number, a: any[]) => x && typeof x.productId === 'string' && typeof x.status === 'string' && x.status && a.findIndex((y: any) => y?.productId === x.productId) === i).map((x: any) => ({ ...x, addedAt: typeof x.addedAt === 'string' ? x.addedAt : '' })) } : {}),
    ...(d.quickDraft !== undefined ? { quickDraft: cleanDraft(d.quickDraft) } : {}),
    // 1.29.0: твои блюда — битые записи отбрасываются, лишние поля сохраняются
    ...(d.dishes !== undefined ? { dishes: Array.isArray(d.dishes) ? d.dishes.filter((x: any) => x && typeof x.id === 'string' && typeof x.name === 'string' && x.name.trim() && Array.isArray(x.items))
      .map((x: any) => ({ ...x, items: x.items.filter((i: any) => i && typeof i.productId === 'string' && typeof i.optId === 'string' && Number.isFinite(i.count) && i.count > 0 && Number.isFinite(i.grams)) }))
      .filter((x: any) => x.items.length) : [] } : {}),
    ...(d.habitsOff !== undefined ? { habitsOff: cleanMap(d.habitsOff, (v: any) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v)) } : {}),
    ...(d.tastePairs !== undefined ? { tastePairs: cleanMap(d.tastePairs, (v: any) => v && Number.isInteger(v.n) && v.n > 0 && typeof v.at === 'string') } : {}),
    ...(d.dishPromptOff !== undefined ? { dishPromptOff: Array.isArray(d.dishPromptOff) ? d.dishPromptOff.filter((x: any) => typeof x === 'string') : [] } : {}),
    ...(d.packCounts !== undefined ? { packCounts: cleanMap(d.packCounts, (v) => Number.isInteger(v) && (v as number) > 0 && (v as number) < 200) } : {}),
    // 1.39.0: замеры талии — битые записи отбрасываются, лишние поля (из более новой версии) сохраняются
    ...(d.waist !== undefined ? { waist: Array.isArray(d.waist) ? d.waist.filter((x: any) => x && typeof x.id === 'string' && typeof x.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(x.date) && Number.isFinite(x.cm) && x.cm > 0) : [] } : {}),
    schemaVersion: SCHEMA_VERSION,
  };
}
