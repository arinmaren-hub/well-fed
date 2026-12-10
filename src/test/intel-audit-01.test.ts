// Регрессии по Intelligence Audit 01 (R1–R15): каждый тест повторяет реальный сбой из исходного замера.
import { describe, expect, it } from 'vitest';
import { logCombo, pickLot } from '../app/actions';
import { allergyVerdict } from '../domain/allergens';
import { makeBackup, parseBackup } from '../domain/backup';
import { addDays } from '../domain/dates';
import { addToFridge } from '../domain/fridge';
import { nutrientsFor, plausibleNutrition } from '../domain/nutrition';
import type { Product } from '../domain/types';
import { analyzeCart } from '../recommend/cart';
import { generateVariants, safety } from '../recommend/engine';
import { SWEET_NAME } from '../recommend/intent';
import { shoppingList } from '../recommend/planner';
import { chains, comboTips, lineInfo, mealTarget } from '../recommend/venueCombo';
import { catalogProducts } from '../data/catalog';
import { find, testCtx, testData, testProfile, TODAY } from './fixtures';

const named = (name: string, over: Partial<Product> = {}): Product => ({ ...catalogProducts().find((p) => p.role === 'snack')!, id: 'x-' + name, name, allergens: [], allergensKnown: false, category: '', ...over });

describe('R1 аллергены по названию', () => {
  it.each([
    ['Фисташки жареные солёные', 'орехи'], ['Пралине с фундуком', 'орехи'], ['Хумус с тахини', 'кунжут'], ['Тирамису классический', 'яйцо'],
  ])('%s → %s', (name, a) => {
    expect(allergyVerdict(named(name), [a]).verdict).toBe('likely');
  });
});

describe('R2 только напитки в кафе', () => {
  it('к подносу из одних напитков еду не предлагаем', () => {
    const ctx = testCtx(testData(), 15);
    for (const venue of chains()) {
      const drink = venue.items.find((i) => i.role === 'drink' && i.variants.length > 0);
      if (!drink) continue;
      const li = lineInfo(venue, { itemId: drink.id, v: 0 });
      if (!li) continue;
      const mb = mealTarget(ctx, 'lunch');
      const tips = comboTips(venue, [li], mb.kcal, mb.protein, 'lunch');
      const foodAdds = tips.flatMap((t) => t.add ?? []).map((l) => venue.items.find((i) => i.id === l.itemId)!).filter((i) => i.role !== 'drink' && i.kind !== 'drink');
      expect(foodAdds, venue.id).toEqual([]);
    }
  });
});

describe('R3 некорректные значения', () => {
  const bad = [named('Плохой 1', { per100: { kcal: NaN, protein: 1, fat: 1, carbs: 1, fiber: null } }), named('Плохой 2', { per100: { kcal: -50, protein: 1, fat: 1, carbs: 1, fiber: null } }), named('Плохой 3', { per100: { kcal: 5000, protein: 1, fat: 1, carbs: 1, fiber: null } }), named('Плохой 4', { packageWeight: 0 })];
  it('не проходят проверку и не попадают в подбор', () => {
    for (const p of bad) expect(plausibleNutrition(p)).toBe(false);
    const d = testData({ userProducts: bad });
    const r = generateVariants(testCtx(d, 13), { situation: 'snack', meal: 'snack' });
    expect(r.variants.flatMap((v) => v.items).some((i) => i.productId.startsWith('x-'))).toBe(false);
  });
  it('в дневник не попадают отрицательные или NaN калории', () => {
    for (const p of bad) { const n = nutrientsFor(p, 100); expect(Number.isFinite(n.kcal) && n.kcal >= 0).toBe(true); }
  });
});

