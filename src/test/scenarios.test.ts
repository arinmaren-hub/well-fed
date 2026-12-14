// Пользовательские сценарии из технического задания (раздел 22).
import { compositionKnown } from '../domain/allergens';
import { describe, expect, it } from 'vitest';
import { buy, buyAndEat, logCombo, logEaten, markSkipped, quickEstimate } from '../app/actions';
import { allStores } from '../data/catalog';
import { dayBudget, mealBudget, unrecordedMeals } from '../domain/day';
import { addDays } from '../domain/dates';
import { addToFridge } from '../domain/fridge';
import { nutrientsFor } from '../domain/nutrition';
import { dislike } from '../domain/prefs';
import { suggestTargets } from '../domain/targets';
import type { AppData, Product } from '../domain/types';
import { analyzeCart } from '../recommend/cart';
import { complementIdeas, generateCombos, generateVariants } from '../recommend/engine';
import { todayInsights } from '../recommend/insights';
import { generatePlan, replaceMeal, shoppingList, swapAndRebalance, alternativesFor } from '../recommend/planner';
import { find, testCtx, testData, TODAY } from './fixtures';

const at = (d: AppData) => d; // читаемость
const byId = (d: AppData) => (id: string) => testCtx(d).products.find((p) => p.id === id);
const withDate = (d: AppData, date = TODAY) => ({ ...d, diary: d.diary.map((e) => ({ ...e, date })) });

describe('1. Покупает сэндвич и собирает приём пищи', () => {
  // Сводная спецификация §2: без явной просьбы белковые «добивки» не предлагаются, только кулинарное дополнение (овощи) или замена
  it('предлагает овощи и/или замену с конкретными цифрами, без белковой добивки', () => {
    const ctx = testCtx(testData(), 13);
    const a = analyzeCart(ctx, [{ key: 'a', productId: 'av-581752', grams: 160 }], 'meal', 'lunch');
    expect(a.totals.kcal).toBeCloseTo(383.2, 1);
    const kinds = a.suggestions.map((s) => s.kind);
    expect(kinds).toContain('add');
    expect(a.suggestions.find((s) => s.id.startsWith('prot-'))).toBeUndefined();
    const veg = a.suggestions.find((s) => s.id.startsWith('veg-'));
    expect(veg?.reason).toMatch(/\d+ ккал/);
  });
});

describe('Котлеты: предлагает гарниры', () => {
  it('для котлет без гарнира есть варианты гарнира с овощами', () => {
    const a = analyzeCart(testCtx(testData(), 18), [{ key: 'a', productId: 'av-566069', grams: 140 }], 'meal', 'dinner');
    const sides = a.suggestions.filter((s) => s.kind === 'side');
    expect(sides.length).toBeGreaterThanOrEqual(2);
    expect(sides.every((s) => s.add!.length >= 1)).toBe(true);
  });
  it('лазанья не отвергается, а предлагается порция и дополнение', () => {
    const a = analyzeCart(testCtx(testData(), 13), [{ key: 'a', productId: 'av-247194', grams: 400 }], 'meal', 'lunch');
    expect(a.summary).not.toMatch(/откаж|нельзя|запрещ/i);
    expect(a.suggestions.some((s) => s.kind === 'add')).toBe(true);
    // Очень большая порция — предлагается половина, а не отказ
    const big = analyzeCart(testCtx(testData(), 13), [{ key: 'b', productId: 'av-238004', grams: 1000 }], 'meal', 'lunch');
    expect(big.suggestions.some((s) => s.kind === 'portion')).toBe(true);
    expect(big.summary).toMatch(/без голодания|лёгкий приём/);
  });
});

describe('2. Покупает еду на весь день', () => {
  it('оценивает покрытие дня и предлагает, чего не хватает', () => {
    const lines = [{ key: 'a', productId: 'av-279012', grams: 300 }, { key: 'b', productId: 'av-308704', grams: 200 }];
    const a = analyzeCart(testCtx(testData(), 9), lines, 'day', 'breakfast');
    expect(a.summary).toMatch(/%/);
    expect(a.suggestions.length).toBeGreaterThan(0);
  });
  it('несколько дней: напоминает проверить сроки на упаковке', () => {
    const a = analyzeCart(testCtx(testData(), 9), [{ key: 'a', productId: 'av-238004', grams: 1000 }], 'days', 'lunch', 3);
    expect(a.warnings.join(' ')).toMatch(/срок годности/i);
  });
});

