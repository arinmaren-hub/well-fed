// Pre-Beta Remediation, этап 4: план на неделю — повтор блюд и размер упаковок (без произвольного лимита на число товаров).
import { describe, expect, it } from 'vitest';
import { generatePlan, shoppingList } from '../recommend/planner';
import { productIndex } from '../recommend/engine';
import { testCtx, testData, TODAY } from './fixtures';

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
