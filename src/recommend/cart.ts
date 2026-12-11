import { productIndex } from './engine';
// Анализ корзины «Я в магазине».
import { dayBudget, mealBudget } from '../domain/day';
import { displayName, nutrientsFor, plausibleNutrition, sumNutrients } from '../domain/nutrition';
import { MEAL_LABEL } from '../domain/targets';
import type { CartLine as StoredCartLine, ComboItem, MealType, Product } from '../domain/types';
import { canHeat, fridgeMap, householdOk, safety, type Ctx } from './engine';
import { addDays } from '../domain/dates';
import { expiryState } from '../domain/fridge';
import { prefScore } from '../domain/prefs';
import { completeMeal } from './complete';
import { purchasable } from '../data/catalogIntegrity';
import { fiberFor, fiberLikely, foodProfile } from '../domain/foodGroups';

/** В предложенном гарнире есть цельная крупа или бобовые (гречка, чечевица, перловка). */
const fiberSide = (ctx: Ctx, items: ComboItem[]) => items.some((i) => { const p = productIndex(ctx.products).get(i.productId); return !!p && foodProfile(p).plants.some((g) => g === 'wholegrain' || g === 'legume'); });

export type CartScenario = 'day' | 'tomorrow' | 'days' | 'meal' | 'single';
export const SCENARIO_LABEL: Record<CartScenario, string> = {
  day: 'Купить на сегодня',
  tomorrow: 'Купить на завтра',
  days: 'На несколько дней',
  meal: 'На один приём пищи',
  single: 'Просто выбираю',
};

/** Что подтверждённо есть дома и не испортится к концу срока покупки. Просроченное и пустое не считаем. */
export function stockNutrients(ctx: Ctx, until: string): { kcal: number; protein: number; items: number } {
  const idx = productIndex(ctx.products);
  let kcal = 0, protein = 0, items = 0;
  for (const f of ctx.fridge) {
    const p = idx.get(f.productId);
    // Отметка «Всегда дома» — наличие, а не известный запас: в расчёт запасов не входит
    if (!p || f.remainingGrams <= 0 || f.pantry) continue;
    if (expiryState(f, ctx.today) === 'expired' || (f.expiresAt && f.expiresAt < until)) continue;
    const n = nutrientsFor(p, f.remainingGrams);
    kcal += n.kcal; protein += n.protein; items++;
  }
  return { kcal, protein, items };
}

export interface CartLine extends ComboItem {
  key: string;
}

export interface Suggestion {
  id: string;
  kind: 'add' | 'replace' | 'portion' | 'side' | 'dessert' | 'info';
  title: string;
  reason: string;
  add?: ComboItem[];
  replace?: { from: string; to: ComboItem };
  setGrams?: { key: string; grams: number };
}

export interface CartAnalysis {
  totals: ReturnType<typeof sumNutrients>;
  budgetKcal: number;
  budgetProtein: number;
  summary: string;
  suggestions: Suggestion[];
  warnings: string[];
  dayAfter: { kcalLeft: number; proteinLeft: number };
}

const byId = (ctx: Ctx, id: string) => productIndex(ctx.products).get(id)!;
const short = (p: Product) => displayName(p);
const kcalOf = (p: Product, g: number) => nutrientsFor(p, g).kcal;
const protOf = (p: Product, g: number) => nutrientsFor(p, g).protein;

function candidates(ctx: Ctx, roles: string[], meal: MealType, exclude: Set<string>): Product[] {
  const home = fridgeMap(ctx.fridge, ctx.today);
  return ctx.products.filter(
    // в корзину магазина — только товары магазина, без блюд кафе и без того, что уже есть дома
    (p) => roles.includes(p.role) && !p.venue && purchasable(p) && p.availability !== 'unknown' && !exclude.has(p.id) && !home.has(p.id) && !ctx.unavailable?.has(p.id) && plausibleNutrition(p) && householdOk(p, ctx.profile) && safety(p, ctx.profile, ctx.prefs).ok &&
      (p.meals.includes(meal) || ['dairy', 'veg', 'fruit', 'side'].includes(p.role)),
  );
}

function mainValue(ctx: Ctx, p: Product, g: number) {
  const f = fiberFor(p, g);
  return (protOf(p, g) + fiberLikely(f.low, f.high) * 1.5) / Math.max(1, kcalOf(p, g)) + prefBoost(ctx, p) * 0.02;
}