describe('3. Выбирает десерт', () => {
  it('десерт вписывается без осуждения', () => {
    const a = analyzeCart(testCtx(testData(), 15), [{ key: 'a', productId: 'av-1005961', grams: 80 }], 'meal', 'snack');
    expect(a.summary).toMatch(/[Дд]есерт/);
    expect(a.summary).not.toMatch(/плох|запрещ|срыв|наруш|отработ/i);
  });
  it('ситуация «хочу сладкого» даёт варианты с десертом или сырниками', () => {
    const r = generateVariants(testCtx(testData(), 15), { situation: 'sweet' });
    expect(r.variants.length).toBeGreaterThan(0);
  });
});

describe('4. Пропускает завтрак', () => {
  it('приложение спрашивает про незаписанный завтрак и не считает его нулём', () => {
    const d = testData();
    expect(unrecordedMeals(d.profile!, d.diary, TODAY, 13)).toContain('breakfast');
    const skipped = withDate(markSkipped(d, 'breakfast'));
    expect(unrecordedMeals(d.profile!, skipped.diary, TODAY, 13)).not.toContain('breakfast');
    const b = dayBudget(d.profile!, skipped.diary, TODAY, 13);
    expect(b.eaten.kcal).toBe(0);
    // обед после пропущенного завтрака — нормального размера, без компенсации голоданием
    const mb = mealBudget(d.profile!, b, 'lunch');
    expect(mb.kcal).toBeGreaterThan(600);
    expect(mb.kcal).toBeLessThan(1300);
  });
  it('«ел, но не записал» — ориентировочная запись', () => {
    const d = withDate(quickEstimate(testData(), 'breakfast', 500, 'Завтрак (примерно)'));
    expect(d.diary[0].approximate).toBe(true);
    expect(dayBudget(d.profile!, d.diary, TODAY, 13).eaten.kcal).toBe(500);
  });
});

describe('5. Съедает половину упаковки', () => {
  it('в дневник — половина, вторая половина — в холодильник', () => {
    const p = find('av-238004');
    const d = withDate(buyAndEat(testData(), p, 1, 250, 'lunch'));
    expect(d.diary).toHaveLength(1);
    expect(d.diary[0].nutrients.kcal).toBeCloseTo(536.25, 1);
    expect(d.fridge).toHaveLength(1);
    expect(d.fridge[0].remainingGrams).toBe(250);
    expect(d.fridge[0].opened).toBe(true);
  });
  it('две упаковки, съел одну — одна целая в холодильнике', () => {
    const p = find('av-370770');
    const d = buyAndEat(testData(), p, 2, 200, 'dinner');
    expect(d.fridge).toHaveLength(1);
    expect(d.fridge[0].remainingGrams).toBe(200);
    expect(d.fridge[0].opened).toBe(false);
  });
});

describe('Различие между купленным и съеденным', () => {
  it('«Куплено» не пишет в дневник', () => {
    const d = buy(testData(), find('av-279012'), 2);
    expect(d.diary).toHaveLength(0);
    expect(d.fridge).toHaveLength(2);
    expect(d.purchases).toHaveLength(1);
  });
});

describe('6. Ужин из уже купленных продуктов', () => {
  it('собирает комбинацию только из холодильника и списывает остатки', () => {
    let d = testData();
    d = { ...d, fridge: addToFridge(addToFridge([], find('av-566068'), 1, TODAY), find('av-443755'), 1, TODAY) };
    const combos = generateCombos(testCtx(d, 19), { situation: 'dinner', meal: 'dinner', fridgeOnly: true });
    expect(combos.length).toBeGreaterThan(0);
    const c = combos[0];
    expect(c.items.every((i) => c.fromFridge.includes(i.productId))).toBe(true);
    const after = logCombo(d, c.items, 'dinner', byId(d), TODAY);
    const totalLeft = after.fridge.reduce((s, f) => s + f.remainingGrams, 0);
    const before = d.fridge.reduce((s, f) => s + f.remainingGrams, 0);
    expect(totalLeft).toBe(before - c.items.reduce((s, i) => s + i.grams, 0));
    const insights = todayInsights(testCtx(d, 19));
    expect(insights.some((i) => i.id === 'fridge')).toBe(true);
  });
  it('просроченное не рекомендуется', () => {
    const d = { ...testData(), fridge: addToFridge(addToFridge([], find('av-566068'), 1, TODAY, addDays(TODAY, -1)), find('av-443755'), 1, TODAY, addDays(TODAY, -2)) };
    const combos = generateCombos(testCtx(d, 19), { situation: 'dinner', meal: 'dinner', fridgeOnly: true });
    expect(combos).toHaveLength(0);
  });
});

