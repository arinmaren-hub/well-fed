// 1.20.0: естественные порции, свежие фрукты и овощи без взвешивания, необязательные дополнения.
import { describe, expect, it } from 'vitest';
import { catalogProducts } from '../data/catalog';
import { addProduce, addToFridge, consumeFromFridge } from '../domain/fridge';
import { edibleFromGross, isPlainProduce, naturalPortion, naturalPurchase } from '../domain/naturalUnits';
import { nutrientsFor, portionLabel } from '../domain/nutrition';
import { markShown } from '../domain/prefs';
import { logCombo } from '../app/actions';
import { transaction } from '../app/transaction';
import { servingOptions } from '../recommend/courses';
import { generateCombos, generateVariants, scoreCombo, fridgeMap, type Variant } from '../recommend/engine';
import { shoppingList } from '../recommend/planner';
import { find, testCtx, testData, TODAY } from './fixtures';

const days = (n: number) => Array.from({ length: n }, (_, k) => `2026-03-${String(10 + k).padStart(2, '0')}`);

describe('Естественные порции', () => {
  it('1. одна котлета из упаковки на 2 шт.', () => {
    const p = find('av-414188');
    expect(servingOptions(p)).toContain(75);
    expect(portionLabel(p, 75)).toBe('1 котлета из упаковки, 75 г');
  });
  it('2. половина упаковки языка', () => {
    const p = find('av-330330');
    expect(servingOptions(p)).toContain(150);
    expect(portionLabel(p, 150)).toMatch(/^половина упаковки/);
  });
  it('без известного числа штук — не выдумываем штуки', () => {
    expect(naturalPortion(find('av-304562'), 140)).toBeNull(); // котлеты 280 г без числа штук
  });
  it('3. одно яблоко из покупки на вес', () => {
    const apple = find('gen-apple');
    let fridge = addProduce([], apple, TODAY, { grossGrams: 600 });
    expect(fridge[0].remainingGrams).toBe(540); // 600 г с сердцевиной → съедобная часть
    const r = consumeFromFridge(fridge, fridge[0].id, apple.piece!.grams, apple, TODAY, 'snack');
    fridge = r.fridge;
    expect(portionLabel(apple, r.entry.grams!)).toMatch(/^1 яблоко/);
    expect(fridge[0].remainingGrams).toBe(360);
  });
  it('4. купила 4 мандарина, съела 1 → осталось 3', () => {
    const m = find('gen-mandarin');
    let fridge = addProduce([], m, TODAY, { pieces: 4 });
    fridge = consumeFromFridge(fridge, fridge[0].id, m.piece!.grams, m, TODAY, 'snack').fridge;
    expect(fridge[0].remainingGrams / m.piece!.grams).toBe(3);
    expect(portionLabel(m, fridge[0].remainingGrams)).toMatch(/^3 мандарина/);
  });
  it('5. три мини-огурца разного веса: оценка без исправлений', () => {
    const mini = find('gen-cucumber-mini');
    const est = 3 * mini.piece!.grams; // 75 г
    const real = 32 + 27 + 20; // 79 г
    expect(portionLabel(mini, est)).toMatch(/^3 мини-огурца/);
    expect(Math.abs(nutrientsFor(mini, est).kcal - nutrientsFor(mini, real).kcal)).toBeLessThan(1);
  });
  it('6–7. черри отличаются от помидоров, мини-огурцы — от обычных', () => {
    expect(find('gen-cherry').piece!.grams).toBeLessThan(find('gen-tomato').piece!.grams);
    expect(portionLabel(find('gen-cherry'), 100)).toMatch(/^около 7 помидоров черри/);
    expect(portionLabel(find('gen-tomato'), 150)).toMatch(/^1 помидор/);
    expect(find('gen-cucumber-mini').piece!.grams).toBeLessThan(find('gen-cucumber').piece!.grams);
    expect(portionLabel(find('gen-cucumber'), 100)).toMatch(/^1 огурец/);
  });
  it('8. калории фруктов считаются без взвешивания и не занижаются', () => {
    const banana = find('gen-banana');
    expect(nutrientsFor(banana, banana.piece!.grams).kcal).toBeGreaterThan(100); // банан ≈ 115 ккал, не «бесплатный»
    expect(portionLabel(banana, banana.piece!.grams)).toMatch(/^1 банан, ≈120 г/);
  });
  it('9–10. перевод веса покупки в съедобную часть — один раз', () => {
    const banana = find('gen-banana');
    expect(edibleFromGross(banana, 500)).toBe(320);
    // съедено 120 г (это уже съедобные граммы) — ещё раз не пересчитываем
    let fridge = addProduce([], banana, TODAY, { grossGrams: 500 });
    const r = consumeFromFridge(fridge, fridge[0].id, 120, banana, TODAY, 'snack');
    expect(r.entry.grams).toBe(120);
    expect(r.entry.nutrients.kcal).toBeCloseTo(nutrientsFor(banana, 120).kcal, 5);
    fridge = r.fridge;
    expect(fridge[0].remainingGrams).toBe(200);
  });
  it('11. кожура не остаётся «едой в холодильнике»', () => {
    const m = find('gen-mandarin');
    let fridge = addProduce([], m, TODAY, { grossGrams: 430 }); // ≈4 мандарина с кожурой
    for (let k = 0; k < 4 && fridge.length; k++) fridge = consumeFromFridge(fridge, fridge[0].id, m.piece!.grams, m, TODAY, 'snack').fridge;
    expect(fridge.length).toBe(0); // 430 × 0,74 = 318 г съедобного; 4 × 80 г съедено — фантомного остатка нет
  });
  it('покупка свежих фруктов: штуками и примерным весом', () => {
    expect(naturalPurchase(find('gen-apple'), 540)).toBe('3 яблока, примерно 600 г');
    const plan = { createdAt: TODAY, days: [{ date: TODAY, meals: [{ meal: 'snack' as const, items: [{ productId: 'gen-apple', grams: 540 }] }] }] };
    expect(shoppingList(catalogProducts(), plan, [], TODAY)[0].natural).toBe('3 яблока, примерно 600 г');
  });
  it('18. простые свежие овощи отличаются от овощей с маслом и заправкой', () => {
    expect(isPlainProduce(find('gen-cucumber'))).toBe(true);
    expect(isPlainProduce(find('gen-cherry'))).toBe(true);
    const oily = catalogProducts().filter((p) => p.role === 'veg' && /масл|жарен|заправк|по-корейски/i.test(p.name));
    expect(oily.length).toBeGreaterThan(0);
    for (const p of oily) { expect(isPlainProduce(p), p.name).toBe(false); expect(naturalPortion(p, 150)).toBeNull(); }
  });
});

