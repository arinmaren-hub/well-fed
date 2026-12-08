// Второй этап аудита: тесты на поведение, найденное при проверке.
import { describe, expect, it } from 'vitest';
import { goalReview } from '../domain/progress';
import { addDays } from '../domain/dates';
import { testProfile, TODAY } from './fixtures';
import type { WeightEntry } from '../domain/types';

const series = (pts: [number, number][]): WeightEntry[] => pts.map(([dayAgo, kg], i) => ({ id: 'w' + i, date: addDays(TODAY, -dayAgo), kg }));

describe('Пересмотр целей питания', () => {
  const p = testProfile({ startWeight: 100, currentWeight: 94, calorieTarget: 2100 });
  it('после снижения на 5 кг предлагает пересмотр, но не меняет калорийность сам', () => {
    const w = series([[60, 100], [40, 98], [20, 96], [6, 94.8], [3, 94.6], [0, 94.4]]);
    const r = goalReview(p, w, { theme: 'system', onboarded: true, targetsReview: { date: addDays(TODAY, -60), weight: 100 } }, TODAY);
    expect(r?.reason).toBe('kg5');
    expect(p.calorieTarget).toBe(2100);
    expect(r!.suggested.calorieTarget).toBeLessThan(2400);
  });
  it('не предлагает, пока не набралось 5 кг', () => {
    const w = series([[30, 100], [20, 99], [10, 98], [0, 97]]);
    expect(goalReview(p, w, { theme: 'system', onboarded: true, targetsReview: { date: addDays(TODAY, -30), weight: 100 } }, TODAY)).toBeNull();
  });
  it('после «Оставить как есть» база сдвигается и повторно не спрашивает', () => {
    const w = series([[60, 100], [20, 96], [3, 94.6], [0, 94.4]]);
    expect(goalReview(p, w, { theme: 'system', onboarded: true, targetsReview: { date: TODAY, weight: 94.5 } }, TODAY)).toBeNull();
  });
  it('плато 3+ недели', () => {
    const w = series([[24, 95.1], [18, 95.0], [12, 95.2], [6, 95.0], [0, 95.1]]);
    expect(goalReview(p, w, { theme: 'system', onboarded: true, targetsReview: { date: addDays(TODAY, -40), weight: 97 } }, TODAY)?.reason).toBe('plateau');
  });
  it('слишком быстрое снижение 3+ недели', () => {
    const w = series([[24, 100], [18, 99], [12, 98], [6, 97.4], [0, 96.5]]);
    expect(goalReview(p, w, { theme: 'system', onboarded: true, targetsReview: { date: addDays(TODAY, -40), weight: 100.5 } }, TODAY)?.reason).toBe('fast');
  });
  it('в режиме поддержания молчит при малых колебаниях', () => {
    const w = series([[60, 100], [0, 99]]);
    expect(goalReview({ ...p, mode: 'maintain' }, w, { theme: 'system', onboarded: true }, TODAY)).toBeNull();
  });
  it('в режиме поддержания заметное снижение веса не остаётся без внимания (аудит R12)', () => {
    const w = series([[60, 100], [0, 90]]);
    const r = goalReview({ ...p, mode: 'maintain' }, w, { theme: 'system', onboarded: true }, TODAY);
    expect(r?.reason).toBe('maintainDrop');
    expect(r!.suggested.calorieTarget).toBeGreaterThanOrEqual(p.calorieTarget - 1);
  });
});

import { generateVariants } from '../recommend/engine';
import { generatePlan, planDayTotals } from '../recommend/planner';
import { mealBudget, dayBudget } from '../domain/day';
import { testCtx, testData } from './fixtures';
import type { DiaryEntry } from '../domain/types';

const eaten = (kcal: number): DiaryEntry => ({ id: 'e' + kcal, date: TODAY, time: '12:00', meal: 'lunch', productId: null, name: 'Обед', grams: null, nutrients: { kcal, protein: 60, fat: null, carbs: null, fiber: null }, approximate: true, source: 'estimate' });

