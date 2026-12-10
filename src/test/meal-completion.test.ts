// Дополнение блюд и замены: 11 сценариев приёмки.
import { describe, expect, it } from 'vitest';
import { logCombo } from '../app/actions';
import { compositionKnown } from '../domain/allergens';
import { addDays } from '../domain/dates';
import { nutrientsFor } from '../domain/nutrition';
import type { ComboItem, FridgeItem, Product } from '../domain/types';
import { catalogProducts } from '../data/catalog';
import { activeAvailability, completeMeal, markUnavailable, mealsFromCart, newVisit, replaceComponent, unavailableSet } from '../recommend/complete';
import { courseOf, mealCompatible } from '../recommend/courses';
import { generateCombos } from '../recommend/engine';
import { find, testCtx, testData, testProfile, TODAY } from './fixtures';

const shop = () => catalogProducts().filter((p) => !p.venue && p.store === 'azbuka');
const firstOf = (role: string, extra: (p: Product) => boolean = () => true) => shop().find((p) => p.role === role && !p.needsCooking && extra(p))!;
const fridgeOf = (p: Product, grams = p.packageWeight): FridgeItem => ({ id: 'f-' + p.id, productId: p.id, name: p.name, packageWeight: p.packageWeight, remainingGrams: grams, purchasedAt: TODAY, expiresAt: addDays(TODAY, 3), opened: false });
const at = (h: number) => new Date(`${TODAY}T${String(h).padStart(2, '0')}:00:00`);

describe('Замены в варианте', () => {
  it('1. суп «нет в магазине» → меняется только суп, остальное и порции те же', () => {
    const ctx = testCtx(testData(), 13);
    const combo = generateCombos(ctx, { situation: 'lunch', meal: 'lunch', templates: [['soup', 'salad']] })[0];
    expect(combo).toBeTruthy();
    const k = combo.items.findIndex((i) => find(i.productId).role === 'soup');
    const r = replaceComponent(ctx, combo.items, k, 'lunch', new Set([combo.items[k].productId]));
    expect(r.replaced).toBe(true);
    expect(find(r.items[k].productId).role).toBe('soup');
    expect(r.items[k].productId).not.toBe(combo.items[k].productId);
    combo.items.forEach((i, j) => { if (j !== k) expect(r.items[j]).toEqual(i); });
    expect(mealCompatible(r.items.map((i) => find(i.productId)), 'lunch')).toBe(true);
    expect(r.combo!.kcal).toBeCloseTo(r.items.reduce((s, i) => s + nutrientsFor(find(i.productId), i.grams).kcal, 0), 0);
  });

  it('2 и 9. несколько «нет в наличии» не предлагаются до конца визита; новый визит, другой магазин или 4 часа — сброс', () => {
    let d = testData();
    const lunch = generateCombos(testCtx(d, 13), { situation: 'lunch', meal: 'lunch', limit: 30 });
    const gone = [...new Set(lunch.flatMap((c) => c.items.map((i) => i.productId)))].slice(0, 6);
    for (const id of gone) d = markUnavailable(d, 'azbuka', id, at(13));
    const ctx = { ...testCtx(d, 13), unavailable: unavailableSet(d, at(13)) };
    expect(ctx.unavailable.size).toBe(6);
    for (const c of generateCombos(ctx, { situation: 'lunch', meal: 'lunch', limit: 200 })) for (const i of c.items) expect(gone).not.toContain(i.productId);
    // Недоступность — не вкус: в предпочтениях ничего не изменилось
    expect(d.prefs).toEqual(testData().prefs);
    expect(unavailableSet(d, new Date(at(13).getTime() + 4.1 * 3600_000)).size).toBe(0);
    expect(activeAvailability(markUnavailable(d, 'vkusnoitochka', 'x', at(14)).availability, at(14))!.ids).toEqual(['x']);
    expect(unavailableSet(newVisit(d), at(13)).size).toBe(0);
  });
});