describe('Необязательные дополнения', () => {
  const withOptional = (): { v: Variant; ctx: ReturnType<typeof testCtx> } => {
    for (const today of days(20)) for (const [meal, hour] of [['lunch', 13], ['dinner', 19], ['breakfast', 9]] as const) {
      const ctx = { ...testCtx(testData(), hour), today };
      const r = generateVariants(ctx, { situation: meal, meal });
      const v = r.variants.find((x) => x.optional);
      if (v) return { v, ctx };
    }
    throw new Error('нет дополнения');
  };
  it('появляется выборочно, а не к каждому приёму', () => {
    let calls = 0, withOpt = 0;
    const kinds = new Set<string>();
    for (const today of days(9)) for (const [meal, hour] of [['lunch', 13], ['dinner', 19], ['breakfast', 9]] as const) {
      const r = generateVariants({ ...testCtx(testData(), hour), today }, { situation: meal, meal });
      calls++;
      const o = r.variants.filter((x) => x.optional);
      expect(o.length).toBeLessThanOrEqual(1);
      if (o.length) { withOpt++; kinds.add(o[0].optional!.item.productId); }
    }
    expect(withOpt).toBeGreaterThan(0);
    expect(withOpt).toBeLessThan(calls * 0.6);
    expect(kinds.size).toBeGreaterThan(1); // не один и тот же мандарин
  }, 90_000);
  it('12. не выбрано: не в итогах, не в дневнике, не в покупках, не в обучении', () => {
    const { v, ctx } = withOptional();
    const id = v.optional!.item.productId;
    expect(v.items.some((i) => i.productId === id)).toBe(false);
    const sumKcal = v.items.reduce((s, i) => s + nutrientsFor(find(i.productId), i.grams).kcal, 0);
    expect(Math.round(v.kcal)).toBe(Math.round(sumKcal));
    const d = logCombo(testData(), v.items, 'lunch', find, ctx.today);
    expect(d.diary.some((e) => e.productId === id)).toBe(false);
    const prefs = markShown(testData().prefs, v.items.map((i) => i.productId), ctx.today);
    expect(prefs.shown?.[id]).toBeUndefined();
    const plan = { createdAt: ctx.today, days: [{ date: ctx.today, meals: [{ meal: 'lunch' as const, items: v.items }] }] };
    expect(shoppingList(catalogProducts(), plan, [], ctx.today).some((l) => l.productId === id)).toBe(false); // 14
  });
  it('13. выбрано: пересчёт итогов и запись в дневник', () => {
    const { v, ctx } = withOptional();
    const items = [...v.items, v.optional!.item];
    const re = scoreCombo(items, { ctx, meal: 'lunch', situation: 'lunch', kcalTarget: 700, proteinTarget: 40, recent: new Map(), fridgeIds: fridgeMap([], ctx.today), userEdited: true })!;
    expect(re.kcal).toBeGreaterThan(v.kcal);
    const d = logCombo(testData(), items, 'lunch', find, ctx.today);
    expect(d.diary.some((e) => e.productId === v.optional!.item.productId)).toBe(true);
  });
  it('15. только напиток и «хочу сладкого» — без дополнений', () => {
    for (const today of days(12)) {
      const ctx = { ...testCtx(testData(), 13), today };
      expect(generateVariants(ctx, { situation: 'sweet' }).variants.some((v) => v.optional)).toBe(false);
      expect(generateVariants(ctx, { situation: 'lunch', meal: 'lunch', intent: 'beverage_only' }).variants.some((v) => v.optional)).toBe(false);
      expect(generateVariants({ ...ctx, hour: 17 }, { situation: 'snack', meal: 'snack' }).variants.some((v) => v.optional)).toBe(false);
    }
  });
  it('дома есть фрукты — дополнение берётся из дома', () => {
    const fridge = addToFridge([], find('gen-apple'), 3, TODAY, '2026-03-30');
    let found = false;
    for (const today of days(20)) {
      const r = generateVariants({ ...testCtx(testData({ fridge }), 13), fridge, today }, { situation: 'lunch', meal: 'lunch' });
      const o = r.variants.find((v) => v.optional)?.optional;
      if (o && o.item.productId === 'gen-apple') { found = true; expect(o.text).toMatch(/дома есть яблок/); break; }
    }
    expect(found).toBe(true);
  });
});

