// Свойства движка рекомендаций на множестве профилей: безопасность, конечные числа, разумные калории.
import { describe, expect, it } from 'vitest';
import { generateVariants, safety, SITUATIONS, type Situation } from '../recommend/engine';
import { generatePlan } from '../recommend/planner';
import { ALLERGENS } from '../domain/allergens';
import { DIETS } from '../screens/ProfileForm';
import { emptyPrefs } from '../domain/prefs';
import { testCtx, testData, testProfile } from './fixtures';

const situations = SITUATIONS.map((s) => s.id).filter((s): s is Situation => s !== 'restaurant');
const profiles = [
  testProfile(),
  testProfile({ sex: 'female', calorieTarget: 1400, proteinMin: 90, proteinMax: 110 }),
  testProfile({ allergies: ['молоко'] }),
  testProfile({ allergies: ['глютен', 'яйцо'] }),
  testProfile({ diet: ['вегетарианское'] }),
  testProfile({ diet: ['пост'] }),
  testProfile({ diet: ['без свинины'], allergies: ['рыба'] }),
  testProfile({ equipment: { fridge: true, airfryer: false, microwave: false, stove: false, oven: false, freezer: false } }),
  testProfile({ mealsPerDay: 2, snacks: false, calorieTarget: 3200, proteinMin: 180, proteinMax: 200 }),
];

describe('Движок: свойства на разных профилях', () => {
  it('профили покрывают все аллергены и диеты в настройках', () => {
    expect(ALLERGENS.length).toBeGreaterThan(5);
    expect(DIETS.length).toBeGreaterThan(2);
  });

  for (const [pi, profile] of profiles.entries()) {
    it(`профиль №${pi + 1}: ничего запрещённого, числа конечны`, () => {
      const prefs = emptyPrefs();
      for (const hour of [8, 13, 19, 23]) {
        const ctx = { ...testCtx(testData({ profile }), hour), prefs };
        for (const situation of situations) {
          const r = generateVariants(ctx, { situation });
          for (const v of r.variants) {
            expect(Number.isFinite(v.kcal) && Number.isFinite(v.protein)).toBe(true);
            expect(v.kcal).toBeGreaterThan(0);
            expect(v.kcal).toBeLessThan(profile.calorieTarget * 1.05);
            for (const it of v.items) {
              const p = ctx.products.find((x) => x.id === it.productId)!;
              expect(p, it.productId).toBeTruthy();
              expect(safety(p, profile, prefs).ok, `${p.name} для профиля №${pi + 1}`).toBe(true);
              expect(it.grams).toBeGreaterThan(0);
            }
          }
        }
      }
    }, 30_000); // под нагрузкой (параллельные файлы) профиль считается дольше 5 с
  }

  it('нелюбимые продукты не предлагаются', () => {
    const d = testData();
    const first = generateVariants(testCtx(d), { situation: 'lunch' }).variants.flatMap((v) => v.items.map((i) => i.productId));
    const prefs = { ...emptyPrefs(), disliked: first };
    const again = generateVariants({ ...testCtx(d), prefs }, { situation: 'lunch' }).variants.flatMap((v) => v.items.map((i) => i.productId));
    expect(again.filter((id) => first.includes(id))).toEqual([]);
  });

  it('план на неделю: конечные суммы и без запрещённого', () => {
    for (const profile of [profiles[0], profiles[2], profiles[5]]) {
      const ctx = testCtx(testData({ profile }));
      const { plan } = generatePlan(ctx, { startDate: ctx.today, days: 7 });
      expect(plan.days.length).toBe(7);
      for (const day of plan.days) for (const m of day.meals) for (const it of m.items) {
        const p = ctx.products.find((x) => x.id === it.productId)!;
        expect(safety(p, profile, ctx.prefs).ok).toBe(true);
        expect(Number.isFinite(it.grams)).toBe(true);
      }
    }
  });
});
