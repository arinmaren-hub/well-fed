import { unknownAllowance } from '../domain/day';
import { naturalPurchase } from '../domain/naturalUnits';
import { productIndex } from './engine';
// Генератор рациона: приём пищи, день, завтра, 3 дня, неделя.
import { addDays, expiryRef } from '../domain/dates';
import { displayName, nutrientsFor, sumNutrients } from '../domain/nutrition';
import { MEAL_SHARE, mealSlots } from '../domain/targets';
import type { ComboItem, FridgeItem, MealType, Plan, PlanDay, PlannedMeal, Product } from '../domain/types';
import { fastingProteinFactor, generateCombos, nameStem, stemRepeatPenalty, type Ctx } from './engine';
import type { HistoryEntry } from '../domain/foodGroups';
import { homeReadyReferenceIds, referenceProducts } from '../data/reference';

/** Запланированные приёмы как «уже съеденное» для баланса дня и недели (клетчатка, типы блюд, источники белка). */
function planHistory(ctx: Ctx, date: string, meals: PlannedMeal[]): HistoryEntry[] {
  const idx = productIndex(ctx.products);
  return meals.filter((m) => !m.away).flatMap((m) => m.items.map((i) => {
    const p = idx.get(i.productId);
    const n = p ? nutrientsFor(p, i.grams) : null;
    return { date, meal: m.meal, productId: i.productId, name: p?.name ?? '', grams: i.grams, fiber: n?.fiber ?? null, protein: n?.protein ?? 0, kcal: n?.kcal ?? 0, virtual: true };
  }));
}

export interface PlanOptions {
  startDate: string;
  days: number;
  mealsPerDay?: number;
  snacks?: boolean;
  /** Для «на сегодня» — учитывать уже съеденное */
  respectEaten?: boolean;
}

function mealsTotals(ctx: Ctx, meals: PlannedMeal[]) {
  return sumNutrients(meals.flatMap((m) => m.items.map((i) => nutrientsFor(productIndex(ctx.products).get(i.productId)!, i.grams))));
}

/** Строит один приём пищи с учётом уже использованных в плане продуктов. */
/** 1.21.1: остаток уже купленной по плану упаковки (граммы и день покупки): доесть его — меньше разных покупок и остатков */
type Leftovers = Map<string, { grams: number; day: number }>;
/** Этап 4: в какие дни плана продукт уже стоит (для «не больше 2 раз за 3 дня» у блюд) */
type Served = Map<string, number[]>;
/** После этапа 4: семейства блюд в плане по дням — тот же недельный штраф за повтор семейства, что в подсказках на день (там он считается по дневнику) */
type PlanStems = { day: number; meal: MealType; stem: string }[];
function planStemCounts(stems: PlanStems | undefined, day: number): Map<string, number> {
  const m = new Map<string, number>();
  const seen = new Set<string>();
  for (const x of stems ?? []) {
    if (day - x.day > 7 || x.day > day) continue;
    const k = `${x.day}|${x.meal}|${x.stem}`;
    if (seen.has(k)) continue;
    seen.add(k);
    m.set(x.stem, (m.get(x.stem) ?? 0) + 1);
  }
  return m;
}
const DISH_ROLES = new Set<string>(['main', 'meal', 'soup', 'breakfast', 'sandwich', 'salad']);
/** Этап 4: повтор гарнира, овощей и фруктов незаметен — их можно доедать дольше и повторять дешевле; молочное и белковые перекусы — нет (творог 11 раз за неделю) */
const LIGHT_ROLES = new Set<string>(['side', 'veg', 'fruit']);

// 1.21.2: почти взаимозаменяемые покупки (второй сыр, второй йогурт, третий вид фруктов при уже купленных) — одно «семейство»
const INTERCHANGEABLE = new Set(['Сыры', 'Молочные продукты', 'Фрукты и ягоды', 'Орехи', 'Хумус', 'Чипсы и снеки']);
export const shopFamily = (p: Product) => (INTERCHANGEABLE.has(p.category) ? `${p.category}:${p.role}` : nameStem(p.name));