describe('7. Превышает дневную калорийность', () => {
  it('спокойное сообщение, следующий приём — обычный, без «долга»', () => {
    let d = testData();
    d = logEaten(d, find('av-238004'), 1000, 'lunch', TODAY); // 2145 ккал
    const b = dayBudget(d.profile!, d.diary, TODAY, 18);
    expect(b.over).toBe(true);
    const mb = mealBudget(d.profile!, b, 'dinner');
    expect(mb.kcal).toBeGreaterThanOrEqual(Math.round(2000 * 0.3 * 0.65 / 1));
    const ins = todayInsights(testCtx(d, 18));
    const over = ins.find((i) => i.id === 'over')!;
    expect(over.text).not.toMatch(/срыв|провал|наруш|отработ|плох/i);
    // Завтра — полный бюджет
    const tomorrow = dayBudget(d.profile!, d.diary, addDays(TODAY, 1), 9);
    expect(tomorrow.kcalLeft).toBe(2000);
  });
});

describe('8. Не находит рекомендованное блюдо', () => {
  it('можно заменить продукт аналогом той же роли', () => {
    const ctx = testCtx(testData(), 13);
    const alts = alternativesFor(ctx, { productId: 'av-581752', grams: 160 }, new Set(['av-581752']));
    expect(alts.length).toBeGreaterThan(0);
    for (const a of alts) expect(ctx.products.find((p) => p.id === a.productId)!.role).toBe('sandwich');
  });
  it('«показать другой» даёт другой вариант', () => {
    const ctx = testCtx(testData(), 13);
    const first = generateVariants(ctx, { situation: 'lunch' }).variants;
    const second = generateVariants(ctx, { situation: 'lunch', seed: 3, excludeKeys: new Set(first.map((v) => v.key)) }).variants;
    expect(second.length).toBeGreaterThan(0);
    expect(second.some((v) => !first.some((f) => f.key === v.key))).toBe(true);
  });
});

describe('9. Добавляет собственный продукт', () => {
  it('продукт участвует в рекомендациях, неизвестные значения — null', () => {
    const own: Product = { ...find('av-308704'), id: 'user-1', store: 'user', name: 'Мой боул с индейкой', reliability: 'user', url: null, per100: { kcal: 120, protein: 14, fat: null, carbs: null, fiber: null }, packageWeight: 350, role: 'meal' };
    const d = testData({ userProducts: [own] });
    const n = nutrientsFor(own, 350);
    expect(n.kcal).toBe(420);
    expect(n.fat).toBeNull();
    const combos = generateCombos(testCtx(d, 13), { situation: 'lunch', meal: 'lunch', mustInclude: ['user-1'] });
    expect(combos.length).toBeGreaterThan(0);
    expect(combos[0].approximate).toBe(true);
  });
});

describe('10. Закрывает приложение и возвращается на следующий день', () => {
  it('история сохраняется, новый день начинается с полного бюджета', () => {
    const d = logEaten(testData(), find('av-279012'), 300, 'breakfast', TODAY);
    const next = dayBudget(d.profile!, d.diary, addDays(TODAY, 1), 8);
    expect(next.eaten.kcal).toBe(0);
    expect(d.diary).toHaveLength(1);
  });
});

describe('11. Несколько дней не записывает питание', () => {
  it('без отдельного «С возвращением» и без допущения, что ничего не ел', () => {
    const d = logEaten(testData(), find('av-279012'), 300, 'breakfast', addDays(TODAY, -5));
    const ins = todayInsights(testCtx(d, 10));
    expect(ins.find((i) => i.id === 'back')).toBeUndefined();
    for (const i of ins) expect(i.text).not.toMatch(/записей нет|не ел|не было|С возвращением/);
  });
});

