// 1.19.0: клетчатка и разнообразие. Регрессионный сценарий — реальный дневник пользователя:
// «У меня есть ощущение, что у приложения стоит задача только по белку. Он вообще не дает клетчатку».
// Уха «Финская» 252 ккал, котлеты из говядины 562 ккал / 47 г, котлеты из птицы 654 ккал / 55 г, салат по-гречески 383 ккал (выбран самим человеком).
import { describe, expect, it } from 'vitest';
import { render } from '@testing-library/react';
import { createElement } from 'react';
import { catalogProducts } from '../data/catalog';
import { diaryEntryFor } from '../domain/fridge';
import { balanceSnapshot, fiberGoalToday, foodProfile, toHistory } from '../domain/foodGroups';
import { dayBudget, mealBudget } from '../domain/day';
import { emptyPrefs } from '../domain/prefs';
import type { DiaryEntry, MealType } from '../domain/types';
import { completeMeal } from '../recommend/complete';
import { balanceFor, generateVariants, productIndex, scoreCombo, simpleFresh, type Ctx } from '../recommend/engine';
import { fridgeMap } from '../recommend/engine';
import { generatePlan } from '../recommend/planner';
import { FiberLine } from '../ui/common';
import { find, testData, testCtx, testProfile, TODAY } from './fixtures';

const UHA = 'av-443768', BEEF_PATTIES = 'av-304562', POULTRY_PATTIES = 'av-566069', GREEK = 'av-354806';
const log = (id: string, grams: number, meal: MealType, date = TODAY): DiaryEntry => diaryEntryFor(find(id), grams, date, meal);
const ctxWith = (diary: DiaryEntry[], hour: number): Ctx => testCtx(testData({ diary, profile: testProfile({ calorieTarget: 2050, proteinMin: 145, proteinMax: 170 }) }), hour);
const GUILT = /не хватает|недобор|дефицит|мало клетчатк|должен|нужно добрать|не забудь|пропусти|слишком много белка/i;

describe('Клетчатка: данные и происхождение', () => {
  it('справочная клетчатка есть только у простых продуктов; у сложных блюд — неизвестно, а не ноль', () => {
    const lentils = find('av-557287');
    expect(lentils.per100.fiber).toBe(7.9);
    expect(foodProfile(lentils).fiber.provenance).toBe('reference');
    const patties = find(BEEF_PATTIES);
    expect(patties.per100.fiber).toBeNull();
    expect(foodProfile(patties).fiber.provenance).toBe('unknown');
    expect(foodProfile(patties).fiber.per100).toBeNull();
    // Сложное блюдо с крупой: только качественная группа, без числа
    const buckwheatBeef = find('av-511999');
    expect(foodProfile(buckwheatBeef).fiber.provenance).toBe('group');
    expect(foodProfile(buckwheatBeef).fiber.per100).toBeNull();
    expect(foodProfile(buckwheatBeef).plants).toContain('wholegrain');
  });

  it('группы: цельные крупы, бобовые, овощи, фрукты, ягоды, орехи различаются', () => {
    expect(foodProfile(find('av-469452')).plants).toContain('wholegrain'); // гречка
    expect(foodProfile(find('av-279295')).plants).toEqual(expect.arrayContaining(['legume', 'veg'])); // чечевица с овощами
    expect(foodProfile(find('av-230700')).plants).toContain('berry'); // голубика
    expect(foodProfile(find('av-093541')).plants).toContain('fruit'); // груши
    expect(foodProfile(find('av-021096')).plants).toContain('nuts'); // грецкие орехи
    expect(foodProfile(find('av-247467')).starch).toBe('potato'); // картофель по-деревенски — не овощ
    expect(foodProfile(find('av-247467')).plants).not.toContain('veg');
    // Десерт с ягодами — не порция ягод
    expect(catalogProducts().filter((p) => p.role === 'dessert').every((p) => foodProfile(p).plants.length === 0)).toBe(true);
  });

  it('клетчатка на экране: неизвестное и частичное не показываем (1.21.1: честнее промолчать, чем «не менее»)', () => {
    const a = render(createElement(FiberLine, { fiber: null }));
    expect(a.container.textContent).toBe('');
    a.unmount();
    const b = render(createElement(FiberLine, { fiber: 5.5, partial: true }));
    expect(b.container.textContent).toBe('');
    b.unmount();
    const c = render(createElement(FiberLine, { fiber: 5.5 }));
    expect(c.container.textContent).toMatch(/5/);
    c.unmount();
  });

  it('реальный дневник: котлеты, котлеты, уха и салат — один тип блюда дважды, клетчатка оценивается диапазоном', () => {
    const diary = [log(UHA, 270, 'lunch'), log(BEEF_PATTIES, 280, 'lunch'), log(POULTRY_PATTIES, 280, 'dinner'), log(GREEK, 300, 'dinner')];
    const idx = productIndex(catalogProducts());
    const s = balanceSnapshot(diary.map(toHistory), TODAY, (id) => idx.get(id));
    expect(Math.round(s.today.kcal)).toBe(1851);
    expect(Math.round(s.today.protein)).toBe(126);
    expect(s.today.dishes.get('patty')).toBe(2);
    expect(s.today.fiberLow).toBeLessThan(s.today.fiberLikely);
    expect(s.today.fiberLikely).toBeLessThan(12); // заметно меньше 25 г
  });

  it('цель по клетчатке повышается постепенно: при обычных ~8 г — около 18 г, а не сразу 30', () => {
    const days = [1, 2, 3, 4].map((k) => `2026-03-0${k + 4}`);
    const diary = days.flatMap((d) => [log(BEEF_PATTIES, 280, 'lunch', d), log(UHA, 270, 'dinner', d)]);
    const idx = productIndex(catalogProducts());
    const s = balanceSnapshot(diary.map(toHistory), TODAY, (id) => idx.get(id));
    const goal = fiberGoalToday(30, s);
    expect(goal).toBeGreaterThanOrEqual(18);
    expect(goal).toBeLessThan(25);
    expect(fiberGoalToday(30, balanceSnapshot([], TODAY, (id) => idx.get(id)))).toBe(25);
  });
});