/**
 * После этапа 4: белок приёма в плане — по тем же правилам, что в подсказках на день (mealBudget):
 * не больше 1,2 обычной доли нижней границы белка и не больше ~40 % калорий приёма. Раньше последний перекус дня получал
 * весь «недобранный» белок, и план ставил на перекус тартар из тунца. Недобор белка за день добирают основные приёмы (ниже).
 */
export function planMealProtein(profile: Ctx['profile'], meal: MealType, protein: number, kcal: number): number {
  const all = mealSlots(profile.mealsPerDay, profile.snacks);
  const allShare = all.reduce((s, m) => s + MEAL_SHARE[m], 0) || 1;
  const normal = (profile.proteinMin * fastingProteinFactor(profile) * MEAL_SHARE[meal]) / allShare;
  return Math.max(meal === 'snack' ? 8 : 20, Math.min(protein, normal * 1.2, (kcal * 0.4) / 4));
}

function buildMeal(ctx: Ctx, meal: MealType, kcal: number, protein: number, usedCount: Map<string, number>, exclude: Set<string>, seed: number, history?: HistoryEntry[], leftovers?: Leftovers, day = 0, homeOnly?: Map<string, number>, served?: Served, planStems?: PlanStems): PlannedMeal | null {
  // Перекус — строго как в подсказках на день; основные приёмы могут добирать дневной белок (цель дня в плане важнее)
  if (meal === 'snack') protein = planMealProtein(ctx.profile, meal, protein, kcal);
  const combos = generateCombos(ctx, {
    history,
    situation: meal,
    meal,
    kcalTarget: kcal,
    proteinTarget: protein,
    excludeProducts: exclude,
    limit: 80,
    seed,
  });
  if (!combos.length) return null;
  const idx = productIndex(ctx.products);
  const eatenIds = new Set(ctx.diary.map((e) => e.productId).filter(Boolean) as string[]);
  const openFamilies = new Map<string, string>();
  for (const [id, lo] of leftovers ?? []) { const p = idx.get(id); if (p && lo.grams > 0 && day - lo.day <= 2) openFamilies.set(shopFamily(p), id); }
  // Разнообразие внутри плана
  const overHome = (c: (typeof combos)[number]) => !!homeOnly && c.items.some((i) => homeOnly.has(i.productId) && i.grams > (homeOnly.get(i.productId) ?? 0) + 1);
  let best = combos.find((c) => !overHome(c));
  if (!best) return null;
  let bestScore = -Infinity;
  const stemCounts = planStemCounts(planStems, day);
  for (const c of combos) {
    // 1.46.0: товар магазина, где человек не покупает, — только сколько осталось дома (докупать там нельзя)
    if (overHome(c)) continue;
    // Повтор продукта в плане — минус (разнообразие), но доесть открытую упаковку в ближайшие 2 дня — плюс (компактная корзина)
    let rep = 0, reuse = 0, twin = 0, monotony = 0, bigPack = 0, fresh = 0;
    for (const i of c.items) {
      const lo = leftovers?.get(i.productId);
      const p0 = idx.get(i.productId);
      // Этап 4: блюдо (не гарнир и не овощи) — не больше 2 раз за 3 дня, даже если упаковка большая (4 порции студня за 3 дня)
      const recentDays = (served?.get(i.productId) ?? []).filter((x) => day - x <= 2);
      if (p0 && DISH_ROLES.has(p0.role) && recentDays.length >= 2) monotony++;
      else if (p0 && DISH_ROLES.has(p0.role) && recentDays.includes(day)) monotony++;
      // 1.22.1: доедание — плюс только там, где это блюдо обычно едят (овощи на пару к обеду и ужину, а не к завтраку)
      const fits = (pp?: Product) => !pp?.meals?.length || pp.meals.includes(meal);
      // Этап 4: гарниры, овощи, фрукты и крупы доедаются и на 3-й день (заметного повтора нет); блюда — до 2 дней
      const window = p0 && LIGHT_ROLES.has(p0.role) ? 3 : 2;
      if (lo && lo.grams >= i.grams * 0.8 && day - lo.day <= window) { if (fits(p0)) reuse += p0 && LIGHT_ROLES.has(p0.role) ? 1.5 : 1; }
      else {
        // Этап 4: каждая новая покупка — небольшой минус: при прочих равных лучше доесть то, что уже куплено
        if (p0 && !p0.venue && !(usedCount.get(i.productId))) fresh++;
        // Этап 4: новая покупка, после которой остаётся больше двух таких же порций скоропортящегося — упаковка не по размеру
        if (p0 && !p0.venue && p0.store !== 'reference' && !p0.piece && i.grams > 0 && p0.packageWeight - i.grams > i.grams * 2 && !/Крупы|Макароны|Орехи|Чай|Кофе|Специи|Соусы/.test(p0.category)) bigPack++;
        // Этап 4: повтор блюда заметен, повтор огурцов, гречки или яблок — нет: за них штраф втрое меньше
        rep += (usedCount.get(i.productId) ?? 0) * (p0 && LIGHT_ROLES.has(p0.role) ? 0.35 : 1);
        // Дома уже есть открытая упаковка того же семейства — новый почти такой же товар не покупаем без нужды
        const p = idx.get(i.productId);
        if (p && openFamilies.has(shopFamily(p)) && openFamilies.get(shopFamily(p)) !== p.id) twin++;
      }
    }
    // Аудит 02: недобор белка в приёме плана штрафуется явно — иначе к концу дня белка не хватает (пост с рыбой)
    // 1.46.0: план «из своего магазина» — блюда кафе только изредка, а не основа недели
    const venueN = ctx.planReference ? c.items.filter((i) => idx.get(i.productId)?.venue).length : 0;
    // Этап 3: в плане «из своего магазина» — сначала привычное: справочный продукт, которого человек ни разу не ел и которого нет дома
    // (тофу, эдамаме, козье молоко у того, кто ест голубцы и тефтели), — небольшой минус, не запрет
    const unfamiliar = ctx.planReference ? c.items.filter((i) => idx.get(i.productId)?.store === 'reference' && !eatenIds.has(i.productId) && !ctx.fridge.some((f) => f.productId === i.productId)).length : 0;
    const famRep = stemRepeatPenalty(c.items.map((i) => idx.get(i.productId)).filter((p): p is Product => !!p), stemCounts, meal);
    const s = c.score - famRep - venueN * 15 - unfamiliar * 6 - rep * 14 + reuse * 12 - twin * 10 - monotony * 30 - bigPack * 8 - fresh * 4 - Math.max(0, protein - c.protein) * 1.5;
    if (s > bestScore) { bestScore = s; best = c; }
  }
  return { meal, items: best.items };
}