describe('R4 диеты', () => {
  const veg = testProfile({ diet: ['вегетарианское'] });
  const fishFast = testProfile({ diet: ['пост, рыба можно'] });
  const prefs = testData().prefs;
  it.each(['Телятина отварная в бульоне', 'Горбуша балык холодного копчения', 'Салат «Крабовый»', 'Блинчики с сёмгой', 'Салат слоёный с копчёным цыплёнком и орехами', 'Язык говяжий отварной', 'Перепёлка запечённая', 'Салат оливье с раковыми шейками'])('вегетарианцу не подходит: %s', (name) => {
    expect(safety(named(name), veg, prefs).ok).toBe(false);
  });
  it('в пост с рыбой: цыплёнок с «ё» тоже мясо, рыба можно', () => {
    expect(safety(named('Салат слоёный с копчёным цыплёнком'), fishFast, prefs).ok).toBe(false);
    expect(safety(named('Эсколар с овощами'), fishFast, prefs).ok).toBe(true);
  });
  it('кабачковая икра остаётся вегетарианской', () => {
    expect(safety(named('Икра кабачковая'), veg, prefs).ok).toBe(true);
  });
  it('без свинины: ветчина из индейки можно, просто колбаса — нет', () => {
    const np = testProfile({ diet: ['без свинины'] });
    expect(safety(named('Завтрак-боул с ветчиной из индейки'), np, prefs).ok).toBe(true);
    expect(safety(named('Колбаса докторская'), np, prefs).ok).toBe(false);
  });
});

describe('R5 FIFO по сроку', () => {
  it('сначала списывается непросроченная партия с ближайшим сроком', () => {
    const p = find('av-566068');
    let fridge = addToFridge([], p, 1, addDays(TODAY, -10), addDays(TODAY, -1)); // просрочено
    fridge = addToFridge(fridge, p, 1, addDays(TODAY, -1), addDays(TODAY, 5));
    fridge = addToFridge(fridge, p, 1, addDays(TODAY, -2), addDays(TODAY, 2));
    expect(pickLot(fridge, p.id, TODAY)!.expiresAt).toBe(addDays(TODAY, 2));
    const after = logCombo(testData({ fridge }), [{ productId: p.id, grams: 50 }], 'lunch', (id) => (id === p.id ? p : undefined), TODAY);
    const expired = after.fridge.find((f) => f.expiresAt === addDays(TODAY, -1))!;
    expect(expired.remainingGrams).toBe(p.packageWeight);
  });
});

describe('R6 список покупок', () => {
  it('прошедшие дни плана не покупаем', () => {
    const p = find('av-566068');
    const plan = { createdAt: '', days: [{ date: addDays(TODAY, -2), meals: [{ meal: 'lunch' as const, items: [{ productId: p.id, grams: p.packageWeight }] }] }, { date: TODAY, meals: [{ meal: 'lunch' as const, items: [{ productId: p.id, grams: p.packageWeight }] }] }] };
    const l = shoppingList(catalogProducts(), plan, [], TODAY).find((x) => x.productId === p.id)!;
    expect(l.packs).toBe(1);
  });
});

