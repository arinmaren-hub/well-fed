// Pre-Beta Remediation, этап 2 (P0): независимость от магазина. Готовое к еде из общего справочника, что есть дома,
// участвует в обычном подборе; магазины, где человек не покупает, предлагаются только из запасов дома.
import { describe, expect, it } from 'vitest';
import { catalogProducts } from '../data/catalog';
import { homeReady, homeReferenceProducts, referenceProducts } from '../data/reference';
import { addToFridge } from '../domain/fridge';
import { addDays } from '../domain/dates';
import type { FridgeItem, Product, ReferenceFood } from '../domain/types';
import { generateVariants, type Ctx } from '../recommend/engine';
import { shoppingList } from '../recommend/planner';
import { emptyPrefs } from '../domain/prefs';
import { testProfile, TODAY } from './fixtures';
import foods from '../data/reference/foods.json';

const F = (foods as unknown as { foods: ReferenceFood[] }).foods;
const ref = (id: string) => referenceProducts().find((p) => p.id === id)!;
const food = (id: string) => F.find((f) => f.id === id)!;

function homeStock(items: [string, number][]): FridgeItem[] {
  let fr: FridgeItem[] = [];
  for (const [id, g] of items) fr = addToFridge(fr, ref(id), 1, addDays(TODAY, -1), addDays(TODAY, 2), g);
  return fr;
}
function ctxWith(fridge: FridgeItem[], hour: number, shopStores?: string[]): Ctx {
  const homeRef = homeReferenceProducts(fridge);
  return { products: [...catalogProducts(), ...homeRef], profile: testProfile(), prefs: emptyPrefs(), diary: [], fridge, today: TODAY, hour, ...(shopStores ? { shopStores } : {}) };
}
const B8_STOCK: [string, number][] = [['ref-oatmeal-water', 500], ['ref-banana-raw', 480], ['ref-dish-cabbage-rolls', 600], ['ref-chicken-roasted', 360], ['ref-potato-boiled', 400],
  ['ref-dish-meatballs-sauce', 500], ['ref-buckwheat-boiled', 360], ['ref-kefir-1', 1000], ['ref-pasta-boiled', 440], ['ref-omelet', 200]];

describe('Общий справочник: что можно предлагать из дома', () => {
  it('готовое к еде — да; сырое мясо, сухая крупа, масло и специи — нет', () => {
    expect(homeReady(food('ref-buckwheat-boiled'))).toBe(true);
    expect(homeReady(food('ref-dish-cabbage-rolls'))).toBe(true);
    expect(homeReady(food('ref-banana-raw'))).toBe(true);
    const raw = F.find((f) => f.group === 'poultry' && f.state === 'raw')!;
    const dry = F.find((f) => f.group === 'grain' && f.state === 'dry')!;
    const oil = F.find((f) => f.group === 'oil')!;
    expect([raw, dry, oil].map(homeReady)).toEqual([false, false, false]);
  });
  it('каша — завтрак, а не гарнир', () => {
    expect(ref('ref-oatmeal-water').role).toBe('breakfast');
  });
  it('в подбор попадает только то, что есть дома', () => {
    const ids = homeReferenceProducts(homeStock([['ref-buckwheat-boiled', 200]])).map((p) => p.id);
    expect(ids).toEqual(['ref-buckwheat-boiled']);
  });
});

describe('Человек не покупает в «Азбуке»: подсказки из дома', () => {
  const stock = homeStock(B8_STOCK);
  for (const [meal, hour] of [['breakfast', 8], ['lunch', 13], ['dinner', 19]] as const) {
    it(`${meal}: есть варианты, и ни один не требует покупки в «Азбуке»`, () => {
      const r = generateVariants(ctxWith(stock, hour, []), { situation: meal, meal });
      expect(r.variants.length).toBeGreaterThan(0);
      for (const v of r.variants) {
        const buyAzbuka = v.toBuy.filter((id) => catalogProducts().find((p) => p.id === id)?.store === 'azbuka');
        expect(buyAzbuka).toEqual([]);
      }
      expect(r.variants.some((v) => v.fromFridge.length > 0)).toBe(true);
    });
  }
  it('порция продукта справочника не больше, чем есть дома, и его никогда не «покупают»', () => {
    const fr = homeStock([['ref-buckwheat-boiled', 120], ['ref-chicken-roasted', 150]]);
    const r = generateVariants(ctxWith(fr, 13, []), { situation: 'lunch', meal: 'lunch' });
    for (const v of r.variants) for (const it of v.items) {
      if (it.productId === 'ref-buckwheat-boiled') expect(it.grams).toBeLessThanOrEqual(121);
      if (it.productId === 'ref-chicken-roasted') expect(it.grams).toBeLessThanOrEqual(151);
      expect(v.toBuy.some((id) => id.startsWith('ref-'))).toBe(false);
    }
  });
  it('без настройки — как раньше: покупки в «Азбуке» предлагаются', () => {
    const r = generateVariants(ctxWith([], 13), { situation: 'lunch', meal: 'lunch' });
    expect(r.variants.some((v) => v.toBuy.length > 0)).toBe(true);
  });
});

