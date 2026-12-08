// Доработки после аудита 02: затухание предпочтений, повторы, ложные тревоги о весе, белок плана, корзина + дом.
import { describe, expect, it } from 'vitest';
import { addDays } from '../domain/dates';
import { bump, chosen, prefScore, PREF_HALF_LIFE_DAYS } from '../domain/prefs';
import { goalReview } from '../domain/progress';
import type { FridgeItem, Preferences, Product, WeightEntry } from '../domain/types';
import { catalogProducts } from '../data/catalog';
import { analyzeCart } from '../recommend/cart';
import { generatePlan, planDayTotals } from '../recommend/planner';
import { transaction } from '../app/transaction';
import { testCtx, testData, testProfile, TODAY } from './fixtures';

describe('Затухание предпочтений', () => {
  it('оценка без подтверждений через месяц весит вдвое меньше', () => {
    const p = chosen(chosen({ scores: {}, favorites: [], disliked: [], hotPreference: 0 }, ['a'], TODAY), ['a'], TODAY);
    expect(prefScore(p, 'a', TODAY)).toBe(2);
    expect(prefScore(p, 'a', addDays(TODAY, PREF_HALF_LIFE_DAYS))).toBeCloseTo(1, 5);
  });
  it('новое наблюдение добавляется к «состаренной» оценке, а не к старой', () => {
    let p: Preferences = { scores: { a: 8 }, scoreAt: { a: TODAY }, favorites: [], disliked: [], hotPreference: 0 };
    p = bump(p, ['a'], 1, addDays(TODAY, 60));
    expect(p.scores.a).toBeCloseTo(3, 1); // 8 × ¼ + 1
  });
  it('старые данные без даты не меняются (совместимость)', () => {
    expect(prefScore({ scores: { a: 5 }, favorites: [], disliked: [], hotPreference: 0 }, 'a', TODAY)).toBe(5);
  });
  it('отмена действия возвращает и оценку, и дату', () => {
    const d = testData();
    const next = { ...d, prefs: chosen(d.prefs, ['x'], TODAY) };
    const tx = transaction(d, next, 't1');
    const back = tx.undo(tx.next);
    expect(back.prefs.scores.x).toBeUndefined();
    expect(back.prefs.scoreAt?.x).toBeUndefined();
  });
});

describe('Сигнал «вес снижается слишком быстро»', () => {
  const p = testProfile({ startWeight: 100, currentWeight: 97, calorieTarget: 2100 });
  const series = (pts: [number, number][]): WeightEntry[] => pts.map(([dayAgo, kg], i) => ({ id: 'w' + i, date: addDays(TODAY, -dayAgo), kg }));
  const st = { theme: 'system' as const, onboarded: true, targetsReview: { date: addDays(TODAY, -40), weight: 100.5 } };
  it('одно низкое взвешивание после ровного периода не вызывает тревогу', () => {
    const w = series([[27, 99.6], [24, 99.5], [20, 99.6], [17, 99.4], [13, 99.5], [10, 99.4], [6, 99.3], [3, 99.4], [0, 96.0]]);
    expect(goalReview(p, w, st, TODAY)?.reason).not.toBe('fast');
  });
  it('устойчивое быстрое снижение по-прежнему замечается', () => {
    const w = series([[24, 100], [18, 99], [12, 98], [6, 97.4], [0, 96.5]]);
    expect(goalReview(p, w, st, TODAY)?.reason).toBe('fast');
  });
});

describe('Белок плана при посте', () => {
  it('план поста с рыбой: белок дня не ниже 85 % нормы', () => {
    const profile = testProfile({ diet: ['пост, рыба можно'], proteinMin: 110, proteinMax: 140 });
    const ctx = testCtx(testData({ profile }), 7);
    const { plan } = generatePlan(ctx, { startDate: TODAY, days: 3 });
    for (const d of plan.days) {
      const t = planDayTotals(ctx, d);
      expect(t.protein, d.date).toBeGreaterThanOrEqual(profile.proteinMin * 0.85);
    }
  });
});

describe('Корзина + запасы дома', () => {
  const shop = () => catalogProducts().filter((p) => !p.venue && p.store === 'azbuka');
  const fridgeOf = (p: Product): FridgeItem => ({ id: 'f-' + p.id, productId: p.id, name: p.name, packageWeight: p.packageWeight, remainingGrams: p.packageWeight, purchasedAt: TODAY, expiresAt: addDays(TODAY, 2), opened: false });
  it('котлеты в корзине, гарнир дома — докупить гарнир не предлагается', () => {
    const main = shop().find((p) => /^Котлеты из говядины паровые/.test(p.name))!;
    const side = shop().find((p) => /^Пюре картофельное «Уже готово»/.test(p.name))!;
    const ctx = testCtx(testData({ fridge: [fridgeOf(side)] }), 13);
    const a = analyzeCart(ctx, [{ key: 'k', productId: main.id, grams: 140 }], 'meal', 'lunch');
    expect(a.suggestions.some((s) => s.kind === 'side')).toBe(false);
    expect(a.suggestions.some((s) => s.kind === 'info' && /Дома есть/.test(s.title))).toBe(true);
  });
});
