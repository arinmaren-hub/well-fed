// Проверка общего справочника продуктов (src/data/reference/foods.json): формат, источники, «неизвестно — не ноль».
import { describe, expect, it } from 'vitest';
import data from '../data/reference/foods.json';
import { ALLERGENS } from '../domain/allergens';
import type { ReferenceDataset, ReferenceFood } from '../domain/types';

const ds = data as unknown as ReferenceDataset;
const GROUPS = ['vegetable', 'mushroom', 'legume', 'fruit', 'berry', 'herb', 'greens', 'nut', 'seed', 'oil', 'butter', 'spread', 'sauce', 'condiment', 'spice', 'bread', 'bakery', 'grain', 'cereal', 'pasta', 'dairy', 'cheese', 'egg', 'meat', 'poultry', 'offal', 'sausage', 'fish', 'seafood', 'sweet', 'sweetener', 'drink', 'prepared'];
const STATES = ['raw', 'cooked', 'boiled', 'fried', 'baked', 'grilled', 'steamed', 'dry', 'prepared', 'fresh', 'dried', 'canned', 'frozen', 'smoked', 'pickled', 'roasted', 'ready'];
const num = (v: unknown) => v === null || (typeof v === 'number' && Number.isFinite(v) && v >= 0);

/** Ошибки одной записи (пустой список — всё в порядке). */
export function referenceErrors(f: ReferenceFood): string[] {
  const e: string[] = [];
  if (!/^ref-[a-z0-9]+(-[a-z0-9]+)*$/.test(f.id)) e.push('id: ref-латиница-через-дефис');
  if (!f.name?.trim()) e.push('нет названия');
  if (!Array.isArray(f.synonyms) || f.synonyms.some((s) => s !== s.toLowerCase())) e.push('синонимы — массив в нижнем регистре');
  if (!GROUPS.includes(f.group)) e.push(`неизвестная группа ${f.group}`);
  if (!STATES.includes(f.state)) e.push(`неизвестное состояние ${f.state}`);
  const n = f.per100;
  if (!n || !['kcal', 'protein', 'fat', 'carbs', 'fiber'].every((k) => k in n && num((n as Record<string, unknown>)[k]))) e.push('per100: все пять полей, число ≥ 0 или null');
  else {
    if (n.kcal === null) e.push('без калорийности запись бесполезна');
    if (n.kcal != null && n.kcal > 900) e.push('калорийность > 900 на 100 г');
    const s = (n.protein ?? 0) + (n.fat ?? 0) + (n.carbs ?? 0);
    if (s > 100.5) e.push(`Б+Ж+У = ${s.toFixed(1)} > 100,5 г`);
  }
  if (f.edibleShare != null && !(f.edibleShare > 0 && f.edibleShare <= 1)) e.push('edibleShare в (0, 1]');
  if (f.edibleShare != null && !f.edibleShareSource?.trim()) e.push('edibleShare без edibleShareSource');
  if (!Array.isArray(f.units)) e.push('units — массив');
  else for (const u of f.units) {
    if (!u.id || !(u.grams > 0) || !Array.isArray(u.forms) || u.forms.length !== 3 || !u.source?.trim()) e.push(`мера ${u.id}: id, forms[3], grams > 0, source`);
  }
  const src = f.source;
  if (!src || !src.dataset?.trim() || !src.version?.trim() || !String(src.recordId ?? '').trim() || !src.name?.trim()) e.push('source: dataset, version, recordId, name обязательны');
  if (!['low', 'medium', 'high'].includes(f.uncertainty)) e.push('uncertainty: low | medium | high');
  if (f.allergens?.some((a) => !(ALLERGENS as readonly string[]).includes(a))) e.push('аллерген не из словаря приложения');
  // Магазинных полей у справочника быть не может
  for (const k of ['price', 'packageWeight', 'brand', 'manufacturer', 'url', 'availability', 'store']) if (k in (f as unknown as Record<string, unknown>)) e.push(`поле магазина «${k}» недопустимо`);
  return e;
}

describe('Общий справочник продуктов', () => {
  it('формат выпуска', () => {
    expect(ds.schemaVersion).toBe(1);
    expect(typeof ds.datasetVersion).toBe('string');
    expect(Array.isArray(ds.foods)).toBe(true);
    if (ds.foods.length) expect(ds.attribution.length).toBeGreaterThan(0);
  });
  it('каждая запись корректна, ID уникальны', () => {
    const bad = ds.foods.map((f) => ({ id: f.id, e: referenceErrors(f) })).filter((x) => x.e.length);
    expect(bad).toEqual([]);
    expect(new Set(ds.foods.map((f) => f.id)).size).toBe(ds.foods.length);
  });
  it('проверка ловит выдуманное и магазинное', () => {
    const ok: ReferenceFood = { id: 'ref-test-raw', name: 'Тест', synonyms: [], group: 'fruit', state: 'raw', per100: { kcal: 70, protein: 0.6, fat: 0.2, carbs: 16.4, fiber: null }, units: [{ id: 'piece', forms: ['штука', 'штуки', 'штук'], grams: 168, source: 'test' }], source: { dataset: 'USDA FDC SR Legacy', version: '2018-04', recordId: '1', name: 'Test' }, uncertainty: 'low' };
    expect(referenceErrors(ok)).toEqual([]);
    expect(referenceErrors({ ...ok, source: { ...ok.source, recordId: '' } }).length).toBeGreaterThan(0);
    expect(referenceErrors({ ...ok, price: 100 } as unknown as ReferenceFood).length).toBeGreaterThan(0);
    expect(referenceErrors({ ...ok, per100: { ...ok.per100, fat: 90, carbs: 20 } }).length).toBeGreaterThan(0);
  });
});
