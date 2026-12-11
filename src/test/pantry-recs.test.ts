// 1.31.0: «Всегда дома» и подтверждённые порции в подборе (сценарии N, O, R спецификации; раздел 8 «порция ≠ вкус»).
import { describe, expect, it } from 'vitest';
import { catalogProducts } from '../data/catalog';
import { homeStock, setPantryStatus, addToPantry } from '../domain/pantry';
import { addToFridge } from '../domain/fridge';
import { stockNutrients } from '../recommend/cart';
import { generateCombos, type Ctx } from '../recommend/engine';
import { portionGrams } from '../recommend/portions';
import { testCtx, testData, TODAY } from './fixtures';
import type { AppData, Product } from '../domain/types';

const all = catalogProducts();
const find = (id: string): Product | undefined => all.find((p) => p.id === id);
const main = all.find((p) => p.role === 'main' && !p.venue && p.packageWeight >= 150 && (p.per100.protein ?? 0) > 15)!;
const sauces = all.filter((p) => /соус|горчиц|кетчуп|мёд |^мёд|майонез/i.test(p.name) && !p.venue).slice(0, 6);
const mark = (d: AppData, id: string, st: 'have' | 'low' | 'out' | 'unknown') => setPantryStatus(addToPantry(d, id, TODAY), id, st, find);
const ctxOf = (d: AppData, hour = 13): Ctx => ({ ...testCtx(d, hour), fridge: homeStock(d, find, TODAY) });

describe('Что есть дома для подбора', () => {
  it('«Есть» и «На исходе» без партии в холодильнике — наличие; «Не отмечено» — нет', () => {
    let d = mark(testData(), main.id, 'have');
    expect(homeStock(d, find, TODAY).map((f) => [f.productId, !!f.pantry])).toEqual([[main.id, true]]);
    d = mark(testData(), main.id, 'low');
    expect(homeStock(d, find, TODAY)).toHaveLength(1);
    d = mark(testData(), main.id, 'unknown');
    expect(homeStock(d, find, TODAY)).toHaveLength(0);
  });
  it('«Закончилось» убирает и настоящую партию (O); настоящая партия не дублируется отметкой', () => {
    const withLot = testData({ fridge: addToFridge([], main, 1, TODAY) });
    expect(homeStock(mark(withLot, main.id, 'out'), find, TODAY)).toHaveLength(0);
    const both = homeStock(mark(withLot, main.id, 'have'), find, TODAY);
    expect(both).toHaveLength(1);
    expect(both[0].pantry).toBeUndefined();
  });
  it('отметки не входят в расчёт запасов (это наличие, а не известный вес)', () => {
    const d = mark(testData(), main.id, 'have');
    expect(stockNutrients(ctxOf(d), TODAY).items).toBe(0);
  });
});

describe('Подбор', () => {
  it('«Есть» в «Всегда дома» — продукт годится для «из того, что есть дома»; «Не отмечено» — нет', () => {
    // Дома в холодильнике есть гарниры и овощи; основное блюдо — только отметкой «Есть»
    const sides = all.filter((p) => (p.role === 'side' || p.role === 'veg' || p.role === 'salad') && !p.venue).slice(0, 12);
    const home = () => testData({ fridge: sides.reduce((fr, p) => addToFridge(fr, p, 1, TODAY), [] as AppData['fridge']) });
    const have = generateCombos(ctxOf(mark(home(), main.id, 'have')), { situation: 'lunch', meal: 'lunch', fridgeOnly: true, limit: 20 });
    expect(have.some((c) => c.items.some((i) => i.productId === main.id))).toBe(true);
    const unk = generateCombos(ctxOf(mark(home(), main.id, 'unknown')), { situation: 'lunch', meal: 'lunch', fridgeOnly: true, limit: 20 });
    expect(unk.some((c) => c.items.some((i) => i.productId === main.id))).toBe(false);
  });
  it('соусы и мёд «Всегда дома» не попадают в подбор чаще, чем без отметки (R: наличие ≠ вкус)', () => {
    expect(sauces.length).toBeGreaterThan(1);
    let d = testData();
    for (const s of sauces) d = mark(d, s.id, 'have');
    const count = (x: AppData) => {
      let n = 0;
      for (const [sit, meal, hour] of [['breakfast', 'breakfast', 9], ['lunch', 'lunch', 13], ['dinner', 'dinner', 19], ['snack', 'snack', 16]] as const) {
        for (const c of generateCombos(ctxOf(x, hour), { situation: sit, meal, limit: 12 })) n += c.items.filter((i) => sauces.some((s) => s.id === i.productId)).length;
      }
      return n;
    };
    expect(count(d)).toBeLessThanOrEqual(count(testData()));
  });
  it('подтверждённая порция задаёт размер в подборе, но не делает продукт чаще', () => {
    const half = Math.round(main.packageWeight / 2);
    const portions = portionGrams({ [main.id]: { optId: 'g', count: half } }, find, {});
    expect(portions.get(main.id)).toBe(half);
    const base = ctxOf(testData());
    const withP: Ctx = { ...base, portions };
    const opts = { situation: 'lunch' as const, meal: 'lunch' as const, limit: 30, mustInclude: [main.id] };
    const a = generateCombos(withP, opts).flatMap((c) => c.items.filter((i) => i.productId === main.id).map((i) => i.grams));
    expect(a.length).toBeGreaterThan(0);
    expect(a.some((g) => Math.abs(g - half) <= 10)).toBe(true);
    // частота: без mustInclude продукт появляется не чаще, чем без порции
    const n = (c: Ctx) => generateCombos(c, { situation: 'lunch', meal: 'lunch', limit: 12 }).filter((x) => x.items.some((i) => i.productId === main.id)).length;
    expect(n(withP)).toBeLessThanOrEqual(n(base));
  });
});