describe('Состав приёма', () => {
  it('16. выбрано готовое самостоятельное блюдо — ничего лишнего не навязываем', async () => {
    const { completeMeal } = await import('../recommend/complete');
    const meal = catalogProducts().find((p) => p.id === 'av-588942')!; // бедро цыплёнка с картофелем, 290 г
    const r = completeMeal(testCtx(testData(), 13), [{ productId: meal.id, grams: meal.packageWeight }], { meal: 'lunch' });
    // либо «этого хватит» и максимум овощи по желанию, либо гарнир не добавляется к блюду с гарниром
    for (const c of r.combos) for (const i of c.items) if (i.productId !== meal.id) expect(['veg', 'fruit']).toContain(find(i.productId).role);
  });
  it('17. котлеты на обед → на ужин не котлеты из птицы', () => {
    const lunch = logCombo(testData(), [{ productId: 'av-304562', grams: 280 }], 'lunch', find, TODAY);
    const ctx = { ...testCtx(lunch, 20), diary: lunch.diary };
    const r = generateVariants(ctx, { situation: 'dinner', meal: 'dinner' });
    for (const v of r.variants) for (const i of v.items) expect(find(i.productId).name).not.toMatch(/котлет/i);
  });
  it('свежие овощи не добавляются к каждому приёму и не занимают весь подбор', () => {
    let meals = 0, withFresh = 0;
    for (const today of days(7)) for (const [meal, hour] of [['lunch', 13], ['dinner', 19]] as const) {
      const r = generateVariants({ ...testCtx(testData(), hour), today }, { situation: meal, meal });
      for (const v of r.variants) { meals++; if (v.items.some((i) => /^(Огурц|Помидор|Томат|Перец сладк)/.test(find(i.productId).name))) withFresh++; }
    }
    expect(withFresh / meals).toBeLessThan(0.35);
  }, 60_000); // ~8 с локально, на загруженном CI бывало 21 с (порог 20 с)
  it('порция свежих овощей — не вся упаковка', () => {
    const cherry = catalogProducts().filter((p) => /^Помидоры черри/.test(p.name));
    for (const p of cherry) for (const g of servingOptions(p)) expect(g).toBeLessThanOrEqual(150);
    const ctx = testCtx(testData(), 17);
    const cs = generateCombos(ctx, { situation: 'snack', meal: 'snack', templates: [['snack', 'veg']], limit: 200 });
    for (const c of cs) for (const i of c.items) if (/^Огурцы свежие|^Помидоры черри/.test(find(i.productId).name)) expect(i.grams).toBeLessThanOrEqual(200);
  });
  it('19. запасы сохраняются, отмена точная', () => {
    const m = find('gen-mandarin');
    const d0 = testData({ fridge: addProduce([], m, TODAY, { pieces: 4 }, '2026-03-20') });
    const d1 = logCombo(d0, [{ productId: m.id, grams: 80 }], 'snack', find, TODAY);
    expect(d1.fridge[0].remainingGrams).toBe(240);
    expect(d1.fridge.every((f) => f.remainingGrams >= 0)).toBe(true);
    const tx = transaction(d0, d1, 't');
    expect(tx.undo(tx.next).fridge).toEqual(d0.fridge);
  });
});
