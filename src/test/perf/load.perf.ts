// Нагрузочная проверка: каталоги 500 / 1000 / 5000 товаров и год истории питания.
// Запуск вручную: npx vitest run src/test/perf --reporter=verbose (в обычный прогон не входит).
import { describe, expect, it } from 'vitest';
import { catalogProducts } from '../../data/catalog';
import { makeBackup, parseBackup } from '../../domain/backup';
import { addDays } from '../../domain/dates';
import { dayBudget } from '../../domain/day';
import { weekSummary } from '../../domain/progress';
import { searchProducts } from '../../domain/search';
import type { DiaryEntry, Product } from '../../domain/types';
import { generateVariants } from '../../recommend/engine';
import { generatePlan } from '../../recommend/planner';
import { testData, TODAY } from '../fixtures';

function bigCatalog(n: number): Product[] {
  const base = catalogProducts();
  const out: Product[] = [];
  for (let i = 0; out.length < n; i++) {
    const p = base[i % base.length];
    out.push({ ...p, id: `${p.id}-x${i}`, name: `${p.name} ${i}`, per100: { ...p.per100, kcal: (p.per100.kcal ?? 100) * (0.9 + (i % 7) / 30) } });
  }
  return out;
}
function yearDiary(products: Product[]): DiaryEntry[] {
  const out: DiaryEntry[] = [];
  for (let d = 0; d < 365; d++) {
    const date = addDays(TODAY, -d);
    for (const meal of ['breakfast', 'lunch', 'snack', 'dinner'] as const) {
      const p = products[(d * 4 + meal.length) % products.length];
      out.push({ id: `${d}-${meal}`, date, time: '12:00', meal, productId: p.id, name: p.name, grams: 200, nutrients: { kcal: 400, protein: 25, fat: 15, carbs: 40, fiber: null }, approximate: false, source: 'catalog' });
    }
  }
  return out;
}
const ms = (f: () => void) => { const t = performance.now(); f(); return Math.round(performance.now() - t); };

describe('Нагрузка', () => {
  for (const n of [500, 1000, 5000]) {
    it(`каталог ${n} товаров + год истории`, () => {
      const products = bigCatalog(n);
      const d = testData({ diary: yearDiary(products) });
      const ctx = { products, profile: d.profile!, prefs: d.prefs, diary: d.diary, fridge: d.fridge, today: TODAY, hour: 13 };
      const r = {
        search: ms(() => { for (const q of ['сырник', 'курица', 'йогурт греческий', 'лазанья', 'чипсы']) searchProducts(products, q); }),
        variants: ms(() => generateVariants(ctx, { situation: 'lunch' })),
        plan7: ms(() => generatePlan(ctx, { startDate: TODAY, days: 7 })),
        budget: ms(() => dayBudget(d.profile!, d.diary, TODAY, 13)),
        week: ms(() => weekSummary(d.profile!, d.diary, TODAY)),
        backup: ms(() => { const t = JSON.stringify(makeBackup(d)); expect(parseBackup(t).ok).toBe(true); }),
        backupKB: Math.round(JSON.stringify(makeBackup(d)).length / 1024),
      };
      console.log(`PERF ${n}:`, JSON.stringify(r));
    }, 120000);
  }
});