describe('12. Горячий ужин, только аэрогриль', () => {
  it('предлагает горячие готовые блюда и честную инструкцию', () => {
    const r = generateVariants(testCtx(testData(), 19), { situation: 'hot' });
    expect(r.variants.length).toBeGreaterThan(0);
    for (const v of r.variants) {
      const ps = v.items.map((i) => find(i.productId));
      expect(ps.some((p) => p.serve === 'hot')).toBe(true);
      expect(ps.every((p) => !p.needsCooking)).toBe(true);
    }
  });
  it('без оборудования для разогрева горячее не предлагается в «быстро»', () => {
    const d = testData();
    d.profile = { ...d.profile!, equipment: { ...d.profile!.equipment, airfryer: false } };
    const combos = generateCombos(testCtx(d, 13), { situation: 'quick', meal: 'lunch' });
    expect(combos.every((c) => c.items.every((i) => find(i.productId).heating === 'none'))).toBe(true);
  });
});

describe('13. Обновляет каталог продуктов', () => {
  it('история не меняется: в дневнике хранится снимок КБЖУ', () => {
    const d = logEaten(testData(), find('av-279012'), 300, 'breakfast', TODAY);
    const snap = d.diary[0].nutrients.kcal;
    const store = allStores()[0];
    const p = store.products.find((x) => x.id === 'av-279012')!;
    const old = p.per100.kcal;
    p.per100.kcal = 100; // «новая версия каталога»
    try {
      expect(dayBudget(d.profile!, d.diary, TODAY, 10).eaten.kcal).toBeCloseTo(snap, 5);
    } finally { p.per100.kcal = old; }
  });
});

describe('14. Восстанавливает данные из резервной копии', () => {
  it('покрыто тестами резервной копии в domain.test.ts', () => expect(true).toBe(true));
});

describe('15. Достигает целевого веса и переходит к поддержанию', () => {
  it('поддержание повышает калорийность до расхода', () => {
    const d = testData();
    const lose = suggestTargets(d.profile!)!;
    const keep = suggestTargets({ ...d.profile!, mode: 'maintain', goalWeight: 80, currentWeight: 80 })!;
    const loseAt80 = suggestTargets({ ...d.profile!, currentWeight: 80 })!;
    expect(keep.calorieTarget).toBeGreaterThan(loseAt80.calorieTarget);
    expect(lose.calorieTarget).toBeGreaterThan(0);
  });
});

describe('Безопасность и предпочтения', () => {
  it('аллергены исключаются из рекомендаций', () => {
    const d = testData();
    d.profile = { ...d.profile!, allergies: ['глютен', 'молоко'] };
    const combos = generateCombos(testCtx(d, 13), { situation: 'lunch', meal: 'lunch' });
    for (const c of combos) for (const i of c.items) {
      const p = find(i.productId);
      expect(p.allergens.some((a) => /глютен|молоко/.test(a))).toBe(false);
    }
    // Аудит 02: при аллергии продукты с неподтверждённым составом не рекомендуются вовсе
    expect(combos.length).toBeGreaterThan(0);
    expect(combos.every((c) => c.items.every((i) => compositionKnown(find(i.productId))))).toBe(true);
  });
  it('«не люблю» полностью исключает продукт', () => {
    const d = testData();
    d.prefs = dislike(d.prefs, 'av-308704');
    const combos = generateCombos(testCtx(d, 13), { situation: 'lunch', meal: 'lunch' });
    expect(combos.some((c) => c.items.some((i) => i.productId === 'av-308704'))).toBe(false);
  });
  it('нелюбимое по тексту (творог) исключается', () => {
    const d = testData();
    d.profile = { ...d.profile!, dislikes: ['творог'] };
    const combos = generateCombos(testCtx(d, 9), { situation: 'breakfast', meal: 'breakfast' });
    expect(combos.some((c) => c.items.some((i) => /творог/i.test(find(i.productId).name)))).toBe(false);
  });
  it('частые выборы повышают рейтинг', () => {
    const d = testData();
    const base = generateCombos(testCtx(d, 9), { situation: 'breakfast', meal: 'breakfast', limit: 400 });
    const idx = base.findIndex((c) => c.items.some((i) => i.productId === 'av-557369'));
    d.prefs = { ...d.prefs, scores: { 'av-557369': 6 }, favorites: ['av-557369'] };
    const boosted = generateCombos(testCtx(d, 9), { situation: 'breakfast', meal: 'breakfast', limit: 400 });
    const idx2 = boosted.findIndex((c) => c.items.some((i) => i.productId === 'av-557369'));
    expect(idx2).toBeLessThan(idx);
  });
  it('разнообразие: вчерашнее блюдо уходит ниже', () => {
    const d = testData();
    const first = generateCombos(testCtx(d, 13), { situation: 'lunch', meal: 'lunch' })[0];
    let d2 = d;
    for (const i of first.items) d2 = logEaten(d2, find(i.productId), i.grams, 'lunch', addDays(TODAY, -1));
    const again = generateCombos(testCtx(d2, 13), { situation: 'lunch', meal: 'lunch' })[0];
    expect(again.key).not.toBe(first.key);
  });
});