describe('Подбор: клетчатка и разнообразие на реальном сценарии', () => {
  it('ужин после обеда «уха + котлеты из говядины»: никаких котлет, есть овощи, крупа или бобовые', () => {
    const ctx = ctxWith([log(UHA, 270, 'lunch'), log(BEEF_PATTIES, 280, 'lunch')], 20);
    const { variants } = generateVariants(ctx, { situation: 'dinner' });
    expect(variants.length).toBeGreaterThan(0);
    const idx = productIndex(ctx.products);
    for (const v of variants) {
      const profs = v.items.map((i) => foodProfile(idx.get(i.productId)!));
      expect(profs.some((p) => p.dish === 'patty')).toBe(false);
      expect(profs.some((p) => p.plants.some((g) => g === 'veg' || g === 'legume' || g === 'wholegrain'))).toBe(true);
      expect(v.reasons.join(' ')).not.toMatch(GUILT);
    }
    // 1.21.0: клетчатка считается по дню, а не жёстко в каждом варианте: самостоятельное блюдо может быть скромнее,
    // но в среднем варианты ужина после такого обеда дают заметную клетчатку
    const avg = variants.reduce((s, v) => s + v.fiberEstimate!.likely, 0) / variants.length;
    expect(avg).toBeGreaterThanOrEqual(4);
    expect(Math.min(...variants.map((v) => v.fiberEstimate!.likely))).toBeGreaterThanOrEqual(2.5);
  });

  it('обед с нуля: белок достаточный, но не максимальный; клетчатка заметно выше «белок + белок»', () => {
    const ctx = ctxWith([], 13);
    const mb = mealBudget(ctx.profile, dayBudget(ctx.profile, ctx.diary, ctx.today, 13), 'lunch');
    const { variants } = generateVariants(ctx, { situation: 'lunch' });
    const balanced = variants.find((v) => v.tier === 'balanced') ?? variants[0];
    expect(balanced.protein).toBeGreaterThanOrEqual(mb.protein * 0.8);
    expect(balanced.protein).toBeLessThanOrEqual(mb.protein * 1.8);
    // 1.21.2: лёгкий вариант может быть готовым блюдом целиком (с овощами или крупой внутри) — у него клетчатки меньше
    for (const v of variants) expect(v.fiberEstimate!.likely).toBeGreaterThanOrEqual(v.tier === 'light' && v.items.length === 1 ? 1.5 : 5);
    // Не добираем клетчатку лишней едой: варианты в пределах обычного диапазона калорий, не больше трёх позиций
    for (const v of variants) { expect(v.items.length).toBeLessThanOrEqual(3); expect(v.kcal).toBeLessThanOrEqual(mb.kcal * 1.45); }
  });

  it('белок за день уже хороший: объяснение про овощи и крупы, без давления', () => {
    const ctx = ctxWith([log(BEEF_PATTIES, 280, 'lunch'), log(POULTRY_PATTIES, 280, 'lunch')], 20);
    const { variants } = generateVariants(ctx, { situation: 'dinner' });
    const reasons = variants.flatMap((v) => v.reasons);
    expect(reasons.some((r) => /С белком сегодня уже хорошо|клетчатк/.test(r))).toBe(true);
    expect(reasons.join(' ')).not.toMatch(GUILT);
    expect(reasons.some((r) => /г белка, хорошая часть дневной нормы/.test(r))).toBe(false);
  });

  it('самостоятельный выбор (салат по-гречески) — слабый сигнал вкуса, а не правило', () => {
    const yesterday = '2026-03-09';
    const base = ctxWith([], 13);
    const withSalad = ctxWith([log(GREEK, 300, 'dinner', yesterday)], 13);
    const items = [{ productId: 'av-423993', grams: 150 }, { productId: GREEK, grams: 300 }];
    const input = (ctx: Ctx) => ({ ctx, meal: 'lunch' as const, situation: 'lunch' as const, kcalTarget: 700, proteinTarget: 45, recent: new Map<string, number>(), fridgeIds: fridgeMap([], TODAY), balance: balanceFor(ctx) });
    // Салат вчера: повтор того же продукта штрафуется отдельно (recent), здесь проверяем только сигнал «сам выбрал»
    const a = scoreCombo(items, input(base))!.score;
    const b = scoreCombo(items, input(withSalad))!.score;
    // «Сам выбрал» — только то, что в тот день не предлагали
    expect(balanceFor(withSalad).snap.selfChosen.dishes.get('salad')).toBe(1);
    const shown = { ...withSalad, prefs: { ...emptyPrefs(), shown: { [GREEK]: { d: yesterday, n: 1 } } } };
    expect(balanceFor(shown).snap.selfChosen.dishes.size).toBe(0);
    // Один случай не переворачивает подбор
    expect(Math.abs(b - a)).toBeLessThanOrEqual(5);
  });

  it('выбор человека сохраняется: к котлетам «А с чем сочетать?» добавляет гарнир, котлеты не убирает', () => {
    const ctx = ctxWith([log(BEEF_PATTIES, 280, 'lunch')], 20);
    const r = completeMeal(ctx, [{ productId: POULTRY_PATTIES, grams: 140 }], { meal: 'dinner' });
    expect(r.combos.length).toBeGreaterThan(0);
    for (const c of r.combos) expect(c.items.some((i) => i.productId === POULTRY_PATTIES && i.grams === 140)).toBe(true);
    const idx = productIndex(ctx.products);
    const added = r.combos[0].items.filter((i) => i.productId !== POULTRY_PATTIES).map((i) => foodProfile(idx.get(i.productId)!));
    expect(added.some((p) => p.plants.length > 0)).toBe(true);
  });

  it('рацион на 3 дня: в один день нет двух приёмов с котлетами, каждый день есть цельная крупа или бобовые', () => {
    const ctx = ctxWith([], 7);
    const { plan } = generatePlan(ctx, { startDate: TODAY, days: 3 });
    const idx = productIndex(ctx.products);
    for (const d of plan.days) {
      const profs = d.meals.map((m) => m.items.map((i) => foodProfile(idx.get(i.productId)!)));
      const patties = profs.filter((ps) => ps.some((p) => p.dish === 'patty')).length;
      expect(patties).toBeLessThanOrEqual(1);
      expect(profs.flat().some((p) => p.plants.includes('wholegrain') || p.plants.includes('legume'))).toBe(true);
    }
  });
});