function prefBoost(ctx: Ctx, p: Product) {
  return prefScore(ctx.prefs, p.id, ctx.today) + (ctx.prefs.favorites.includes(p.id) ? 3 : 0);
}

export function analyzeCart(ctx: Ctx, lines: CartLine[], scenario: CartScenario, meal: MealType, days = 3): CartAnalysis {
  const products = lines.map((l) => byId(ctx, l.productId));
  const totals = sumNutrients(lines.map((l, i) => nutrientsFor(products[i], l.grams)));
  const budget = dayBudget(ctx.profile, ctx.diary, ctx.today, ctx.hour);
  const mb = mealBudget(ctx.profile, budget, meal);
  const suggestions: Suggestion[] = [];
  const warnings: string[] = [];
  const inCart = new Set(lines.map((l) => l.productId));

  for (const p of products) {
    const s = safety(p, ctx.profile, ctx.prefs);
    if (s.unknownComposition) warnings.push(`${short(p)}: состав не подтверждён, при аллергии (${ctx.profile.allergies.join(', ')}) безопасность не гарантирована. Проверь упаковку.`);
    else if (!s.ok) warnings.push(`${short(p)}: не подходит под твои ограничения (аллергены, исключения или нелюбимые продукты).`);
    else if (s.warning && ctx.profile.allergies.length) warnings.push(`${short(p)}: ${s.warning}`);
    if (p.serve === 'hot' && !canHeat(ctx.profile)) warnings.push(`${short(p)} обычно едят тёплым: в настройках нет оборудования для разогрева.`);
  }

  const dayAfter = { kcalLeft: budget.kcalLeft - totals.kcal, proteinLeft: Math.max(0, budget.proteinLeft - totals.protein) };

  if (scenario === 'single') {
    const left = Math.round(dayAfter.kcalLeft);
    return {
      totals, budgetKcal: mb.kcal, budgetProtein: mb.protein, warnings, suggestions: [], dayAfter,
      summary: lines.length
        ? `Если съесть сегодня, на день останется около ${Math.max(0, left)} ккал${left < 0 ? ', это немного больше плана, ничего страшного' : ''}. Покупка сама по себе ничего не записывает в дневник.`
        : 'Выбери продукт, чтобы увидеть его пищевую ценность.',
    };
  }

  if (scenario === 'day' || scenario === 'tomorrow' || scenario === 'days') {
    const n = scenario === 'days' ? days : 1;
    // «На сегодня» — остаток дня; «на завтра» и «на несколько дней» — полные дни
    const target = scenario === 'day' ? Math.max(0, budget.kcalLeft) : ctx.profile.calorieTarget * n;
    const protTarget = scenario === 'day' ? budget.proteinLeft : ((ctx.profile.proteinMin + ctx.profile.proteinMax) / 2) * n;
    const until = scenario === 'day' ? ctx.today : addDays(ctx.today, scenario === 'tomorrow' ? 1 : n);
    const stock = stockNutrients(ctx, until);
    const have = { kcal: totals.kcal + stock.kcal, protein: totals.protein + stock.protein };
    const kcalPct = target ? have.kcal / target : 1;
    const protPct = protTarget ? have.protein / protTarget : 1;
    const stockPct = target ? stock.kcal / target : 1;
    const when = scenario === 'day' ? 'сегодня' : scenario === 'tomorrow' ? 'на завтра' : `на ${n} дн.`;
    let summary = stock.items
      ? `Дома есть примерно на ${Math.round(stock.kcal)} ккал (${stock.items} шт. с подходящим сроком). Вместе с корзиной это ${Math.round(kcalPct * 100)}% нужной калорийности ${when} и ${Math.round(protPct * 100)}% белка.`
      : scenario === 'days'
        ? `На ${n} дн. это примерно ${Math.round(totals.kcal / n)} ккал и ${Math.round(totals.protein / n)} г белка в день.`
        : `Корзина покрывает около ${Math.round(kcalPct * 100)}% нужной калорийности ${when} и ${Math.round(protPct * 100)}% белка.`;
    // «Ничего не докупать» — только если хватает подтверждённых запасов, без учёта корзины
    const enough = stock.items > 0 && stockPct >= 0.9 && (protTarget ? stock.protein / protTarget : 1) >= 0.8;
    if (enough) {
      summary = `${scenario === 'day' ? 'Давай сегодня ничего не докупать' : `Давай ${when} ничего не докупать`}: дома хватает (≈ ${Math.round(stock.kcal)} ккал, ${Math.round(stock.protein)} г белка).` + (lines.length ? ' Корзина будет сверх нужного, её можно оставить на потом.' : '');
    } else if (kcalPct < 0.75) {
      if (stock.items && stockPct >= 0.6) summary += ' У тебя уже почти всё есть, не хватает одного приёма пищи.';
      const meals = scenario === 'day' ? budget.remainingSlots.map((m) => MEAL_LABEL[m].toLowerCase()).join(', ') : 'все приёмы пищи';
      if (!(stock.items && stockPct >= 0.6)) summary += ` Пока не хватает на ${meals || 'остаток дня'}.`;
      const need = target - have.kcal;
      const mainPool = candidates(ctx, ['meal', 'main', 'salad'], 'lunch', inCart)
        .map((p) => ({ p, g: p.packageWeight }))
        .filter(({ p, g }) => kcalOf(p, g) <= need * 0.7 + 150)
        // Белок на калорию, но с учётом клетчатки (1.19.5): блюдо с овощами или бобовыми не проигрывает «чистому мясу»
        .sort((a, b) => mainValue(ctx, b.p, b.g) - mainValue(ctx, a.p, a.g))
        .slice(0, stock.items && stockPct >= 0.6 ? 1 : 3);
      for (const { p, g } of mainPool)
        suggestions.push({ id: `add-${p.id}`, kind: 'add', title: `Добавить ${short(p)}`, reason: `+${Math.round(kcalOf(p, g))} ккал и ${Math.round(protOf(p, g))} г белка: закроет ещё один приём пищи.`, add: [{ productId: p.id, grams: g }] });
    } else if (kcalPct > 1.2) {
      summary += scenario === 'day' ? ' Это больше, чем нужно на сегодня: часть можно оставить на завтра, отметив «Оставить на потом».' : ' Запас с избытком: часть можно не брать.';
    }
    // Белок при явном планировании: только основные блюда, без молочных «добивок»
    // Аудит 02: при достаточных запасах никаких предложений докупить (ни блюда, ни белка)
    if (!enough && protPct < 0.8 && kcalPct >= 0.75) {
      const pool = candidates(ctx, ['main', 'meal'], 'lunch', inCart)
        .sort((a, b) => protOf(b, b.packageWeight) / kcalOf(b, b.packageWeight) - protOf(a, a.packageWeight) / kcalOf(a, a.packageWeight))
        .slice(0, 1);
      for (const p of pool)
        suggestions.push({ id: `prot-${p.id}`, kind: 'add', title: `Добавить ${short(p)}`, reason: `+${Math.round(protOf(p, p.packageWeight))} г белка за ${Math.round(kcalOf(p, p.packageWeight))} ккал.`, add: [{ productId: p.id, grams: p.packageWeight }] });
    }
    // 1.19.5: калорий и белка хватает — ещё не значит, что набор сбалансирован. Если в корзине и дома почти нет овощей,
    // фруктов, цельных круп и бобовых, предлагаем одну позицию (без предупреждений и без счёта граммов). При достаточных запасах — ничего.
    if (!enough && kcalPct >= 0.75 && lines.length) {
      const home = fridgeMap(ctx.fridge, ctx.today);
      const all = [...lines.map((l) => ({ p: byId(ctx, l.productId), g: l.grams })), ...[...home.values()].map((f) => ({ p: productIndex(ctx.products).get(f.productId), g: f.remainingGrams }))]
        .filter((x): x is { p: Product; g: number } => !!x.p);
      const produce = all.reduce((sum, x) => sum + x.g * foodProfile(x.p).produceShare, 0) / n;
      const plantStarch = all.some((x) => foodProfile(x.p).plants.some((g) => g === 'wholegrain' || g === 'legume'));
      if (produce < 150 && !plantStarch) {
        const veg = candidates(ctx, ['veg', 'side'], 'lunch', inCart)
          .filter((p) => { const pr = foodProfile(p); return pr.produceShare >= 0.5 || pr.plants.includes('legume') || pr.plants.includes('wholegrain'); })
          .map((p) => ({ p, g: p.packageWeight, f: fiberFor(p, p.packageWeight) }))
          .sort((a, b) => (fiberLikely(b.f.low, b.f.high) / Math.max(40, kcalOf(b.p, b.g)) + prefBoost(ctx, b.p) * 0.02) - (fiberLikely(a.f.low, a.f.high) / Math.max(40, kcalOf(a.p, a.g)) + prefBoost(ctx, a.p) * 0.02))
          .slice(0, 1);
        for (const { p, g } of veg)
          suggestions.push({ id: `veg-${p.id}`, kind: 'add', title: `Добавить ${short(p)}`, reason: `К этому хорошо подойдут овощи: сытнее и больше клетчатки. +${Math.round(kcalOf(p, g))} ккал.`, add: [{ productId: p.id, grams: g }] });
      }
    }
    if (scenario === 'days')
      warnings.push('У готовой еды обычно короткий срок годности. Проверь даты на упаковках и укажи их в холодильнике: тогда Well Fed подскажет, что съесть первым.');
    return { totals, budgetKcal: target, budgetProtein: protTarget, summary, suggestions, warnings, dayAfter };
  }

  // ----- Один приём пищи -----
  const roles = new Set(products.map((p) => p.role));
  const hasMainOnly = roles.has('main') && !roles.has('side') && !roles.has('meal');
  const hasVeg = products.some((p) => p.role === 'veg' || p.category === 'Овощи');
  const hasDessert = roles.has('dessert');
  const ratio = totals.kcal / mb.kcal;

  let summary = `Сейчас ${Math.round(totals.kcal)} ккал и ${Math.round(totals.protein)} г белка. Ориентир на ${MEAL_LABEL[meal].toLowerCase()}: около ${mb.kcal} ккал и ${mb.protein} г белка.`;
  if (!lines.length) summary = 'Добавь блюда в корзину, и я подскажу, чем их дополнить.';

  // Сначала — то, что уже есть дома: корзина + подтверждённые запасы вместе (не только товары магазина)
  let homeCovers = false;
  if (hasMainOnly && lines.length) {
    const home = fridgeMap(ctx.fridge, ctx.today);
    const r = completeMeal(ctx, lines.map(({ productId, grams }) => ({ productId, grams })), { meal });
    const fromHome = r.combos.find((c) => c.items.every((i) => inCart.has(i.productId) || home.has(i.productId)));
    if (r.sufficient) homeCovers = true;
    else if (fromHome) {
      homeCovers = true;
      const names = fromHome.items.filter((i) => !inCart.has(i.productId)).map((i) => short(byId(ctx, i.productId)).toLowerCase());
      suggestions.push({ id: `home-${fromHome.key}`, kind: 'info', title: `Дома есть ${names.join(' и ')}`, reason: 'Вместе с корзиной получится полноценный приём пищи, докупать гарнир не нужно.' });
    }
  }

  // Гарнир к основному блюду (котлеты → картофель, гречка, овощи)
  if (hasMainOnly && !homeCovers) {
    const room = Math.max(150, mb.kcal - totals.kcal);
    const sides = candidates(ctx, ['side'], meal, inCart);
    const vegs = candidates(ctx, ['veg'], meal, inCart);
    const combos: { items: ComboItem[]; kcal: number; prot: number; score: number; label: string }[] = [];
    for (const s of sides) {
      for (const g of s.packageWeight >= 300 ? [s.packageWeight, s.packageWeight / 2] : [s.packageWeight]) {
        const base = { productId: s.id, grams: Math.round(g) };
        const k = kcalOf(s, g);
        // 1.19.0: гарнир с клетчаткой (гречка, чечевица, перловка, овощи) предпочтительнее при близкой калорийности
        const fib = (p: Product, gr: number) => { const f = fiberFor(p, gr); return fiberLikely(f.low, f.high) * 12; };
        combos.push({ items: [base], kcal: k, prot: protOf(s, g), score: -Math.abs(k - room) + prefBoost(ctx, s) * 20 + fib(s, g), label: short(s) });
        for (const v of vegs.slice(0, 6)) {
          const vg = v.packageWeight >= 300 ? v.packageWeight / 2 : v.packageWeight;
          const kk = k + kcalOf(v, vg);
          combos.push({ items: [base, { productId: v.id, grams: Math.round(vg) }], kcal: kk, prot: protOf(s, g) + protOf(v, vg), score: -Math.abs(kk - room) + 40 + prefBoost(ctx, s) * 20 + prefBoost(ctx, v) * 20 + fib(s, g) + fib(v, vg), label: `${short(s)} и ${short(v).toLowerCase()}` });
        }
      }
    }
    const seenSide = new Set<string>();
    combos.sort((a, b) => b.score - a.score);
    for (const c of combos) {
      if (seenSide.has(c.items[0].productId)) continue;
      seenSide.add(c.items[0].productId);
      suggestions.push({ id: `side-${c.items.map((i) => i.productId).join('-')}`, kind: 'side', title: c.label, reason: `${fiberSide(ctx, c.items) ? 'Гарнир с клетчаткой' : 'Гарнир к основному блюду'}: +${Math.round(c.kcal)} ккал. Вместе получится полноценный ${MEAL_LABEL[meal].toLowerCase()}.`, add: c.items });
      if (seenSide.size >= 3) break;
    }
  }

  // Белок: только кулинарное основное блюдо и только если основного в корзине нет (спецификация §2: без молочных «добивок»)
  if (lines.length && totals.protein < mb.protein * 0.75 && meal !== 'snack' && !products.some((p) => ['main', 'meal', 'salad', 'sandwich', 'breakfast', 'soup'].includes(p.role))) {
    const gap = mb.protein - totals.protein;
    const pool = candidates(ctx, ['main'], meal, inCart)
      .filter((p) => kcalOf(p, p.packageWeight) < Math.max(250, (mb.kcal - totals.kcal) + 120))
      .sort((a, b) => {
        const fa = protOf(a, a.packageWeight) / kcalOf(a, a.packageWeight) + prefBoost(ctx, a) * 0.03;
        const fb = protOf(b, b.packageWeight) / kcalOf(b, b.packageWeight) + prefBoost(ctx, b) * 0.03;
        return fb - fa;
      })
      .slice(0, 2);
    for (const p of pool) {
      const pg = protOf(p, p.packageWeight);
      suggestions.push({ id: `prot-${p.id}`, kind: 'add', title: `Дополнить: ${short(p)}`, reason: `Добавит ${Math.round(pg)} г белка (не хватает около ${Math.round(gap)} г) и сделает приём пищи сытнее. +${Math.round(kcalOf(p, p.packageWeight))} ккал.`, add: [{ productId: p.id, grams: p.packageWeight }] });
    }
  }

  // Овощи
  if (lines.length && !hasVeg && (meal === 'lunch' || meal === 'dinner') && !hasDessert) {
    const veg = candidates(ctx, ['veg'], meal, inCart).sort((a, b) => kcalOf(a, a.packageWeight) - kcalOf(b, b.packageWeight) + (prefBoost(ctx, b) - prefBoost(ctx, a)) * 30)[0];
    if (veg) {
      const g = veg.packageWeight >= 300 ? Math.round(veg.packageWeight / 2) : veg.packageWeight;
      suggestions.push({ id: `veg-${veg.id}`, kind: 'add', title: `Добавить овощи: ${short(veg)}`, reason: `Объём и клетчатка почти без лишних калорий: +${Math.round(kcalOf(veg, g))} ккал.`, add: [{ productId: veg.id, grams: g }] });
    }
  }

  // Мало для приёма пищи
  if (lines.length && ratio < 0.6 && meal !== 'snack' && !hasMainOnly) {
    const room = mb.kcal - totals.kcal;
    const pool = candidates(ctx, ['soup', 'salad', 'side'], meal, inCart)
      .filter((p) => Math.abs(kcalOf(p, p.packageWeight) - room) < room * 0.6)
      .sort((a, b) => protOf(b, b.packageWeight) - protOf(a, a.packageWeight))
      .slice(0, 1);
    for (const p of pool)
      suggestions.push({ id: `fill-${p.id}`, kind: 'add', title: `Более сытная комбинация: + ${short(p)}`, reason: `Сейчас лёгковато для полноценного приёма пищи. ${short(p)} добавит ${Math.round(kcalOf(p, p.packageWeight))} ккал и ${Math.round(protOf(p, p.packageWeight))} г белка.`, add: [{ productId: p.id, grams: p.packageWeight }] });
  }

  // Порция: блюдо крупное — предлагаем половину, не отказ
  if (lines.length && ratio > 1.3) {
    const big = lines
      .map((l, i) => ({ l, p: products[i], k: kcalOf(products[i], l.grams) }))
      .filter((x) => x.p.portionable && x.l.grams >= x.p.packageWeight * 0.9)
      .sort((a, b) => b.k - a.k)[0];
    if (big) {
      suggestions.push({
        id: `half-${big.l.key}`, kind: 'portion', title: `Половина: ${short(big.p)}`,
        reason: `Съесть половину сейчас (${Math.round(big.k / 2)} ккал), а вторую убрать в холодильник на завтра. Так останется место на ${budget.remainingSlots.filter((m) => m !== meal).map((m) => MEAL_LABEL[m].toLowerCase()).join(' и ') || 'остаток дня'}.`,
        setGrams: { key: big.l.key, grams: Math.round(big.l.grams / 2) },
      });
    }
    const rest = Math.round(budget.kcalLeft - totals.kcal);
    summary += rest > 0
      ? ` Это сытный вариант: на остаток дня будет около ${rest} ккал, этого хватит на лёгкий приём пищи.`
      : ' Это больше обычного приёма пищи. Можно взять целиком, а дальше просто выберем что-то полегче, без голодания.';
  } else if (lines.length && ratio >= 0.75 && ratio <= 1.3) {
    summary += ' Хорошо вписывается.';
  }

  // Замена на более белковый аналог той же роли
  for (const [i, p] of products.entries()) {
    if (!['sandwich', 'meal', 'salad', 'breakfast'].includes(p.role)) continue;
    const l = lines[i];
    const k = kcalOf(p, l.grams);
    const pr = protOf(p, l.grams);
    const alt = candidates(ctx, [p.role], meal, inCart)
      .map((a) => ({ a, k: kcalOf(a, a.packageWeight), pr: protOf(a, a.packageWeight) }))
      .filter((x) => x.pr >= pr + 6 && x.k <= k + 60)
      .sort((x, y) => y.pr - y.k * 0.05 - (x.pr - x.k * 0.05))[0];
    if (alt) {
      suggestions.push({
        id: `repl-${p.id}-${alt.a.id}`, kind: 'replace', title: `Заменить на ${short(alt.a)}`,
        reason: `Похожее блюдо, но +${Math.round(alt.pr - pr)} г белка${alt.k < k ? ` и на ${Math.round(k - alt.k)} ккал меньше` : ''}.`,
        replace: { from: l.key, to: { productId: alt.a.id, grams: alt.a.packageWeight } },
      });
      break;
    }
  }

  // Десерт: без осуждения
  if (hasDessert) {
    summary += ' Десерт вполне можно оставить.';
  }
  // Десерт к корзине сам не предлагается: только по явной просьбе (раздел «Сладкое»).

  return { totals, budgetKcal: mb.kcal, budgetProtein: mb.protein, summary, suggestions: suggestions.slice(0, 6), warnings, dayAfter };
}

/** «Купить недостающее» из рациона: кладёт в корзину то, чего не хватает дома.
 *  Повторное нажатие не удваивает: число упаковок доводится до нужного, а не прибавляется. */
export function addMissingToCart(lines: StoredCartLine[], missing: { productId: string; packs: number }[], packWeight: (id: string) => number, newKey: () => string): { lines: StoredCartLine[]; added: number } {
  let out = [...lines];
  let added = 0;
  for (const m of missing) {
    if (m.packs <= 0) continue;
    const ex = out.find((l) => l.productId === m.productId);
    if (!ex) { out.push({ key: newKey(), productId: m.productId, packs: m.packs, grams: m.packs * packWeight(m.productId) }); added++; continue; }
    if (ex.packs >= m.packs) continue;
    const per = ex.grams / Math.max(1, ex.packs);
    out = out.map((l) => (l.key === ex.key ? { ...l, packs: m.packs, grams: Math.round(per * m.packs) } : l));
    added++;
  }
  return { lines: out, added };
}

/** С каким сценарием открыть корзину, собранную из рациона. */
export function planCartScenario(days: { date: string }[], today: string): CartScenario {
  if (days.length > 1) return 'days';
  return days[0] && days[0].date > today ? 'tomorrow' : 'day';
}