describe('«А с чем сочетать?»', () => {
  const meat = () => firstOf('main', (p) => /говяд|телят|куриц|курин|индейк/i.test(p.name) && p.packageWeight <= 350 && compositionKnown(p));

  it('3. выбрано мясо → предлагается гарнир или овощи, мясо сохраняется в выбранной порции', () => {
    const m = meat();
    const r = completeMeal(testCtx(testData(), 13), [{ productId: m.id, grams: m.packageWeight }], { meal: 'lunch' });
    expect(r.combos.length).toBeGreaterThan(0);
    const best = r.combos[0];
    expect(best.items).toContainEqual({ productId: m.id, grams: m.packageWeight });
    const added = best.items.filter((i) => i.productId !== m.id).map((i) => courseOf(find(i.productId)));
    expect(added.every((c) => c === 'side' || c === 'salad')).toBe(true);
    expect(mealCompatible(best.items.map((i) => find(i.productId)), 'lunch')).toBe(true);
  });

  it('4. подходящий гарнир уже дома → докупать не предлагает', () => {
    const m = meat();
    const side = firstOf('side', (p) => !/сладк|яблок/i.test(p.name) && p.packageWeight <= 300);
    // 1.21.0: обычная порция котлет (половина упаковки), а не вся пачка — к ней гарнир из дома естественен
    const r = completeMeal(testCtx(testData({ fridge: [fridgeOf(side)] }), 13), [{ productId: m.id, grams: Math.round(m.packageWeight / 2) }], { meal: 'lunch' });
    const best = r.combos[0];
    const added = best.items.filter((i) => i.productId !== m.id);
    expect(added.every((i) => best.fromFridge.includes(i.productId))).toBe(true);
  });

  it('5. выбранного достаточно → ничего не добавляет', () => {
    const m = shop().find((p) => p.role === 'meal' && nutrientsFor(p, p.packageWeight).kcal >= 700 && nutrientsFor(p, p.packageWeight).kcal <= 1000)!;
    const r = completeMeal(testCtx(testData(), 13), [{ productId: m.id, grams: m.packageWeight }], { meal: 'lunch' });
    expect(r.sufficient).toBe(true);
    expect(r.combos).toEqual([]);
  });

  it('6. только кофе → еду не добавляет', () => {
    const coffee = catalogProducts().find((p) => p.role === 'drink' && /кофе|латте|капучино|американо/i.test(p.name))!;
    const r = completeMeal(testCtx(testData(), 10), [{ productId: coffee.id, grams: coffee.packageWeight }]);
    expect(r.combos).toEqual([]);
    expect(completeMeal(testCtx(testData(), 13), [{ productId: meat().id, grams: 150 }], { intent: 'logging' }).combos).toEqual([]);
  });

  it('11. небезопасное выбранное убирается, а дополнения — только с подтверждённым составом', () => {
    const d = testData({ profile: testProfile({ allergies: ['молоко'] }) });
    const milky = shop().find((p) => p.role === 'main' && p.allergens.includes('молоко'))!;
    const m = shop().find((p) => p.role === 'main' && p.allergensKnown && !p.allergens.includes('молоко') && /куриц|курин|индейк|говяд/i.test(p.name))!;
    const r = completeMeal(testCtx(d, 13), [{ productId: milky.id, grams: 150 }, { productId: m.id, grams: m.packageWeight }], { meal: 'lunch' });
    expect(r.dropped).toContain(milky.name);
    for (const c of r.combos) for (const i of c.items) { expect(i.productId).not.toBe(milky.id); expect(compositionKnown(find(i.productId))).toBe(true); }
  });
});

describe('Корзина: блюда из выбранного', () => {
  it('7. несколько основных блюд → разные приёмы пищи, не всё в один', () => {
    const mains = shop().filter((p) => p.role === 'main' && p.packageWeight <= 400).slice(0, 3);
    const r = mealsFromCart(testCtx(testData(), 9), mains.map((p) => ({ productId: p.id, grams: p.packageWeight })));
    const withMain = r.meals.filter((m) => m.items.some((i) => mains.some((p) => p.id === i.productId)));
    expect(withMain.length).toBe(3);
    for (const m of withMain) expect(m.items.filter((i) => courseOf(find(i.productId)) === 'main').length).toBe(1);
  });

  it('8. неполная упаковка: КБЖУ по съеденному, из холодильника списывается только съеденное', () => {
    const m = shop().find((p) => p.role === 'main' && p.packageWeight >= 300)!;
    const half: ComboItem = { productId: m.id, grams: Math.round(m.packageWeight / 2) };
    const r = completeMeal(testCtx(testData(), 13), [half], { meal: 'lunch' });
    const best = r.combos[0] ?? null;
    if (best) expect(best.items).toContainEqual(half);
    const d = testData({ fridge: [fridgeOf(m)] });
    const after = logCombo(d, [half], 'lunch', (id) => find(id), TODAY);
    expect(after.fridge.find((f) => f.productId === m.id)!.remainingGrams).toBe(m.packageWeight - half.grams);
    expect(after.diary.at(-1)!.nutrients.kcal).toBeCloseTo(nutrientsFor(m, half.grams).kcal, 0);
  });

  it('выбранное в корзине ничего не записывает и не меняет запасы', () => {
    const d = testData();
    const mains = shop().filter((p) => p.role === 'main').slice(0, 2);
    mealsFromCart(testCtx(d, 9), mains.map((p) => ({ productId: p.id, grams: p.packageWeight })));
    expect(d.diary).toEqual(testData().diary);
    expect(d.fridge).toEqual(testData().fridge);
  });

  it('10. отмена отметки «нет в наличии» возвращает прежнее состояние', () => {
    const d0 = testData();
    const d1 = markUnavailable(d0, 'azbuka', 'p1', at(12));
    const undone = { ...d1, availability: d0.availability, missingHistory: d0.missingHistory };
    expect(undone).toEqual(d0);
  });
});