/**
 * 1.46.0: человек не покупает ни в одном магазине каталога (Settings.shopStores пуст) — план строится из того, что дома,
 * и из обычной готовой еды справочника «в своём магазине», а не из блюд кафе на всю неделю.
 */
function planCtx(ctx: Ctx): Ctx {
  if (!ctx.shopStores || ctx.shopStores.length) return ctx;
  const have = new Set(ctx.products.map((p) => p.id));
  const ready = homeReadyReferenceIds();
  const extra = referenceProducts().filter((p) => ready.has(p.id) && !have.has(p.id));
  return { ...ctx, products: [...ctx.products, ...extra], planReference: true };
}

export function generatePlan(ctx0: Ctx, opts: PlanOptions): { plan: Plan; problems: string[] } {
  const ctx = planCtx(ctx0);
  const slots = mealSlots(opts.mealsPerDay ?? ctx.profile.mealsPerDay, opts.snacks ?? ctx.profile.snacks);
  const usedCount = new Map<string, number>();
  const problems: string[] = [];
  const days: PlanDay[] = [];
  /** Уже запланированное в этом рационе: следующий приём дополняет его, а не повторяет */
  let history: HistoryEntry[] = [];
  const leftovers: Leftovers = new Map();
  // 1.46.0: остаток дома по товарам магазинов, где человек не покупает
  const pidx0 = productIndex(ctx.products);
  const homeOnly = ctx.shopStores ? new Map<string, number>() : undefined;
  if (homeOnly) for (const f of ctx.fridge) {
    const p = pidx0.get(f.productId);
    if (p && !p.venue && !['user', 'reference', 'generic'].includes(p.store) && !ctx.shopStores!.includes(p.store)) homeOnly.set(p.id, (homeOnly.get(p.id) ?? 0) + (f.pantry ? Infinity : f.remainingGrams));
  }
  const spendHome = (pm: PlannedMeal) => { if (homeOnly) for (const i of pm.items) if (homeOnly.has(i.productId)) homeOnly.set(i.productId, Math.max(0, homeOnly.get(i.productId)! - i.grams)); };
  const served: Served = new Map();
  const planStems: PlanStems = [];
  const markServed = (pm: PlannedMeal, d: number) => {
    for (const i of pm.items) {
      served.set(i.productId, [...(served.get(i.productId) ?? []), d]);
      const p = productIndex(ctx.products).get(i.productId);
      if (p) planStems.push({ day: d, meal: pm.meal, stem: nameStem(p.name) });
    }
  };
  for (let d = 0; d < opts.days; d++) {
    const date = addDays(opts.startDate, d);
    const dayCtx: Ctx = { ...ctx, today: date, hour: d === 0 && opts.respectEaten ? ctx.hour : 7, diary: d === 0 && opts.respectEaten ? ctx.diary : ctx.diary.filter((e) => e.date < opts.startDate) };
    let kcalLeft = ctx.profile.calorieTarget;
    // 1.21.0: белок в плане — от нижней границы настроенного диапазона (сама цель не меняется): не максимизируем белок
    let protLeft = ctx.profile.proteinMin;
    let daySlots = slots;
    if (d === 0 && opts.respectEaten) {
      const eaten = sumNutrients(ctx.diary.filter((e) => e.date === date).map((e) => e.nutrients));
      // 1.44.0: записи с неизвестной калорийностью — не ноль (приём не меньше обычной доли)
      const unk = unknownAllowance(ctx.profile, ctx.diary, date);
      kcalLeft -= eaten.kcal + unk.kcal;
      protLeft = Math.max(0, protLeft - eaten.protein - unk.protein);
      const logged = new Set(ctx.diary.filter((e) => e.date === date).map((e) => e.meal));
      daySlots = slots.filter((m) => !logged.has(m));
    }
    const meals: PlannedMeal[] = [];
    for (const [k, m] of daySlots.entries()) {
      const rest = daySlots.slice(k);
      const shareSum = rest.reduce((s, x) => s + MEAL_SHARE[x], 0);
      const kcal = Math.max(ctx.profile.calorieTarget * MEAL_SHARE[m] * 0.65, kcalLeft * (MEAL_SHARE[m] / shareSum));
      const prot = Math.max(m === 'snack' ? 8 : 20, protLeft * (MEAL_SHARE[m] / shareSum));
      const pm = buildMeal(dayCtx, m, kcal, prot, usedCount, new Set(), d * 31 + k + 1, history, leftovers, d, homeOnly, served, planStems);
      if (!pm) { problems.push(`Не удалось подобрать ${m === 'snack' ? 'перекус' : 'приём пищи'} на ${date} с учётом ограничений.`); continue; }
      meals.push(pm);
      spendHome(pm);
      markServed(pm, d);
      history = [...history, ...planHistory(ctx, date, [pm])];
      for (const i of pm.items) usedCount.set(i.productId, (usedCount.get(i.productId) ?? 0) + 1);
      for (const i of pm.items) {
        const p = productIndex(ctx.products).get(i.productId);
        if (!p || p.venue) continue;
        const lo = leftovers.get(i.productId);
        if (lo && lo.grams >= i.grams * 0.8 && d - lo.day <= (LIGHT_ROLES.has(p.role) ? 3 : 2)) { lo.grams = Math.max(0, lo.grams - i.grams); continue; }
        const packs = Math.max(1, Math.ceil(i.grams / p.packageWeight - 1e-6));
        leftovers.set(i.productId, { grams: packs * p.packageWeight - i.grams, day: d });
      }
      const t = mealsTotals(ctx, [pm]);
      kcalLeft -= t.kcal;
      protLeft = Math.max(0, protLeft - t.protein);
    }
    // Достаточность дня: не только «не больше нормы», но и не заметно меньше — иначе добавляем перекус
    if (!(d === 0 && opts.respectEaten)) {
      const target = ctx.profile.calorieTarget;
      const protMin = ctx.profile.proteinMin * fastingProteinFactor(ctx.profile);
      let t = mealsTotals(ctx, meals);
      for (let tries = 0; tries < 3 && (t.kcal < target * 0.9 || t.protein < protMin); tries++) {
        const used = new Set(meals.flatMap((m) => m.items.map((i) => i.productId)));
        const extra = buildMeal(dayCtx, 'snack', Math.max(120, target - t.kcal), Math.max(8, protMin - t.protein), usedCount, used, d * 31 + 17 + tries, history, leftovers, d, homeOnly, served, planStems);
        if (!extra) break;
        const et = mealsTotals(ctx, [extra]);
        if (t.kcal + et.kcal > target * 1.08) break;
        meals.push(extra);
        spendHome(extra);
        markServed(extra, d);
        history = [...history, ...planHistory(ctx, date, [extra])];
        for (const i of extra.items) usedCount.set(i.productId, (usedCount.get(i.productId) ?? 0) + 1);
        t = mealsTotals(ctx, meals);
      }
      // Белок при ограничениях (пост, аллергии): заменить приём с самым низким белком на более белковый, не превышая калорийность
      for (let tries = 0; tries < 2 && t.protein < protMin * 0.95; tries++) {
        const cand = meals
          .map((m, k) => ({ m, k, t: mealsTotals(ctx, [m]) }))
          .filter(({ m }) => m.meal !== 'snack' && !m.locked)
          .sort((a, b) => a.t.protein / Math.max(1, a.t.kcal) - b.t.protein / Math.max(1, b.t.kcal))[0];
        if (!cand) break;
        const better = buildMeal(dayCtx, cand.m.meal, cand.t.kcal, cand.t.protein + (protMin - t.protein), usedCount, new Set(cand.m.items.map((i) => i.productId)), d * 31 + 41 + tries, history.filter((h) => !(h.date === date && h.meal === cand.m.meal)), undefined, d, homeOnly, served, planStems);
        if (!better) break;
        const bt = mealsTotals(ctx, [better]);
        if (bt.protein <= cand.t.protein || t.kcal - cand.t.kcal + bt.kcal > target * 1.12) break;
        meals[cand.k] = better;
        spendHome(better);
        history = [...history.filter((h) => !(h.date === date && h.meal === cand.m.meal)), ...planHistory(ctx, date, [better])];
        for (const i of better.items) usedCount.set(i.productId, (usedCount.get(i.productId) ?? 0) + 1);
        t = mealsTotals(ctx, meals);
      }
      if (t.kcal < target * 0.85 || t.protein < protMin * 0.85)
        problems.push(`${date}: в плане ≈ ${Math.round(t.kcal)} ккал и ${Math.round(t.protein)} г белка, меньше нормы (${target} ккал, от ${Math.round(protMin)} г белка). Можно добавить перекус или заменить блюдо.`);
    }
    days.push({ date, meals });
  }
  return { plan: { createdAt: new Date().toISOString(), days }, problems };
}