describe('Генератор рациона', () => {
  it('неделя: около цели, достаточно белка, разнообразно', () => {
    const ctx = testCtx(testData(), 7);
    const { plan, problems } = generatePlan(ctx, { startDate: TODAY, days: 7 });
    expect(problems).toHaveLength(0);
    expect(plan.days).toHaveLength(7);
    const kcals = plan.days.map((d) => d.meals.flatMap((m) => m.items).reduce((s, i) => s + nutrientsFor(find(i.productId), i.grams).kcal, 0));
    const avg = kcals.reduce((a, b) => a + b, 0) / 7;
    expect(avg).toBeGreaterThan(1600);
    expect(avg).toBeLessThan(2400);
    const prot = plan.days.map((d) => d.meals.flatMap((m) => m.items).reduce((s, i) => s + nutrientsFor(find(i.productId), i.grams).protein, 0));
    expect(prot.reduce((a, b) => a + b, 0) / 7).toBeGreaterThan(90);
    const ids = plan.days.flatMap((d) => d.meals.flatMap((m) => m.items.map((i) => i.productId)));
    expect(new Set(ids).size).toBeGreaterThan(20);
  });
  it('замена приёма пищи меняет его и перестраивает день', () => {
    const ctx = testCtx(testData(), 7);
    const { plan } = generatePlan(ctx, { startDate: TODAY, days: 1 });
    const replaced = replaceMeal(ctx, plan, 0, 0, 99);
    expect(replaced.days[0].meals[0].items.map((i) => i.productId).join()).not.toBe(plan.days[0].meals[0].items.map((i) => i.productId).join());
    const swapped = swapAndRebalance(ctx, plan, 0, 0, 0, alternativesFor(ctx, plan.days[0].meals[0].items[0], new Set())[0], 5);
    expect(swapped.days[0].meals[0].items[0].productId).not.toBe(plan.days[0].meals[0].items[0].productId);
  });
  it('список покупок учитывает холодильник', () => {
    const ctx = testCtx(testData(), 7);
    const { plan } = generatePlan(ctx, { startDate: TODAY, days: 1 });
    const first = plan.days[0].meals[0].items[0];
    const p = find(first.productId) ?? ctx.products.find((x) => x.id === first.productId)!;
    const fridge = addToFridge([], p, 1, TODAY);
    const list = shoppingList(ctx.products, plan, fridge, TODAY);
    const line = list.find((l) => l.productId === first.productId)!;
    expect(line.haveGrams).toBe(p.packageWeight);
  });
  it('честно сообщает, если подобрать нельзя', () => {
    const d = testData();
    d.profile = { ...d.profile!, diet: ['вегетарианское'], allergies: ['молоко', 'глютен', 'яйцо', 'горчица', 'сельдерей', 'кунжут', 'орехи', 'соя'] };
    const r = generatePlan(testCtx(d, 7), { startDate: TODAY, days: 1 });
    const empty = r.plan.days[0].meals.length === 0;
    expect(empty ? r.problems.length > 0 : true).toBe(true);
  });
});
void at;

