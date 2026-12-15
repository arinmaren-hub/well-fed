// Pre-Beta Remediation, этап 4: план на неделю — повтор блюд и размер упаковок (без произвольного лимита на число товаров).
import { describe, expect, it } from 'vitest';
import { generatePlan, planMealProtein, shoppingList } from '../recommend/planner';
import { generateVariants, productIndex } from '../recommend/engine';
import { isRawStarter } from '../recommend/courses';
import { testCtx, testData, testProfile, TODAY } from './fixtures';

const DISH = new Set(['main', 'meal', 'soup', 'breakfast', 'sandwich', 'salad']);

describe('План на 7 дней', () => {
  const ctx = testCtx(testData(), 9);
  const { plan } = generatePlan(ctx, { startDate: TODAY, days: 7 });
  const idx = productIndex(ctx.products);
  it('блюдо не чаще 2 раз за любые 3 дня подряд (не 4 порции студня за 3 дня)', () => {
    const days = new Map<string, number[]>();
    plan.days.forEach((d, k) => d.meals.forEach((m) => m.items.forEach((i) => { if (DISH.has(idx.get(i.productId)?.role ?? '')) days.set(i.productId, [...(days.get(i.productId) ?? []), k]); })));
    const bad: string[] = [];
    for (const [id, ks] of days) for (const k of ks) if (ks.filter((x) => x >= k && x <= k + 2).length > 2) bad.push(idx.get(id)!.name);
    expect([...new Set(bad)]).toEqual([]);
  });
  it('не-овощной продукт (творог, йогурт, перекус) — не больше 4 раз за неделю', () => {
    const n = new Map<string, number>();
    plan.days.forEach((d) => d.meals.forEach((m) => m.items.forEach((i) => { if (!['side', 'veg', 'fruit'].includes(idx.get(i.productId)?.role ?? '')) n.set(i.productId, (n.get(i.productId) ?? 0) + 1); })));
    expect([...n].filter(([, c]) => c > 4).map(([id, c]) => `${idx.get(id)!.name} ×${c}`)).toEqual([]);
  });
  it('корзина: каждая покупка используется в среднем не меньше чем в 1,3 приёма (повторное использование, без лимита на число товаров)', () => {
    const lines = shoppingList(ctx.products, plan, ctx.fridge, TODAY);
    const uses = plan.days.flatMap((d) => d.meals.flatMap((m) => m.items.map((i) => i.productId))).filter((id) => lines.some((l) => l.productId === id));
    const ratio = uses.length / Math.max(1, lines.length);
    console.log(`plan7: ${lines.length} lines, ${uses.length} uses, ratio ${ratio.toFixed(2)}`);
    expect(ratio).toBeGreaterThanOrEqual(1.3);
  });
}, 180_000);

describe('Перекус в плане — по правилам подсказок на день (75 из 899 перекусов плана с тартаром в 1.48.0)', () => {
  it('белок перекуса — обычная доля нижней границы белка и не больше 40 % калорий, а не весь недобор дня', () => {
    const prof = testProfile({ proteinMin: 170, proteinMax: 200, calorieTarget: 2800, snacks: true });
    expect(planMealProtein(prof, 'snack', 60, 400)).toBeLessThanOrEqual(25);
    expect(planMealProtein(prof, 'snack', 60, 150)).toBeLessThanOrEqual(15);
    expect(planMealProtein(prof, 'snack', 5, 200)).toBe(8);
  });
  it('7 дней при высокой цели по белку: тартар на перекус не чаще одного раза', () => {
    const d = testData();
    const ctx = testCtx({ ...d, profile: { ...d.profile!, proteinMin: 170, proteinMax: 200, calorieTarget: 2800, snacks: true } }, 9);
    const idx = productIndex(ctx.products);
    const { plan } = generatePlan(ctx, { startDate: TODAY, days: 7 });
    const snacks = plan.days.flatMap((x) => x.meals.filter((m) => m.meal === 'snack'));
    expect(snacks.filter((m) => m.items.some((i) => /тартар|карпаччо|севиче/i.test(idx.get(i.productId)?.name ?? ''))).length).toBeLessThanOrEqual(1);
  });
}, 180_000);

describe('Сырая закуска к столу на перекус — одно контекстное правило для подсказок и плана', () => {
  it('подсказка на перекус: тартар, карпаччо, севиче не первым вариантом, если их нет дома', () => {
    for (const proteinMin of [90, 145, 170]) {
      const d = testData();
      const ctx = testCtx({ ...d, profile: { ...d.profile!, proteinMin, proteinMax: proteinMin + 30, snacks: true } }, 16);
      const idx = productIndex(ctx.products);
      const { variants } = generateVariants(ctx, { situation: 'snack', meal: 'snack' });
      expect(variants[0]?.items.some((i) => isRawStarter(idx.get(i.productId)!))).toBeFalsy();
    }
  });
});