/** Заменить приём пищи и перестроить следующие незакреплённые приёмы этого дня. */
export function replaceMeal(ctx0: Ctx, plan: Plan, dayIndex: number, mealIndex: number, seed: number, forceChange = true): Plan {
  const ctx = planCtx(ctx0);
  const day = plan.days[dayIndex];
  const proteinMid = ctx.profile.proteinMin; // 1.21.0: от нижней границы, как в generatePlan
  const usedCount = new Map<string, number>();
  plan.days.forEach((d, di) => d.meals.forEach((m, mi) => {
    if (di === dayIndex && mi >= mealIndex) return;
    m.items.forEach((i) => usedCount.set(i.productId, (usedCount.get(i.productId) ?? 0) + 1));
  }));
  const before = day.meals.slice(0, mealIndex);
  const t = mealsTotals(ctx, before);
  let kcalLeft = ctx.profile.calorieTarget - t.kcal;
  let protLeft = Math.max(0, proteinMid - t.protein);
  const newMeals = [...before];
  const old = day.meals[mealIndex];
  const dayCtx: Ctx = { ...ctx, today: day.date, hour: 7 };
  // Баланс: предыдущие дни рациона и приёмы этого дня до заменяемого
  let history: HistoryEntry[] = [
    ...plan.days.slice(Math.max(0, dayIndex - 6), dayIndex).flatMap((d) => planHistory(ctx, d.date, d.meals)),
    ...planHistory(ctx, day.date, before),
  ];
  for (let k = mealIndex; k < day.meals.length; k++) {
    const m = day.meals[k];
    if (k > mealIndex && m.locked) {
      newMeals.push(m);
      history = [...history, ...planHistory(ctx, day.date, [m])];
      const mt = mealsTotals(ctx, [m]);
      kcalLeft -= mt.kcal; protLeft = Math.max(0, protLeft - mt.protein);
      continue;
    }
    const rest = day.meals.slice(k).map((x) => x.meal);
    const shareSum = rest.reduce((s, x) => s + MEAL_SHARE[x], 0);
    const kcal = Math.max(ctx.profile.calorieTarget * MEAL_SHARE[m.meal] * 0.65, kcalLeft * (MEAL_SHARE[m.meal] / shareSum));
    const prot = Math.max(m.meal === 'snack' ? 8 : 20, protLeft * (MEAL_SHARE[m.meal] / shareSum));
    const exclude = k === mealIndex && forceChange ? new Set(old.items.map((i) => i.productId)) : new Set<string>();
    const pm = buildMeal(dayCtx, m.meal, kcal, prot, usedCount, exclude, seed + k, history) ?? m;
    newMeals.push(pm);
    history = [...history, ...planHistory(ctx, day.date, [pm])];
    pm.items.forEach((i) => usedCount.set(i.productId, (usedCount.get(i.productId) ?? 0) + 1));
    const mt = mealsTotals(ctx, [pm]);
    kcalLeft -= mt.kcal; protLeft = Math.max(0, protLeft - mt.protein);
  }
  const days = plan.days.map((d, i) => (i === dayIndex ? { ...d, meals: newMeals } : d));
  return { ...plan, days };
}

