// Неделя P01 (1.20.0): реальный код подбора и текущий каталог. Работает и на дереве 1.19.5 (без дополнений).
// Сценарии: готовая еда, запасы дома, частично съеденные упаковки, обед вне дома, разный аппетит, редкие записи, любимое блюдо.
// SIM=1 TZ=Europe/Moscow OUT=docs/meals/after npx vitest run audit/meals
import { mkdirSync, writeFileSync } from 'node:fs';
import { it } from 'vitest';
import { catalogProducts } from '../../src/data/catalog';
import { emptyPrefs, markShown, toggleFavorite } from '../../src/domain/prefs';
import { addToFridge } from '../../src/domain/fridge';
import { nutrientsFor, portionLabel } from '../../src/domain/nutrition';
import { fiberFor, fiberLikely, foodProfile } from '../../src/domain/foodGroups';
import { emptyData } from '../../src/domain/data';
import type { AppData, MealType } from '../../src/domain/types';
import { logCombo } from '../../src/app/actions';
import { generateVariants, type Situation, type Variant } from '../../src/recommend/engine';
import { PERSONAS } from '../intel-02/personas';

const OUT = process.env.OUT ?? 'docs/meals/after';
const MEAL_RU: Record<string, string> = { breakfast: 'Завтрак', lunch: 'Обед', snack: 'Перекус', dinner: 'Ужин' };