describe('Список покупок: справочник без выдуманной упаковки и цены', () => {
  it('строка справочника — «около N г, в своём магазине», без цены', () => {
    const p = ref('ref-buckwheat-boiled') as Product;
    const plan = { createdAt: TODAY, days: [{ date: TODAY, meals: [{ meal: 'lunch' as const, items: [{ productId: p.id, grams: 360 }] }] }] };
    const [line] = shoppingList([p], plan, [], TODAY);
    expect(line.price).toBeNull();
    expect(line.natural).toMatch(/в своём магазине/);
  });
});

describe('Блюдо из справочника: порция — несколько единиц, а не одна', () => {
  it('голубцы и тефтели дома: в подсказке больше одной единицы, но не больше, чем есть', () => {
    const fr = homeStock([['ref-dish-cabbage-rolls', 600], ['ref-dish-meatballs-sauce', 500]]);
    const r = generateVariants(ctxWith(fr, 13, []), { situation: 'lunch', meal: 'lunch' });
    const items = r.variants.flatMap((v) => v.items).filter((i) => i.productId === 'ref-dish-cabbage-rolls' || i.productId === 'ref-dish-meatballs-sauce');
    expect(items.length).toBeGreaterThan(0);
    for (const it of items) {
      const unit = ref(it.productId).packageWeight;
      expect(it.grams).toBeGreaterThan(unit);
      expect(it.grams).toBeLessThanOrEqual(unit === 120 ? 600 : 500);
    }
  });
});

import { portionLabel } from '../domain/nutrition';
describe('Справочник: честные подписи порций и роли блюд', () => {
  it('без «упаковок»: «3 голубца», «2 порции», иначе вес', () => {
    expect(portionLabel(ref('ref-dish-cabbage-rolls'), 360)).toBe('3 голубца, 360 г');
    expect(portionLabel(ref('ref-dish-meatballs-sauce'), 258)).toBe('2 порции, 258 г');
    expect(portionLabel(ref('ref-buckwheat-boiled'), 200)).toBe('200 г');
    for (const g of [120, 240, 258, 500]) expect(portionLabel(ref('ref-dish-meatballs-sauce'), g)).not.toMatch(/упаков/);
  });
  it('тефтели в соусе — основное к гарниру; голубцы с рисом — блюдо целиком; суп, салат, чипсы — по смыслу', () => {
    expect(ref('ref-dish-meatballs-sauce').role).toBe('main');
    expect(ref('ref-dish-cabbage-rolls').role).toBe('meal');
    const byName = (n: string) => referenceProducts().find((p) => p.name.startsWith(n))!;
    expect(byName('Борщ постный').role).toBe('soup');
    expect(byName('Греческий салат').role).toBe('salad');
    expect(byName('Чипсы картофельные').role).toBe('snack');
    expect(byName('Картофельное пюре').role).toBe('side');
  });
});

import { generatePlan } from '../recommend/planner';
describe('План на неделю без «Азбуки»: из дома и своего магазина, а не из кафе', () => {
  it('B8: блюд кафе в плане немного, покупок в «Азбуке» нет, в списке — справочник «в своём магазине»', () => {
    const ctx = ctxWith(homeStock(B8_STOCK), 9, []);
    const { plan } = generatePlan(ctx, { startDate: TODAY, days: 7 });
    const items = plan.days.flatMap((d) => d.meals.flatMap((m) => m.items));
    const all = [...catalogProducts(), ...referenceProducts()];
    const venue = items.filter((i) => all.find((p) => p.id === i.productId)?.venue).length;
    expect(venue / items.length).toBeLessThan(0.15);
    const lines = shoppingList(ctx.products, plan, ctx.fridge, TODAY);
    expect(lines.filter((l) => catalogProducts().find((p) => p.id === l.productId)?.store === 'azbuka')).toEqual([]);
    for (const l of lines.filter((x) => x.productId.startsWith('ref-'))) expect(l.price).toBeNull();
  }, 120_000);
});