/** Заменить один продукт аналогом той же роли с похожей калорийностью. */
export function alternativesFor(ctx: Ctx, item: ComboItem, exclude: Set<string>, limit = 5): ComboItem[] {
  const p = productIndex(ctx.products).get(item.productId);
  if (!p) return [];
  const k = nutrientsFor(p, item.grams).kcal;
  return generateCombos(ctx, { situation: p.meals[0] ?? 'lunch', meal: p.meals[0] ?? 'lunch', limit: 400 })
    .flatMap((c) => c.items)
    .filter((i, idx, arr) => arr.findIndex((x) => x.productId === i.productId) === idx)
    .map((i) => ({ i, prod: productIndex(ctx.products).get(i.productId)! }))
    .filter(({ i, prod }) => prod.role === p.role && i.productId !== p.id && !exclude.has(i.productId))
    .sort((a, b) => Math.abs(nutrientsFor(a.prod, a.i.grams).kcal - k) - Math.abs(nutrientsFor(b.prod, b.i.grams).kcal - k))
    .slice(0, limit)
    .map(({ i }) => i);
}

/** Замена продукта и перестройка следующих незакреплённых приёмов пищи этого дня. */
export function swapAndRebalance(ctx: Ctx, plan: Plan, dayIndex: number, mealIndex: number, itemIndex: number, to: ComboItem, seed: number): Plan {
  const swapped = swapItem(plan, dayIndex, mealIndex, itemIndex, to);
  const day = swapped.days[dayIndex];
  if (mealIndex + 1 >= day.meals.length) return swapped;
  return replaceMeal(ctx, swapped, dayIndex, mealIndex + 1, seed, false);
}