it('week P01', () => {
  mkdirSync(OUT, { recursive: true });
  const products = catalogProducts();
  const byId = new Map(products.map((p) => [p.id, p]));
  const P01 = PERSONAS.find((p) => p.id.startsWith('P01'))!;
  const start = ['2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17', '2026-12-18', '2026-12-19', '2026-12-20'];
  // Дома в начале недели: мандарины, яблоки, язык заливной, котлеты из говядины (всё с известным сроком)
  let d: AppData = { ...emptyData(), profile: P01.profile, settings: { theme: 'system', onboarded: true } } as AppData;
  for (const [id, n] of [['gen-mandarin', 1], ['gen-apple', 2], ['av-330330', 1], ['av-304562', 1]] as [string, number][]) {
    const p = byId.get(id); if (p) d = { ...d, fridge: addToFridge(d.fridge, p, n, '2026-12-13', '2026-12-18') };
  }
  // Любимое блюдо: гречка с овощами (если есть в каталоге)
  const fav = products.find((p) => /^Гречка с овощами/.test(p.name));
  if (fav) d = { ...d, prefs: toggleFavorite(d.prefs ?? emptyPrefs(), fav.id) };
  const md: string[] = [];
  const stats = { meals: 0, items: 0, fullPackage: 0, freshTomCuc: 0, optionalShown: 0, optionalTaken: 0, purchases: 0, leftoverG: 0, standalone: 0, standaloneShown: 0 };
  const plantKeysSeen: Record<string, number> = {}; const dishSeen: Record<string, number> = {};
  const totals: { kcal: number; protein: number; fiber: number }[] = [];
  for (const [di, today] of start.entries()) {
    md.push(`\n### День ${di + 1}, ${today}\n`);
    const day = { kcal: 0, protein: 0, fiber: 0 };
    const plan: [MealType, number, Situation][] = [['breakfast', 10, 'breakfast'], ['lunch', 14, di === 3 ? 'hungry' : 'lunch'], ['snack', 17, 'snack'], ['dinner', 20, 'dinner']];
    for (const [k, [meal, hour, situation]] of plan.entries()) {
      if (di === 2 && meal === 'lunch') { md.push(`- **${MEAL_RU[meal]}**: вне дома (в дневник не записан, подбор не считает это голоданием)`); continue; }
      if (di === 4 && meal !== 'dinner') continue; // редкие записи: в этот день записан только ужин
      const ctx = { products, profile: P01.profile, prefs: d.prefs, diary: d.diary, fridge: d.fridge, today, hour };
      const r = generateVariants(ctx, { situation, meal });
      if (!r.variants.length) { md.push(`- **${MEAL_RU[meal]}**: нет вариантов`); continue; }
      d = { ...d, prefs: markShown(d.prefs, r.variants.flatMap((v) => v.items.map((i) => i.productId)), today) };
      const pick: Variant = r.variants.find((v) => v.tier === 'balanced') ?? r.variants[(di + k) % r.variants.length];
      const opt = (pick as Variant & { optional?: { item: { productId: string; grams: number }; text: string } }).optional;
      const shownOpt = r.variants.map((v) => (v as typeof pick & { optional?: { text: string } }).optional).find(Boolean);
      if (shownOpt) stats.optionalShown++;
      if (r.variants.some((v) => v.items.length === 1 && ['meal', 'soup'].includes(byId.get(v.items[0].productId)!.role))) stats.standaloneShown++;
      const takeOpt = !!opt && di % 2 === 0; // в чётные дни человек берёт дополнение
      const items = takeOpt ? [...pick.items, opt!.item] : pick.items;
      if (takeOpt) stats.optionalTaken++;
      // Покупка того, чего нет дома: целая упаковка, остаток остаётся дома
      for (const i of items) {
        const p = byId.get(i.productId)!;
        const have = d.fridge.filter((f) => f.productId === p.id).reduce((s, f) => s + f.remainingGrams, 0);
        if (have < i.grams) { d = { ...d, fridge: addToFridge(d.fridge, p, Math.ceil((i.grams - have) / p.packageWeight), today) }; stats.purchases++; }
      }
      // 1.21.3: съедено по подсказке — обучение внутри logCombo (слабый сигнал, один раз за день)
      d = logCombo(d, items, meal, (id) => byId.get(id), today, 'accepted');
      stats.meals++;
      if (items.length === 1 && ['meal', 'soup'].includes(byId.get(items[0].productId)!.role)) stats.standalone++;
      let kcal = 0, protein = 0, fiber = 0;
      const parts = items.map((i) => {
        const p = byId.get(i.productId)!;
        const n = nutrientsFor(p, i.grams); const f = fiberFor(p, i.grams);
        kcal += n.kcal; protein += n.protein; fiber += f.value ?? fiberLikely(f.low, f.high);
        stats.items++;
        if (Math.abs(i.grams - p.packageWeight) < 1 && p.packageWeight > 120) stats.fullPackage++;
        if (/^(Огурц|Помидор|Томат)/.test(p.name)) stats.freshTomCuc++;
        const prof = foodProfile(p); if (prof.dish) dishSeen[prof.dish] = (dishSeen[prof.dish] ?? 0) + 1;
        prof.plants.forEach((g) => (plantKeysSeen[g] = (plantKeysSeen[g] ?? 0) + 1));
        return `${p.name.split(',')[0]} — ${portionLabel(p, i.grams)}`;
      });
      day.kcal += kcal; day.protein += protein; day.fiber += fiber;
      const optTxt = opt ? (takeOpt ? ` _(дополнение взято: «${opt.text}»)_` : ` _(предложено, не взято: «${opt.text}»)_`) : '';
      md.push(`- **${MEAL_RU[meal]}**${situation === 'hungry' ? ' (очень голоден)' : ''}: ${parts.join(' + ')} · ${Math.round(kcal)} ккал, ${Math.round(protein)} г белка, клетчатка ≈${Math.round(fiber)} г${optTxt}`);
    }
    totals.push(day);
    md.push(`\nИтого записано: ${Math.round(day.kcal)} ккал, ${Math.round(day.protein)} г белка, клетчатка ≈${Math.round(day.fiber)} г (оценка)${di === 2 ? '; обед вне дома не записан' : ''}${di === 4 ? '; записан только ужин' : ''}.`);
  }
  stats.leftoverG = Math.round(d.fridge.reduce((s, f) => s + f.remainingGrams, 0));
  const leftovers = d.fridge.map((f) => `${byId.get(f.productId)?.name.split(',')[0]} ${Math.round(f.remainingGrams)} г`).join('; ');
  writeFileSync(`${OUT}/week-P01.md`, `# Неделя P01\n${md.join('\n')}\n\n**Осталось дома в конце недели:** ${leftovers || 'ничего'}\n`);
  writeFileSync(`${OUT}/week-P01.json`, JSON.stringify({ stats, plantGroups: plantKeysSeen, dishes: dishSeen, totals }, null, 1));
}, 600_000);