describe('R7–R10 сладкое и порции', () => {
  it('«Хочу сладкого» не даёт солёных блюд', () => {
    for (let seed = 0; seed < 5; seed++) {
      const r = generateVariants(testCtx(testData(), 17), { situation: 'sweet', meal: 'snack', seed });
      for (const v of r.variants) for (const i of v.items) {
        const p = find(i.productId) ?? catalogProducts().find((x) => x.id === i.productId)!;
        expect(/мяс|сёмг|семг|лосос|курин|ветчин/i.test(p.name), p.name).toBe(false);
      }
    }
  });
  // 18 полных подборов подряд: с 1.19 (клетчатка, баланс дня) медленнее; под нагрузкой всего набора 5 с не хватает
  it('без просьбы о сладком нет печенья, тортов и батончиков', { timeout: 20_000 }, () => {
    for (const s of ['snack', 'lunch', 'surprise'] as const) for (let seed = 0; seed < 4; seed++) {
      const r = generateVariants(testCtx(testData(), s === 'lunch' ? 13 : 16), { situation: s, seed });
      for (const v of r.variants) for (const i of v.items) {
        const p = catalogProducts().find((x) => x.id === i.productId)!;
        if (!['breakfast', 'dairy', 'drink'].includes(p.role)) expect(SWEET_NAME.test(p.name), p.name).toBe(false);
      }
    }
  });
  // 18 полных подборов подряд: с 1.19 (клетчатка, баланс дня) медленнее; под нагрузкой всего набора 5 с не хватает
  it('сладкая овсянка не сочетается с салатом или креветками', { timeout: 20_000 }, () => {
    for (let seed = 0; seed < 6; seed++) for (const s of ['breakfast', 'lunch', 'dinner'] as const) {
      const r = generateVariants(testCtx(testData(), s === 'breakfast' ? 8 : s === 'lunch' ? 13 : 19), { situation: s, meal: s, seed });
      for (const v of r.variants) {
        const ps = v.items.map((i) => catalogProducts().find((x) => x.id === i.productId)!);
        const sweet = ps.some((p) => /овсян|сырник|творож/i.test(p.name) && ['breakfast', 'dairy'].includes(p.role));
        const savory = ps.some((p) => ['veg', 'salad', 'main', 'side', 'soup'].includes(p.role));
        expect(sweet && savory, ps.map((p) => p.name).join(' + ')).toBe(false);
      }
    }
  });
  // 18 полных подборов подряд: с 1.19 (клетчатка, баланс дня) медленнее; под нагрузкой всего набора 5 с не хватает
  it('порции: фрукты на развес, балык и большие салаты не целой упаковкой', { timeout: 20_000 }, () => {
    for (let seed = 0; seed < 6; seed++) for (const s of ['snack', 'lunch', 'dinner'] as const) {
      const r = generateVariants(testCtx(testData(), s === 'snack' ? 16 : s === 'lunch' ? 13 : 19), { situation: s, meal: s, seed });
      for (const v of r.variants) for (const i of v.items) {
        const p = catalogProducts().find((x) => x.id === i.productId)!;
        if (p.role === 'fruit') expect(i.grams, p.name).toBeLessThanOrEqual(300);
        if (/балык|холодного копчения/i.test(p.name)) expect(i.grams, p.name).toBeLessThanOrEqual(80);
        if (/Гауда|нарезка/i.test(p.name) && ['snack', 'dairy'].includes(p.role)) expect(i.grams, p.name).toBeLessThanOrEqual(40);
      }
    }
  });
});

describe('R11 корзина', () => {
  it('не предлагает купить то, что уже есть дома', () => {
    const fridge = catalogProducts().filter((p) => ['veg', 'dairy', 'fruit', 'main', 'side'].includes(p.role)).slice(0, 25).reduce((f, p) => addToFridge(f, p, 1, TODAY, addDays(TODAY, 5)), [] as ReturnType<typeof addToFridge>);
    const ctx = testCtx(testData({ fridge }), 12);
    const home = new Set(fridge.map((f) => f.productId));
    const cart = analyzeCart(ctx, [], 'day', 'lunch');
    for (const s of cart.suggestions) for (const a of s.add ?? []) expect(home.has(a.productId)).toBe(false);
  });
});

describe('R13 восстановление копии', () => {
  it('одна повреждённая запись пропускается, остальное восстанавливается', () => {
    const d = testData({ userProducts: [named('Хороший', { id: 'u1' }), named('Плохой', { id: 'u2', per100: { kcal: -5, protein: 1, fat: 1, carbs: 1, fiber: null } })], weights: [{ id: 'w1', date: TODAY, kg: 90 }] });
    const r = parseBackup(JSON.stringify(makeBackup(d)));
    expect(r.ok).toBe(true);
    if (r.ok) { expect(r.data.userProducts.map((p) => p.id)).toEqual(['u1']); expect(r.skipped).toEqual(['свой продукт №2']); }
  });
});

describe('Нейтральные названия категорий', () => {
  it('в каталоге и интерфейсе нет «Вредности», старые свои продукты переименовываются', async () => {
    const { CATEGORIES } = await import('../data/catalog');
    expect(CATEGORIES).not.toContain('Вредности');
    expect(catalogProducts().some((p) => p.category === 'Вредности')).toBe(false);
    const { migrate } = await import('../domain/data');
    const m = migrate({ ...testData(), userProducts: [named('Чипсы', { id: 'u', category: 'Вредности' })] });
    expect(m.userProducts[0].category).toBe('Чипсы и снеки');
  });
});