describe('Норма достигнута или превышена: голодному всё равно предлагаем еду', () => {
  for (const kcal of [2000, 2600, 3500]) {
    for (const [hour, situation] of [[19, 'dinner'], [21, 'hungry'], [16, 'snack'], [23, 'hungry']] as const) {
      it(`съедено ${kcal} из 2000, ${hour}:00, «${situation}»`, () => {
        const d = testData({ diary: [eaten(kcal)] });
        const r = generateVariants(testCtx(d, hour), { situation });
        expect(r.variants.length).toBeGreaterThan(0);
        const minKcal = situation === 'snack' ? 80 : 250;
        expect(Math.max(...r.variants.map((v) => v.kcal))).toBeGreaterThanOrEqual(minKcal);
        expect(Math.max(...r.variants.map((v) => v.protein))).toBeGreaterThanOrEqual(situation === 'snack' ? 8 : 20);
        expect(r.note ?? '').not.toMatch(/не ешь|пропусти|откажись/i);
      });
    }
  }
  it('бюджет приёма пищи не опускается ниже 65 % обычной порции', () => {
    const p = testProfile();
    const b = dayBudget(p, [eaten(4000)], TODAY, 19);
    expect(mealBudget(p, b, 'dinner').kcal).toBeGreaterThanOrEqual(Math.round(2000 * 0.3 / 1.0 * 0.65) - 1);
  });
});

describe('Достаточность рационов', () => {
  const profiles = [
    testProfile(),
    testProfile({ sex: 'female', calorieTarget: 1400, proteinMin: 90, proteinMax: 110 }),
    testProfile({ calorieTarget: 3200, proteinMin: 180, proteinMax: 200, mealsPerDay: 2, snacks: false }),
    testProfile({ allergies: ['молоко'] }),
  ];
  for (const [i, prof] of profiles.entries()) {
    it(`профиль №${i + 1}: каждый день 85–108 % калорий и белок от 85 % нормы (или явное предупреждение)`, () => {
      const ctx = testCtx(testData({ profile: prof }));
      const { plan, problems } = generatePlan(ctx, { startDate: TODAY, days: 7 });
      for (const day of plan.days) {
        const t = planDayTotals(ctx, day);
        const ok = t.kcal >= prof.calorieTarget * 0.85 && t.kcal <= prof.calorieTarget * 1.1 && t.protein >= prof.proteinMin * 0.85;
        if (!ok) expect(problems.some((p) => p.startsWith(day.date)), `${day.date}: ${Math.round(t.kcal)} ккал, ${Math.round(t.protein)} г`).toBe(true);
      }
    });
  }
});

import { allergyVerdict } from '../domain/allergens';
import { catalogProducts } from '../data/catalog';
import { venueAllergyNote } from '../recommend/venueCombo';

describe('Аллергены: неизвестный состав не выдаётся за безопасный', () => {
  const byName = (re: RegExp) => catalogProducts().find((p) => re.test(p.name))!;
  it('ключевые слова ловят типичные скрытые аллергены', () => {
    const cases: [RegExp, string][] = [[/Бейгл/, 'глютен'], [/Круассан/, 'глютен'], [/Фарфалле/, 'молоко'], [/Спагетти с чернилами/, 'моллюски'], [/Паэлья/, 'моллюски'], [/оливье/i, 'яйцо'], [/Капучино/, 'молоко'], [/Наггетсы/, 'глютен']];
    for (const [re, a] of cases) {
      const p = byName(re);
      if (!p) continue;
      expect(['contains', 'likely'], `${p.name} → ${a}`).toContain(allergyVerdict(p, [a]).verdict);
    }
  });
  it('без подтверждённого состава — «safe-unknown», а в подборе явное предупреждение с названием аллергии', () => {
    const ctx = testCtx(testData({ profile: testProfile({ allergies: ['арахис'] }) }));
    const r = generateVariants(ctx, { situation: 'lunch' });
    expect(r.variants.length).toBeGreaterThan(0);
    for (const v of r.variants) {
      const unknown = v.items.some((i) => !ctx.products.find((p) => p.id === i.productId)!.allergensKnown);
      if (unknown) expect(v.warnings[0]).toMatch(/арахис.*безопасность не гарантирована/);
    }
  });
  it('блюдо заведения никогда не помечается безопасным при аллергии', () => {
    expect(venueAllergyNote('Американо', 'Горячие напитки', ['молоко'])).toMatch(/не гарантирована/);
    expect(venueAllergyNote('Капучино', 'Горячие напитки', ['молоко'])).toMatch(/не подходит/i);
    expect(venueAllergyNote('Американо', 'Горячие напитки', [])).toBeNull();
  });
});
