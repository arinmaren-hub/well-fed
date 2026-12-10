// Клетчатка и разнообразие (1.19.0): сравнение рекомендаций до и после на одном и том же сценарии.
// Запуск: SIM=1 TZ=Europe/Moscow OUT=docs/fiber/after npx vitest run audit/fiber
// Тот же файл (вместе с src/domain/foodGroups.ts и src/data/fiberReference.ts) копируется в дерево 1.18.2 для замера «до».
// Оценка клетчатки — диапазон: «точно известно» (справочник), «нижняя граница» и «вероятное» по группам продуктов.
import { mkdirSync, writeFileSync } from 'node:fs';
import { it } from 'vitest';
import { catalogProducts } from '../../src/data/catalog';
import { chosen, emptyPrefs, markShown } from '../../src/domain/prefs';
import { nutrientsFor } from '../../src/domain/nutrition';
import { fiberFor, fiberLikely, foodProfile } from '../../src/domain/foodGroups';
import type { DiaryEntry, MealType, Preferences, Product } from '../../src/domain/types';
import { generateVariants, type Ctx, type Variant } from '../../src/recommend/engine';
import { PERSONAS } from '../intel-02/personas';

const OUT = process.env.OUT ?? 'docs/fiber/after';
const products = catalogProducts();
const byId = new Map(products.map((p) => [p.id, p]));
const P01 = PERSONAS.find((p) => p.id.startsWith('P01'))!;

let uidN = 0;
function entry(p: Product, grams: number, date: string, meal: MealType, time: string): DiaryEntry {
  return { id: `e${uidN++}`, date, time, meal, productId: p.id, name: p.name, grams, nutrients: nutrientsFor(p, grams), approximate: false, source: 'catalog' };
}

function describe(v: Variant) {
  let known = 0, unknownParts = 0, low = 0, likely = 0, high = 0, produce = 0;
  const plants = new Set<string>(); const dishes: string[] = []; const sources = new Set<string>();
  for (const i of v.items) {
    const p = byId.get(i.productId)!;
    const f = fiberFor(p, i.grams);
    if (f.value != null) known += f.value; else unknownParts++;
    low += f.low; high += f.high; likely += fiberLikely(f.low, f.high);
    const prof = foodProfile(p);
    produce += i.grams * prof.produceShare;
    prof.plants.forEach((x) => plants.add(x));
    if (prof.dish) dishes.push(prof.dish);
    prof.protein.forEach((s) => sources.add(s));
  }
  return {
    title: v.items.map((i) => `${byId.get(i.productId)!.name.split(',')[0]} ${i.grams} г`).join(' + '),
    tier: v.tier, kcal: Math.round(v.kcal), protein: Math.round(v.protein),
    fiber: { knownPart: round1(known), unknownParts, low: round1(low), likely: round1(likely), high: round1(high) },
    produceG: Math.round(produce), plants: [...plants], dishes, sources: [...sources], items: v.items.length, reasons: v.reasons,
  };
}
const round1 = (x: number) => Math.round(x * 10) / 10;

function ctxFor(diary: DiaryEntry[], prefs: Preferences, today: string, hour: number): Ctx {
  return { products, profile: P01.profile, prefs, diary, fridge: [], today, hour };
}

it('fiber regression: real diary', () => {
  mkdirSync(OUT, { recursive: true });
  const today = '2026-12-09';
  const p = (id: string) => byId.get(id)!;
  // Реальный дневник: уха «Финская» 252 ккал, котлеты из говядины 562 ккал / 47 г белка, котлеты из птицы 654 ккал / 55 г, салат по-гречески 383 ккал (выбран самим человеком)
  const lunch = [entry(p('av-443768'), 270, today, 'lunch', '15:10'), entry(p('av-304562'), 280, today, 'lunch', '15:10')];
  const dinner = [entry(p('av-566069'), 280, today, 'dinner', '21:40'), entry(p('av-354806'), 300, today, 'dinner', '21:40')];
  const scenarios: Record<string, unknown> = {};
  const run = (name: string, diary: DiaryEntry[], hour: number, situation: 'lunch' | 'dinner' | 'breakfast' | 'snack') => {
    const r = generateVariants(ctxFor(diary, emptyPrefs(), today, hour), { situation });
    scenarios[name] = { variants: r.variants.map(describe), note: r.note };
  };
  run('A. Обед, день с нуля (13:30)', [], 13, 'lunch');
  run('B. Ужин после обеда «уха + котлеты из говядины» (20:00)', lunch, 20, 'dinner');
  run('C. Ужин после обеда «котлеты из говядины» без ухи (20:00)', [lunch[1]], 20, 'dinner');
  run('D. Обед на следующий день после всего дня (13:30)', [...lunch, ...dinner].map((e) => ({ ...e, date: '2026-12-08' })), 13, 'lunch');
  const dayTotals = [...lunch, ...dinner].reduce((s, e) => { const pr = byId.get(e.productId!)!; const f = fiberFor(pr, e.grams!); return { kcal: s.kcal + e.nutrients.kcal, protein: s.protein + e.nutrients.protein, low: s.low + f.low, likely: s.likely + fiberLikely(f.low, f.high), high: s.high + f.high, produce: s.produce + e.grams! * foodProfile(pr).produceShare }; }, { kcal: 0, protein: 0, low: 0, likely: 0, high: 0, produce: 0 });
  writeFileSync(`${OUT}/regression.json`, JSON.stringify({ observedDay: { ...dayTotals, low: round1(dayTotals.low), likely: round1(dayTotals.likely), high: round1(dayTotals.high), produce: Math.round(dayTotals.produce) }, scenarios }, null, 1));
}, 600_000);

it('fiber longitudinal: P01, 21 days, accepts a suggested variant', () => {
  mkdirSync(OUT, { recursive: true });
  const days: unknown[] = [];
  for (const seed of [1, 2]) {
    let diary: DiaryEntry[] = [];
    let prefs = emptyPrefs();
    const start = new Date('2026-12-14T12:00:00Z');
    for (let d = 0; d < 21; d++) {
      const date = new Date(start.getTime() + d * 86400e3).toISOString().slice(0, 10);
      const meals: { meal: MealType; hour: number }[] = [];
      if ((d + seed) % 2 === 0) meals.push({ meal: 'breakfast', hour: 11 });
      meals.push({ meal: 'lunch', hour: 15 }, { meal: 'dinner', hour: 21 });
      const eaten: ReturnType<typeof describe>[] = [];
      for (const [k, m] of meals.entries()) {
        const r = generateVariants(ctxFor(diary, prefs, date, m.hour), { situation: m.meal });
        if (!r.variants.length) continue;
        prefs = markShown(prefs, r.variants.flatMap((v) => v.items.map((i) => i.productId)), date);
        // Человек выбирает разные уровни в разные дни (не всегда первый вариант)
        const pick = r.variants[(d * 7 + k * 3 + seed) % r.variants.length];
        for (const i of pick.items) diary = [...diary, entry(byId.get(i.productId)!, i.grams, date, m.meal, `${m.hour}:00`)];
        prefs = chosen(prefs, pick.items.map((i) => i.productId), date);
        eaten.push(describe(pick));
      }
      days.push({ seed, day: d, date, meals: eaten });
    }
  }
  writeFileSync(`${OUT}/longitudinal.json`, JSON.stringify(days, null, 1));
}, 600_000);
