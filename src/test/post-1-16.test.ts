// Проверки после 1.16.0: данные источника, единицы КБЖУ, порции выпечки, кофе с выпечкой, порог «одного блюда достаточно».
import { describe, expect, it } from 'vitest';
import azbuka from '../data/stores/azbuka.json';
import { RETIRED_PRODUCT_IDS } from '../data/retired';
import { catalogProducts } from '../data/catalog';
import { migrate } from '../domain/data';
import { dayBudget, mealBudget } from '../domain/day';
import { nutrientsFor } from '../domain/nutrition';
import type { Product } from '../domain/types';
import { completeMeal, selectionSufficient } from '../recommend/complete';
import { compositionOf, isFullMeal, servingOptions } from '../recommend/courses';
import { generateCombos } from '../recommend/engine';
import { testCtx, testData, testProfile } from './fixtures';

const shop = () => (azbuka as unknown as { products: Product[] }).products;
const byName = (re: RegExp) => shop().find((p) => re.test(p.name))!;

describe('Данные и единицы КБЖУ', () => {
  it('в каталоге нет карточек с Б+Ж+У больше 100 г на 100 г (как у хачапури 589.7 ккал)', () => {
    for (const p of shop()) {
      const s = (p.per100.protein ?? 0) + (p.per100.fat ?? 0) + (p.per100.carbs ?? 0);
      expect(s, p.name).toBeLessThanOrEqual(100.5);
    }
  });
  it('убранные товары отсутствуют в каталоге и вычищаются из корзины и плана', () => {
    for (const id of RETIRED_PRODUCT_IDS) expect(shop().some((p) => p.id === id)).toBe(false);
    const keep = shop()[0].id;
    const d = migrate({ ...testData(), cart: [{ key: 'a', productId: 'av-324409', packs: 1, grams: 100 }, { key: 'b', productId: keep, packs: 1, grams: 100 }],
      plan: { createdAt: '2026-12-01', days: [{ date: '2026-12-09', meals: [{ meal: 'breakfast', items: [{ productId: 'av-324409', grams: 100 }, { productId: keep, grams: 50 }] }] }] } });
    expect(d.cart!.map((l) => l.productId)).toEqual([keep]);
    expect(d.plan!.days[0].meals[0].items.map((i) => i.productId)).toEqual([keep]);
  });
  it('вес в названии совпадает с весом упаковки (значения — на 100 г, а не на порцию)', () => {
    for (const p of shop()) {
      const m = /(\d+(?:[.,]\d+)?)\s*(кг|г|мл|л)(?![а-яё])/.exec(p.name);
      if (!m) continue;
      const w = parseFloat(m[1].replace(',', '.')) * (m[2] === 'кг' || m[2] === 'л' ? 1000 : 1);
      expect(Math.abs(w - p.packageWeight), p.name).toBeLessThanOrEqual(1);
    }
  });
});

describe('Порции новой выпечки и десертов', () => {
  it('штучная выпечка — одна штука, набор мини-пирожных — не вся коробка, большой хычин — половина', () => {
    expect(servingOptions(byName(/^Сочник с творогом/))[0]).toBe(80);
    expect(Math.max(...servingOptions(byName(/^Набор мини-эклеров/)))).toBeLessThanOrEqual(60);
    expect(Math.max(...servingOptions(byName(/^Хычин «Три сыра»/)))).toBeLessThanOrEqual(170);
  });
  it('торты и печенье в упаковке — кусок или пара штук', () => {
    for (const p of shop().filter((x) => /^(Торт|Печенье)/.test(x.name) && x.packageWeight > 150)) expect(Math.max(...servingOptions(p)), p.name).toBeLessThanOrEqual(150);
  });
});

describe('Кофе с выпечкой', () => {
  const coffee = () => catalogProducts().find((p) => p.role === 'drink' && /латте|капучино|американо/i.test(p.name))!;
  it('по выбору человека: так и остаётся, ничего не добавляется', () => {
    const cro = byName(/^Круассан «Премиум»/);
    const r = completeMeal(testCtx(testData(), 9), [{ productId: coffee().id, grams: coffee().packageWeight }, { productId: cro.id, grams: cro.packageWeight }]);
    expect(r.sufficient).toBe(true);
    expect(r.combos).toEqual([]);
  });
  it('без запроса напиток с выпечкой или десертом не предлагается', () => {
    const all = catalogProducts();
    for (const h of [8, 10, 16]) for (const s of ['snack', 'breakfast'] as const) {
      for (const c of generateCombos(testCtx(testData(), h), { situation: s, meal: s, limit: 50 })) {
        const ps = c.items.map((i) => all.find((p) => p.id === i.productId)!);
        const pastry = ps.some((p) => p.role !== 'drink' && (['Выпечка', 'Десерты'].includes(p.category) || ['dessert', 'treat'].includes(p.role)));
        expect(pastry && ps.some((p) => p.role === 'drink'), ps.map((p) => p.name).join(' + ')).toBe(false);
      }
    }
  });
});

describe('Одно блюдо как полноценный приём (порог 55%)', () => {
  for (const kc of [1500, 2000]) {
    const ctx = testCtx(testData({ profile: testProfile({ calorieTarget: kc, proteinMin: Math.round(kc * 0.065), proteinMax: Math.round(kc * 0.075) }) }), 13);
    const mb = mealBudget(ctx.profile, dayBudget(ctx.profile, ctx.diary, ctx.today, ctx.hour), 'lunch');
    const dishes = shop().filter((p) => { const c = compositionOf(p); return c.standalone && c.protein && c.starch && isFullMeal([p], 'lunch'); });
    it(`${kc} ккал: «хватает» при неполных калориях только если белка не меньше 60% ориентира`, () => {
      for (const p of dishes) {
        const n = nutrientsFor(p, p.packageWeight);
        if (selectionSufficient(ctx, [{ productId: p.id, grams: p.packageWeight }], 'lunch') && n.kcal < mb.kcal * 0.8) expect(n.protein, p.name).toBeGreaterThanOrEqual(mb.protein * 0.6);
      }
    });
    it(`${kc} ккал: при сильном голоде нужен полный ориентир`, () => {
      for (const p of dishes) {
        const n = nutrientsFor(p, p.packageWeight);
        if (selectionSufficient(ctx, [{ productId: p.id, grams: p.packageWeight }], 'lunch', true)) expect(n.kcal, p.name).toBeGreaterThanOrEqual(mb.kcal * 0.8);
      }
    });
  }
});
