// Представленность каталога и общее качество рациона (1.19.5).
// Реалистичный цикл: P01–P04, 14 дней, завтрак/обед/ужин/перекус; показанное помечается (prefs.shown),
// выбранный вариант записывается в дневник. Работает и на дереве 1.18.2 (туда копируются foodGroups.ts и fiberReference.ts).
// SIM=1 TZ=Europe/Moscow OUT=docs/fiber/after npx vitest run audit/fiber/representation
import { mkdirSync, writeFileSync } from 'node:fs';
import { it } from 'vitest';
import { catalogProducts } from '../../src/data/catalog';
import { chosen, emptyPrefs, markShown } from '../../src/domain/prefs';
import { nutrientsFor } from '../../src/domain/nutrition';
import { fiberFor, fiberLikely, foodProfile } from '../../src/domain/foodGroups';
import type { DiaryEntry, MealType, Product } from '../../src/domain/types';
import { generateVariants } from '../../src/recommend/engine';
import { PERSONAS } from '../intel-02/personas';

const OUT = process.env.OUT ?? 'docs/fiber/after';
// Качественные признаки по названию (в каталоге нет насыщенных жиров и натрия — числа не выдумываем)
const PROCESSED = /колбас|сосис|сардел|бекон|ветчин|салями|копч[её]н|вял[её]н|карбонад|буженин|пастром|хамон|прошутто|грудинк/i;
const SALTY = /сол[её]н|малосол|маринов|сельд|икра|чипс|крекер|сухарик|соевом соусе/i;
const CREAMY = /сливочн|сырн[аы]|майонез|в кляре|фри\b|жарен|наггетс|бургер|карбонара|четыре сыра|фондю/i;

let uid = 0;
it('representation & quality', () => {
  mkdirSync(OUT, { recursive: true });
  const products = catalogProducts();
  const byId = new Map(products.map((p) => [p.id, p]));
  const shownProd: Record<string, number> = {}; const pickedProd: Record<string, number> = {}; const menus: string[] = [];
  const shownCat: Record<string, number> = {}; const pickedCat: Record<string, number> = {};
  const distinct: Record<string, Set<string>> = {}; const pickedDistinct = new Set<string>();
  const days: { kcal: number; protein: number; fiber: number; produce: number; fatKcalShare: number; processed: number; salty: number; creamy: number; refined: number; whole: number; legume: number; plants: number }[] = [];
  let variants = 0, threeItem = 0;
  const personas = PERSONAS.filter((p) => /^P0[1-4]/.test(p.id));
  for (const persona of personas) {
    let diary: DiaryEntry[] = []; let prefs = emptyPrefs();
    for (let d = 0; d < 14; d++) {
      const today = `2026-12-${String(10 + d).padStart(2, '0')}`;
      const day = { kcal: 0, protein: 0, fiber: 0, produce: 0, fat: 0, processed: 0, salty: 0, creamy: 0, refined: 0, whole: 0, legume: 0, plants: new Set<string>() };
      for (const [k, [s, h]] of ([['breakfast', 10], ['lunch', 14], ['snack', 17], ['dinner', 20]] as [MealType, number][]).entries()) {
        const ctx = { products, profile: persona.profile, prefs, diary, fridge: [], today, hour: h };
        const r = generateVariants(ctx, { situation: s, meal: s });
        if (!r.variants.length) continue;
        for (const v of r.variants) {
          variants++; if (v.items.length >= 3) threeItem++;
          for (const i of v.items) { const p = byId.get(i.productId)!; shownProd[p.name] = (shownProd[p.name] ?? 0) + 1; shownCat[p.category] = (shownCat[p.category] ?? 0) + 1; (distinct[p.category] ??= new Set()).add(p.id); }
        }
        prefs = markShown(prefs, r.variants.flatMap((v) => v.items.map((i) => i.productId)), today);
        const pick = r.variants[(d * 7 + k * 3 + persona.id.charCodeAt(2)) % r.variants.length];
        prefs = chosen(prefs, pick.items.map((i) => i.productId), today);
        if (persona.id.startsWith('P01')) menus.push(`${today} ${s}: ` + pick.items.map((i) => `${byId.get(i.productId)!.name.split(',')[0]} ${i.grams} г`).join(' + ') + ` (${Math.round(pick.kcal)} ккал, ${Math.round(pick.protein)} г белка)`);
        for (const i of pick.items) {
          const p: Product = byId.get(i.productId)!;
          pickedCat[p.category] = (pickedCat[p.category] ?? 0) + 1; pickedProd[p.name] = (pickedProd[p.name] ?? 0) + 1; pickedDistinct.add(p.id);
          const n = nutrientsFor(p, i.grams); const prof = foodProfile(p); const f = fiberFor(p, i.grams);
          day.kcal += n.kcal; day.protein += n.protein; day.fat += n.fat * 9; day.fiber += fiberLikely(f.low, f.high); day.produce += i.grams * prof.produceShare;
          if (PROCESSED.test(p.name)) day.processed++;
          if (SALTY.test(p.name)) day.salty++;
          if (CREAMY.test(p.name)) day.creamy++;
          if (prof.starch === 'refined') day.refined++;
          if (prof.plants.includes('wholegrain')) day.whole++;
          if (prof.plants.includes('legume')) day.legume++;
          prof.plants.forEach((x) => day.plants.add(x));
          diary = [...diary, { id: `e${uid++}`, date: today, time: `${h}:00`, meal: s, productId: p.id, name: p.name, grams: i.grams, nutrients: n, approximate: false, source: 'catalog' }];
        }
      }
      days.push({ kcal: day.kcal, protein: day.protein, fiber: day.fiber, produce: day.produce, fatKcalShare: day.kcal ? day.fat / day.kcal : 0, processed: day.processed, salty: day.salty, creamy: day.creamy, refined: day.refined, whole: day.whole, legume: day.legume, plants: day.plants.size });
    }
  }
  const avg = (f: (x: (typeof days)[number]) => number) => Math.round((days.reduce((s, x) => s + f(x), 0) / days.length) * 100) / 100;
  const catalog: Record<string, number> = {};
  for (const p of products) if (!p.venue) catalog[p.category] = (catalog[p.category] ?? 0) + 1;
  writeFileSync(`${OUT}/representation.json`, JSON.stringify({
    topShown: Object.entries(shownProd).sort((a, b) => b[1] - a[1]).slice(0, 25), topPicked: Object.entries(pickedProd).sort((a, b) => b[1] - a[1]).slice(0, 25), menusP01: menus,
    variants, threeItemShare: Math.round((threeItem / variants) * 100) / 100,
    shownCat, pickedCat, distinct: Object.fromEntries(Object.entries(distinct).map(([k, v]) => [k, v.size])), distinctTotal: Object.values(distinct).reduce((s, v) => s + v.size, 0), pickedDistinct: pickedDistinct.size, catalog,
    perDay: { kcal: avg((x) => x.kcal), protein: avg((x) => x.protein), fiberLikely: avg((x) => x.fiber), produceG: avg((x) => x.produce), fatKcalShare: avg((x) => x.fatKcalShare), processedItems: avg((x) => x.processed), saltyItems: avg((x) => x.salty), creamyFriedItems: avg((x) => x.creamy), refinedStarch: avg((x) => x.refined), wholegrain: avg((x) => x.whole), legume: avg((x) => x.legume), plantGroups: avg((x) => x.plants) },
  }, null, 1));
}, 1_800_000);