export function swapItem(plan: Plan, dayIndex: number, mealIndex: number, itemIndex: number, to: ComboItem): Plan {
  return {
    ...plan,
    days: plan.days.map((d, di) => di !== dayIndex ? d : {
      ...d,
      meals: d.meals.map((m, mi) => mi !== mealIndex ? m : { ...m, items: m.items.map((it, ii) => (ii === itemIndex ? to : it)) }),
    }),
  };
}

export interface ShoppingLine {
  productId: string;
  name: string;
  neededGrams: number;
  haveGrams: number;
  packs: number;
  price: number | null;
  /** 1.20.0: для свежих фруктов и овощей — штуками и примерным весом покупки: «3 яблока, примерно 600 г» */
  natural?: string | null;
}

/** Список покупок с учётом того, что уже есть дома. */
export function shoppingList(products: Product[], plan: Plan, fridge: FridgeItem[], today: string): ShoppingLine[] {
  const need = new Map<string, number>();
  // Прошедшие дни плана не покупаем (у «дополнительного» дня даты нет)
  for (const d of plan.days) if (!d.date || d.date >= today) for (const m of d.meals) if (!m.away) for (const i of m.items) need.set(i.productId, (need.get(i.productId) ?? 0) + i.grams);
  const out: ShoppingLine[] = [];
  const pidx = productIndex(products); // включает общий справочник (план «из своего магазина»)
  for (const [id, g] of need) {
    const p = pidx.get(id);
    if (!p || p.venue) continue; // блюда кафе не покупают в магазине
    if (p.availability === 'discontinued') continue; // 1.19.5: снятое с продажи не покупаем (дома может остаться)
    const have = fridge.filter((f) => f.productId === id && !(f.expiresAt && f.expiresAt < expiryRef(today))).reduce((s, f) => s + f.remainingGrams, 0);
    const missing = Math.max(0, g - have);
    // 1.46.0: общий справочник — без упаковки, цены и магазина: только сколько примерно нужно
    const generic = p.store === 'reference' && missing > 0 ? `около ${Math.max(10, Math.round(missing / 10) * 10)} ${p.unit === 'ml' ? 'мл' : 'г'}, в своём магазине` : null;
    out.push({ productId: id, name: displayName(p), neededGrams: g, haveGrams: have, packs: Math.ceil(missing / p.packageWeight - 1e-6), price: p.store === 'reference' ? null : p.price, natural: generic ?? (missing > 0 ? naturalPurchase(p, missing) : null) });
  }
  return out.sort((a, b) => b.packs - a.packs || a.name.localeCompare(b.name));
}

/** Итог дня по плану без приёмов «вне дома»: их калорийность неизвестна заранее. */
export function planDayTotals(ctx: Ctx, day: PlanDay) {
  return mealsTotals(ctx, day.meals.filter((m) => !m.away));
}