// 1.19.2–1.19.3, Арина: «он берёт язык, и к нему предлагают два огурчика свежих»; «два яйца отварных и два томата — перекус»
describe('Простые свежие овощи штуками', () => {
  it('«А с чем сочетать?» к языку и к котлетам: среди первых вариантов свежие овощи штуками, без лишних калорий', async () => {
    const { portionLabel } = await import('../domain/nutrition');
    for (const id of ['av-467061', 'av-330330', BEEF_PATTIES]) {
      const ctx = testCtx(testData(), 20);
      const r = completeMeal(ctx, [{ productId: id, grams: find(id).packageWeight }], { meal: 'dinner' });
      const fresh = r.combos.slice(0, 3).find((c) => c.items.some((i) => i.productId !== id && simpleFresh(find(i.productId))));
      expect(fresh).toBeTruthy();
      const add = fresh!.items.filter((i) => i.productId !== id);
      expect(add.length).toBe(1);
      expect(find(add[0].productId).role).toBe('veg');
      expect(portionLabel(find(add[0].productId), add[0].grams)).toMatch(/\d+ (огур|помидор|перц|перец|мини)|шт\.|около \d+ помидор/);
      expect(fresh!.reasons.join(' ')).toMatch(/— просто, свежо/);
    }
  });

  it('только мясо без гарнира (курица, котлеты): всегда овощи, и разные — свежие, салат, гарнир; к мясу не салат с тунцом', () => {
    const idx = productIndex(catalogProducts());
    const kinds = new Set<string>();
    for (const day of ['2026-03-10', '2026-03-11', '2026-03-12']) for (const id of ['av-566069', POULTRY_PATTIES, BEEF_PATTIES, 'av-566068']) {
      const ctx = { ...testCtx(testData(), 20), today: day };
      const r = completeMeal(ctx, [{ productId: id, grams: find(id).packageWeight }], { meal: 'dinner' });
      expect(r.combos.length).toBeGreaterThan(0);
      for (const c of r.combos.slice(0, 3)) {
        const add = c.items.filter((i) => i.productId !== id).map((i) => idx.get(i.productId)!);
        expect(add.every((p) => foodProfile(p).plants.length > 0)).toBe(true);
        expect(add.some((p) => p.role === 'salad')).toBe(false);
      }
      const first = r.combos[0].items.filter((i) => i.productId !== id).map((i) => idx.get(i.productId)!)[0];
      kinds.add(first.store === 'generic' ? 'fresh' : first.category === 'Салаты' ? 'salad' : 'side');
    }
    expect(kinds.size).toBeGreaterThanOrEqual(2);
  });

  it('калорий уже хватает (котлеты 280 г): не «ничего не нужно», а только овощи по желанию, без гарнира', () => {
    const ctx = testCtx(testData(), 20);
    const r = completeMeal(ctx, [{ productId: 'av-566068', grams: 280 }], { meal: 'dinner' });
    expect(r.combos.length).toBeGreaterThan(0);
    expect(r.note).toMatch(/подойдут овощи/);
    for (const c of r.combos) expect(c.items.filter((i) => i.productId !== 'av-566068').every((i) => find(i.productId).role === 'veg')).toBe(true);
  });

  it('варёные яйца на перекус: дополняют свежими овощами, а не сладким и не молочным', () => {
    const ctx = testCtx(testData(), 17);
    const r = completeMeal(ctx, [{ productId: 'gen-egg', grams: 100 }], { meal: 'snack' });
    const added = r.combos.slice(0, 3).flatMap((c) => c.items.filter((i) => i.productId !== 'gen-egg').map((i) => find(i.productId)));
    expect(added.length).toBeGreaterThan(0);
    for (const p of added) expect(p.role).toBe('veg');
  });

  it('на перекус овощи только к солёному белковому продукту и только простые (не орехи + огурец, не винегрет)', () => {
    const ctx = testCtx(testData(), 17);
    const idx = productIndex(ctx.products);
    const { variants } = generateVariants(ctx, { situation: 'snack' });
    for (const v of variants) {
      const ps = v.items.map((i) => idx.get(i.productId)!);
      if (!ps.some((p) => p.role === 'veg')) continue;
      expect(ps.filter((p) => p.role === 'veg').every((p) => /^(Огурц|Помидор|Томаты|Перец)/.test(p.name))).toBe(true);
      expect(ps.some((p) => (p.per100.protein ?? 0) >= 7 && p.role !== 'veg')).toBe(true);
    }
  });
});