describe('Холодильник: «достаточно докупить»', () => {
  it('к основному блюду предлагает овощи или гарнир, а не кисломолочку', () => {
    const all = testCtx().products;
    const main = all.find((p) => p.role === 'main' && p.meals.includes('dinner'))!;
    const meal = all.find((p) => p.role === 'meal' && p.meals.includes('dinner'))!;
    const d = testData({ fridge: addToFridge(addToFridge([], main, 1, TODAY), meal, 1, TODAY) });
    const ideas = complementIdeas(testCtx(d, 19));
    expect(ideas.length).toBeGreaterThan(0);
    for (const { anchor, combo } of ideas) {
      const bought = combo.toBuy.map((id) => all.find((p) => p.id === id)!);
      expect(bought.length).toBeGreaterThan(0);
      for (const b of bought) expect(['veg', 'side', 'main', 'bread', 'salad', 'soup', 'sandwich', 'fruit']).toContain(b.role);
      if (anchor.role === 'main' || anchor.role === 'meal') expect(bought.every((b) => b.role !== 'dairy' && b.role !== 'dessert')).toBe(true);
    }
  });
});

describe('Совместимость продуктов в одном приёме', () => {
  it('не предлагает сырники вместе с творогом и другие дубли по основе', () => {
    const all = testCtx().products;
    const syrniki = all.find((p) => /сырник/i.test(p.name))!;
    const tvorog = all.find((p) => /^Творог/i.test(p.name))!;
    const d = testData({ fridge: addToFridge(addToFridge([], syrniki, 1, TODAY), tvorog, 1, TODAY) });
    for (const meal of ['breakfast', 'lunch', 'dinner', 'snack'] as const) {
      for (const c of generateCombos(testCtx(d, 9), { situation: meal, meal, limit: 300 })) {
        const names = c.items.map((i) => all.find((p) => p.id === i.productId)!.name);
        const curd = names.filter((n) => /творог|творож|сырник|чизкейк/i.test(n));
        expect(curd.length, names.join(' + ')).toBeLessThanOrEqual(1);
      }
    }
  });
});

describe('Пост', () => {
  it('в пост не предлагает мясо, птицу, молочное и яйца', () => {
    const d = testData();
    d.profile = { ...d.profile!, diet: ['пост'] };
    const c = testCtx(d, 13);
    for (const meal of ['breakfast', 'lunch', 'dinner', 'snack'] as const)
      for (const combo of generateCombos(c, { situation: meal, meal, limit: 100 }))
        for (const it of combo.items) {
          const name = c.products.find((p) => p.id === it.productId)!.name;
          expect(name).not.toMatch(/куриц|говяд|индейк|творог|сырник|йогурт|кефир|омлет|лосос|треск|уха|эсколар|копчен/i);
        }
  });
  it('в пост с рыбой рыба остаётся', () => {
    const d = testData();
    d.profile = { ...d.profile!, diet: ['пост, рыба можно'] };
    const c = testCtx(d, 13);
    const names = ['lunch', 'dinner'].flatMap((meal) => generateCombos(c, { situation: meal as 'lunch', meal: meal as 'lunch', limit: 200 }).flatMap((x) => x.items.map((i) => c.products.find((p) => p.id === i.productId)!.name)));
    expect(names.some((n) => /лосос|треск|тунц|рыб/i.test(n))).toBe(true);
    expect(names.some((n) => /куриц|говяд|индейк/i.test(n))).toBe(false);
  });
});

describe('Хлеб, чипсы и орехи', () => {
  it('чипсы не попадают в рекомендации, хлеб — тоже, орехи — горстью', () => {
    const c = testCtx(testData(), 13);
    for (const meal of ['breakfast', 'lunch', 'dinner', 'snack'] as const) {
      const v = generateVariants(c, { situation: meal });
      for (const combo of v.variants) for (const it of combo.items) {
        const p = c.products.find((x) => x.id === it.productId)!;
        expect(p.role).not.toBe('treat');
        expect(p.role).not.toBe('bread');
        if (/орех|миндал|кешью|семечк/i.test(p.name)) expect(it.grams).toBe(30);
      }
    }
  });
});
